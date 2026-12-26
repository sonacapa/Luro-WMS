// Importação do layout do editor para o banco: ruas viram ruas, prateleiras viram racks com posições (spec, seções 3 e 5.5).
// Idempotente: racks que já existem na rua são pulados. Tudo numa transação.
import { DomainError } from '../http/problem.js';
import { inTransaction } from './service.js';

const DEFAULT_ZONE_TYPE = 'ARMAZENAGEM';

// "Corredor 01" -> "CORREDOR01", igual ao editor (model.js).
export function codeFromName(name) {
  return String(name ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function invalid(detail) {
  return new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail });
}

export function assertEditorLayout(data) {
  if (!data || typeof data !== 'object' || data.versao !== 1) {
    throw invalid('Arquivo fora do formato do editor (versao 1).');
  }
  if (!Array.isArray(data.ruas) || !Array.isArray(data.prateleiras)) {
    throw invalid('O arquivo precisa ter as listas "ruas" e "prateleiras".');
  }
  if (data.zonas !== undefined && !Array.isArray(data.zonas)) {
    throw invalid('"zonas" precisa ser uma lista.');
  }
  conferirItens(data);
}

// Limites das colunas do banco e do que o mapa aguenta mostrar.
const LIMITES = { codigo: 24, posicoes: 120, niveis: 20, metros: 20, lugar: 99999, total: 10000 };
const inteiroAte = (v, max) => Number.isInteger(v) && v >= 1 && v <= max;
const medida = (v) => typeof v === 'number' && v >= 0.01 && v <= LIMITES.metros;
const lugar = (v) => typeof v === 'number' && Math.abs(v) <= LIMITES.lugar;

function conferirItens(data) {
  // O banco não guarda caractere nulo nem letra pela metade.
  if (/\\u(0000|d[89a-f])/i.test(JSON.stringify(data))) throw invalid('Há um caractere que não pode ser usado.');
  const conferir = (itens, oque, regras) => {
    const ids = new Set();
    for (const item of itens) {
      if (!item || typeof item !== 'object') throw invalid(`Há ${oque} fora do formato.`);
      const nome = String(item.nome ?? 'sem nome').slice(0, 60);
      if (typeof item.nome !== 'string' || !codeFromName(item.nome)) throw invalid(`Há ${oque} sem nome.`);
      if (codeFromName(item.nome).length > LIMITES.codigo) throw invalid(`O nome ${nome} é comprido demais. Use até ${LIMITES.codigo} letras e números.`);
      if (item.id === undefined || ids.has(item.id)) throw invalid(`Há ${oque} com identificação repetida: ${nome}.`);
      ids.add(item.id);
      const errada = regras.find(([certa]) => !certa(item));
      if (errada) throw invalid(`${nome}: ${errada[1]}.`);
    }
  };
  if ((data.zonas ?? []).some((z) => !z || typeof z.zoneCode !== 'string' || !z.zoneCode || z.zoneCode.length > LIMITES.codigo || String(z.name ?? '').length > 80)) throw invalid('Há zona fora do formato.');
  conferir(data.ruas, 'corredor', [[(r) => lugar(r.x1) && lugar(r.y1), 'o lugar no mapa não é válido']]);
  conferir(data.prateleiras, 'prateleira', [
    [(p) => inteiroAte(p.posicoes, LIMITES.posicoes), `use de 1 a ${LIMITES.posicoes} posições por nível`],
    [(p) => inteiroAte(p.niveis, LIMITES.niveis), `use de 1 a ${LIMITES.niveis} níveis`],
    [(p) => medida(p.larguraPosicao) && medida(p.profundidade) && medida(p.alturaNivel), `as medidas precisam ir até ${LIMITES.metros} metros`],
    [(p) => lugar(p.x) && lugar(p.y) && typeof p.rotacao === 'number' && Math.abs(p.rotacao) <= 360, 'o lugar no mapa não é válido'],
  ]);
  const total = data.prateleiras.reduce((s, p) => s + p.posicoes * p.niveis, 0);
  if (total > LIMITES.total) throw invalid(`O armazém teria ${total} posições. O limite é ${LIMITES.total}.`);
}

export async function ensureZones(client, zonas) {
  let criadas = 0;
  for (const zona of zonas ?? []) {
    const { rowCount } = await client.query(
      `INSERT INTO warehouse_zones (zone_code, name, zone_type, is_bonded)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (zone_code) DO NOTHING`,
      [zona.zoneCode, zona.name ?? zona.zoneCode, DEFAULT_ZONE_TYPE, zona.isBonded === true],
    );
    criadas += rowCount;
  }
  return criadas;
}

export async function zoneIdOf(client, zoneCode) {
  const { rows } = await client.query('SELECT id FROM warehouse_zones WHERE zone_code = $1', [zoneCode]);
  if (rows.length === 0) {
    throw new DomainError({ status: 400, code: 'ZONA_NAO_ENCONTRADA', title: 'Zona não encontrada', detail: zoneCode });
  }
  return rows[0].id;
}

// Rua do editor -> street. Devolve o id e se foi criada agora.
export async function ensureStreet(client, rua, zoneId) {
  const streetCode = codeFromName(rua.nome);
  const { rows: created } = await client.query(
    `INSERT INTO warehouse_streets (zone_id, street_code, pos_x, pos_y, rotation_deg)
     VALUES ($1, $2, $3, $4, 0)
     ON CONFLICT (zone_id, street_code) DO NOTHING
     RETURNING id`,
    [zoneId, streetCode, rua.x1, rua.y1],
  );
  if (created.length > 0) return { id: created[0].id, streetCode, criada: true };
  const { rows } = await client.query(
    'SELECT id FROM warehouse_streets WHERE zone_id = $1 AND street_code = $2',
    [zoneId, streetCode],
  );
  return { id: rows[0].id, streetCode, criada: false };
}

// Cria as posições que faltam na prateleira. O endereço é único no banco: se uma posição desativada (de um corredor que saiu e voltou,
// talvez em outra zona) já tem este endereço, ela passa para a prateleira nova com o histórico dela.
export async function gerarPosicoes(client, rackId) {
  const { rowCount: herdadas } = await client.query(
    `UPDATE warehouse_slots s SET rack_id = nova.id, is_active = s.level_no <= nova.levels_count AND s.position_no <= nova.positions_per_level
     FROM warehouse_racks nova JOIN warehouse_streets rua ON rua.id = nova.street_id
     WHERE nova.id = $1 AND s.rack_id <> nova.id AND NOT s.is_active
       AND s.street_code = rua.street_code AND s.slot_code LIKE rua.street_code || '-' || nova.rack_code || '-N%'`,
    [rackId],
  );
  const { rows } = await client.query('SELECT fn_generate_rack_positions($1) AS total', [rackId]);
  await client.query(
    `UPDATE warehouse_slots s
     SET is_active = TRUE, zone_id = z.id, zone_code = z.zone_code, pos_y = r.pos_y,
         pos_x = r.pos_x + (s.position_no - 1) * (r.width_m / r.positions_per_level),
         pos_z = (s.level_no - 1) * (r.height_m / r.levels_count)
     FROM warehouse_racks r JOIN warehouse_streets st ON st.id = r.street_id JOIN warehouse_zones z ON z.id = st.zone_id
     WHERE s.rack_id = $1 AND r.id = $1 AND s.level_no <= r.levels_count AND s.position_no <= r.positions_per_level`,
    [rackId],
  );
  const { rows: [conta] } = await client.query(
    `SELECT r.rack_code, r.levels_count * r.positions_per_level AS esperadas, (SELECT COUNT(*) FROM warehouse_slots s WHERE s.rack_id = r.id AND s.is_active)::int AS prontas
     FROM warehouse_racks r WHERE r.id = $1`, [rackId]);
  if (conta.prontas !== conta.esperadas) {
    throw new DomainError({ status: 409, code: 'ENDERECO_EM_USO', title: `Já existe no armazém outro corredor com este nome e a prateleira ${conta.rack_code}. Use outro nome.` });
  }
  return Number(rows[0].total) + herdadas;
}

// Prateleira do editor -> rack com posições. Devolve { criado, posicoes }.
export async function importShelf(client, shelf, street) {
  const rackCode = codeFromName(shelf.nome);
  const { rows: existing } = await client.query(
    'SELECT id FROM warehouse_racks WHERE street_id = $1 AND rack_code = $2',
    [street.id, rackCode],
  );
  if (existing.length > 0) return { criado: false, posicoes: 0 };

  const { rows } = await client.query(
    `INSERT INTO warehouse_racks (street_id, rack_code, rack_type, levels_count, positions_per_level,
                                  pos_x, pos_y, rotation_deg, width_m, depth_m, height_m)
     VALUES ($1, $2, 'PRATELEIRA', $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING id`,
    [street.id, rackCode, shelf.niveis, shelf.posicoes, shelf.x, shelf.y, shelf.rotacao,
     shelf.posicoes * shelf.larguraPosicao, shelf.profundidade, shelf.niveis * shelf.alturaNivel],
  );
  return { criado: true, posicoes: await gerarPosicoes(client, rows[0].id) };
}

export async function importEditorLayout(data, actor) {
  assertEditorLayout(data);
  const ruaPorId = new Map(data.ruas.map((r) => [r.id, r]));
  for (const shelf of data.prateleiras) {
    if (!ruaPorId.has(shelf.ruaId)) {
      throw new DomainError({
        status: 400, code: 'PRATELEIRA_SEM_RUA', title: 'Prateleira sem rua no arquivo',
        detail: `Prateleira ${shelf.nome} não está encostada em uma rua válida.`,
      });
    }
  }

  return inTransaction(actor, async (client) => {
    const zonesCreated = await ensureZones(client, data.zonas);
    const totais = { zonesCreated, streetsCreated: 0, racksCreated: 0, racksSkipped: 0, positionsGenerated: 0 };
    const ruasImportadas = new Map();

    for (const rua of data.ruas) {
      const zoneCode = rua.zona;
      if (!zoneCode) {
        throw new DomainError({ status: 400, code: 'ZONA_OBRIGATORIA', title: 'Rua sem zona', detail: rua.nome });
      }
      const zoneId = await zoneIdOf(client, zoneCode);
      const street = await ensureStreet(client, rua, zoneId);
      if (street.criada) totais.streetsCreated += 1;
      ruasImportadas.set(rua.id, street);
    }

    for (const shelf of data.prateleiras) {
      const resultado = await importShelf(client, shelf, ruasImportadas.get(shelf.ruaId));
      if (resultado.criado) {
        totais.racksCreated += 1;
        totais.positionsGenerated += resultado.posicoes;
      } else {
        totais.racksSkipped += 1;
      }
    }

    await client.query(
      `INSERT INTO audit_logs (entity, entity_id, action, actor_user, actor_name, details)
       VALUES ('warehouse_layout', 'import', 'LAYOUT_IMPORTADO', $1, $2, $3)`,
      [actor.login, actor.name, JSON.stringify(totais)],
    );
    // Guarda o layout do editor como versão, para o editor reabrir exatamente o que foi importado.
    await client.query(
      `INSERT INTO layout_versions (version_no, published_by, snapshot)
       VALUES ((SELECT COALESCE(MAX(version_no), 0) + 1 FROM layout_versions), $1, $2)`,
      [actor.login, JSON.stringify(data)],
    );
    return totais;
  });
}

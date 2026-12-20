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
  const { rows: generated } = await client.query('SELECT fn_generate_rack_positions($1) AS total', [rows[0].id]);
  return { criado: true, posicoes: Number(generated[0].total) };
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

// Salva o layout desenhado no editor no banco (ADM). Compara cada prateleira com o que já existe:
// - nova: cria o rack e gera as posições;
// - alterada: atualiza a geometria e, se mudou o tamanho, cria ou tira posições;
// - com carga: pode crescer, e só diminui se as posições que saem estão vazias (V040). Não pode ser removida;
// - prateleira ou corredor que sumiu do editor: sai só se estiver vazio. Posição com histórico fica desativada.
// Tudo numa transação. A versão salva também fica guardada para o editor reabrir.
import { DomainError } from '../http/problem.js';
import { inTransaction } from './service.js';
import { OCUPA_POSICAO_SQL } from '../coletor/service.js';
import { assertEditorLayout, ensureStreet, ensureZones, gerarPosicoes, importShelf, zoneIdOf, codeFromName } from './importar.js';

const TOLERANCIA = 1e-6;
const mesmo = (a, b) => Math.abs(Number(a) - Number(b)) < TOLERANCIA;

// Trava as posições antes de olhar: quem está guardando carga agora termina primeiro, e depois só encontra a posição como ela ficou.
// Devolve o motivo em palavras, ou null se a prateleira está vazia.
// `ficam`: níveis e posições que continuam. Sem ele, olha a prateleira inteira.
async function motivoOcupada(client, rackId, ficam = { niveis: 0, posicoes: 0 }) {
  await client.query('SELECT 1 FROM warehouse_slots WHERE rack_id = $1 ORDER BY id FOR UPDATE', [rackId]);
  const { rows: [u] } = await client.query(
    `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE ${OCUPA_POSICAO_SQL})::int AS guardadas
     FROM inventory_units u JOIN warehouse_slots s ON s.id = u.current_slot_id WHERE s.rack_id = $1 AND (s.level_no > $2 OR s.position_no > $3)`, [rackId, ficam.niveis, ficam.posicoes]);
  if (u.total === 0) return null;
  return u.guardadas > 0 ? ['tem carga', 'Tire a carga antes'] : ['tem carga já embarcada num agendamento que ainda está aberto', 'Feche o agendamento antes'];
}

const conflito = (title, detail) => new DomainError({ status: 409, code: 'RACK_COM_UNIDADE', title, detail });

// Tira posições vazias. As que já tiveram movimento ficam no banco, desativadas, porque o histórico aponta para elas.
async function tirarPosicoes(client, rackId, { niveis, posicoes }) {
  const usadas = `(EXISTS (SELECT 1 FROM unit_movements m WHERE m.from_slot_id = s.id OR m.to_slot_id = s.id)
                   OR EXISTS (SELECT 1 FROM unit_damages a WHERE a.slot_id = s.id))`;
  const fora = '(s.level_no > $2 OR s.position_no > $3)';
  await client.query(`DELETE FROM warehouse_slots s WHERE s.rack_id = $1 AND ${fora} AND NOT ${usadas}`, [rackId, niveis, posicoes]);
  await client.query(`UPDATE warehouse_slots s SET is_active = FALSE WHERE s.rack_id = $1 AND ${fora}`, [rackId, niveis, posicoes]);
}

// Deixa as posições iguais à prateleira: tira as que sobraram, cria as que faltam, religa as desativadas e acerta lugar e zona.
async function acertarPosicoes(client, rackId, shelf) {
  await tirarPosicoes(client, rackId, shelf);
  return gerarPosicoes(client, rackId);
}

const medidas = (shelf) => ({ largura: shelf.posicoes * shelf.larguraPosicao, profundidade: shelf.profundidade, altura: shelf.niveis * shelf.alturaNivel });
function mudouDeLugar(existente, shelf) {
  const { largura, profundidade, altura } = medidas(shelf);
  return !mesmo(existente.pos_x, shelf.x) || !mesmo(existente.pos_y, shelf.y)
    || !mesmo(existente.rotation_deg, shelf.rotacao) || !mesmo(existente.width_m, largura)
    || !mesmo(existente.depth_m, profundidade) || !mesmo(existente.height_m, altura);
}

async function atualizarPrateleira(client, existente, shelf, totais) {
  const { largura, profundidade, altura } = medidas(shelf);
  const mudouTamanho = Number(existente.levels_count) !== shelf.niveis
    || Number(existente.positions_per_level) !== shelf.posicoes;
  const mudouGeometria = mudouDeLugar(existente, shelf);
  if (!mudouTamanho && !mudouGeometria && existente.is_active) return;

  const motivo = mudouTamanho ? await motivoOcupada(client, existente.id, shelf) : null;
  if (motivo) throw conflito('Há carga nas posições que sairiam', `A prateleira ${shelf.nome} ${motivo[0]} nas posições que sairiam. ${motivo[1]} de diminuir vãos ou níveis.`);
  await client.query(
    `UPDATE warehouse_racks
     SET pos_x = $2, pos_y = $3, rotation_deg = $4, width_m = $5, depth_m = $6, height_m = $7,
         levels_count = $8, positions_per_level = $9, is_active = TRUE
     WHERE id = $1`,
    [existente.id, shelf.x, shelf.y, shelf.rotacao, largura, profundidade, altura, shelf.niveis, shelf.posicoes],
  );
  if (mudouTamanho || !existente.is_active) totais.positionsGenerated += await acertarPosicoes(client, existente.id, shelf);
  totais.racksUpdated += 1;
}

async function removerPrateleira(client, rack, onde, totais) {
  const motivo = await motivoOcupada(client, rack.id);
  if (motivo) throw conflito(onde.title, `${onde.quem ?? `A prateleira ${rack.rack_code}`} ${motivo[0]}. ${motivo[1]} de ${onde.acao}.`);
  await tirarPosicoes(client, rack.id, { niveis: 0, posicoes: 0 });
  await client.query('DELETE FROM warehouse_racks r WHERE r.id = $1 AND NOT EXISTS (SELECT 1 FROM warehouse_slots s WHERE s.rack_id = r.id)', [rack.id]);
  await client.query('UPDATE warehouse_racks SET is_active = FALSE WHERE id = $1', [rack.id]);
  totais.racksRemoved += 1;
}

async function removerSobrando(client, streetId, codigosMantidos, totais) {
  const { rows } = await client.query(
    'SELECT id, rack_code FROM warehouse_racks WHERE street_id = $1 AND is_active AND NOT (rack_code = ANY($2))',
    [streetId, [...codigosMantidos]],
  );
  for (const rack of rows) await removerPrateleira(client, rack, { title: 'Prateleira com carga não pode ser removida', acao: 'tirar ou trocar o nome dela' }, totais);
}

async function corredorSalvo(client, zona, codigo) {
  const { rows } = await client.query(
    `SELECT st.id FROM warehouse_streets st JOIN warehouse_zones z ON z.id = st.zone_id
     WHERE z.zone_code = $1 AND st.street_code = $2`,
    [zona, codigo],
  );
  return rows[0]?.id ?? null;
}

// Corredor que estava no último layout salvo e não está neste: sai do armazém, se estiver vazio.
// O que só trocou de zona (alfandegado ou não) muda de zona, também só se estiver vazio.
async function tirarCorredoresAntigos(client, anterior, ruas, totais) {
  const novas = new Map(ruas.map((r) => [codeFromName(r.nome), r.zona]));
  for (const antiga of anterior?.ruas ?? []) {
    const codigo = codeFromName(antiga.nome);
    const zonaNova = novas.get(codigo);
    if (!novas.has(codigo)) totais.corredoresRemovidos.push(antiga.nome);
    const id = antiga.zona && zonaNova !== antiga.zona ? await corredorSalvo(client, antiga.zona, codigo) : null;
    if (!id) continue;
    const { rows: racks } = await client.query('SELECT id, rack_code FROM warehouse_racks WHERE street_id = $1', [id]);
    if (zonaNova && !(await corredorSalvo(client, zonaNova, codigo))) {
      for (const rack of racks) {
        const motivo = await motivoOcupada(client, rack.id);
        if (motivo) throw conflito('Corredor com carga não pode mudar de zona', `${antiga.nome} ${motivo[0]}. ${motivo[1]} de mudar se é alfandegado.`);
      }
      const zoneId = await zoneIdOf(client, zonaNova);
      await client.query('UPDATE warehouse_streets SET zone_id = $2 WHERE id = $1', [id, zoneId]);
      await client.query('UPDATE warehouse_slots SET zone_id = $2, zone_code = $3 WHERE rack_id IN (SELECT id FROM warehouse_racks WHERE street_id = $1)', [id, zoneId, zonaNova]);
      continue;
    }
    for (const rack of racks) {
      await removerPrateleira(client, rack, { title: 'Corredor com carga não pode ser removido', quem: antiga.nome, acao: 'excluir ou trocar o nome' }, totais);
    }
    await client.query('DELETE FROM warehouse_streets st WHERE st.id = $1 AND NOT EXISTS (SELECT 1 FROM warehouse_racks r WHERE r.street_id = st.id)', [id]);
    await client.query('UPDATE warehouse_streets SET is_active = FALSE WHERE id = $1', [id]);
  }
}

function assertSemRepetidos(itens, oque) {
  const vistos = new Set();
  for (const { nome } of itens) {
    const codigo = codeFromName(nome);
    if (!codigo || vistos.has(codigo)) {
      throw new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos',
        detail: codigo ? `O nome ${nome} está repetido em ${oque}.` : `Há ${oque} sem nome.` });
    }
    vistos.add(codigo);
  }
}

export async function salvarLayoutEditor(entrada, actor) {
  assertEditorLayout(entrada);
  // `numero` é a versão que a pessoa abriu (ver layoutAtual). Não faz parte do desenho.
  const { numero, ...data } = entrada;
  assertSemRepetidos(data.ruas, 'corredor');
  assertSemRepetidos(data.prateleiras, 'prateleira');
  const ruaPorId = new Map(data.ruas.map((r) => [r.id, r]));
  for (const shelf of data.prateleiras) {
    if (!ruaPorId.has(shelf.ruaId)) {
      throw new DomainError({ status: 400, code: 'PRATELEIRA_SEM_RUA', title: 'Prateleira sem rua no layout',
        detail: `A prateleira ${shelf.nome} não está encostada em uma rua.` });
    }
  }

  return inTransaction(actor, async (client) => {
    const totais = {
      zonesCreated: await ensureZones(client, data.zonas),
      streetsCreated: 0, racksCreated: 0, racksUpdated: 0, racksRemoved: 0, positionsGenerated: 0, corredoresRemovidos: [],
    };
    // Uma pessoa por vez salva o layout: a comparação com a versão anterior depende disso.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('layout_salvar'))");
    for (const rua of data.ruas) {
      if (!rua.zona) {
        throw new DomainError({ status: 400, code: 'ZONA_OBRIGATORIA', title: `Diga se o ${rua.nome} é alfandegado`, detail: rua.nome });
      }
    }
    const { rows: [ultima] } = await client.query("SELECT version_no, snapshot FROM layout_versions WHERE snapshot ? 'versao' ORDER BY version_no DESC LIMIT 1");
    if (numero !== undefined && numero !== (ultima?.version_no ?? 0)) {
      throw new DomainError({ status: 409, code: 'LAYOUT_MUDOU', title: 'Outra pessoa salvou o layout depois que você abriu esta tela. Volte ao mapa e abra Editar layout de novo.' });
    }
    await tirarCorredoresAntigos(client, ultima?.snapshot, data.ruas, totais);
    const ruasSalvas = new Map();
    for (const rua of data.ruas) {
      const zoneId = await zoneIdOf(client, rua.zona);
      const street = await ensureStreet(client, rua, zoneId);
      if (street.criada) totais.streetsCreated += 1;
      await client.query('UPDATE warehouse_streets SET pos_x = $2, pos_y = $3, is_active = TRUE WHERE id = $1', [street.id, rua.x1, rua.y1]);
      ruasSalvas.set(rua.id, street);
    }

    const codigosPorRua = new Map([...ruasSalvas.values()].map((s) => [s.id, new Set()]));
    for (const shelf of data.prateleiras) codigosPorRua.get(ruasSalvas.get(shelf.ruaId).id).add(codeFromName(shelf.nome));
    // Primeiro sai o que sobrou: o lugar no chão precisa estar livre para o que entra.
    for (const street of ruasSalvas.values()) {
      await removerSobrando(client, street.id, codigosPorRua.get(street.id), totais);
    }

    const existentes = new Map();
    for (const shelf of data.prateleiras) {
      const street = ruasSalvas.get(shelf.ruaId);
      const rackCode = codeFromName(shelf.nome);
      const { rows } = await client.query(
        `SELECT id, levels_count, positions_per_level, pos_x, pos_y, rotation_deg, width_m, depth_m, height_m, is_active
         FROM warehouse_racks WHERE street_id = $1 AND rack_code = $2`,
        [street.id, rackCode],
      );
      if (rows[0]) existentes.set(shelf, rows[0]);
      // Quem muda de lugar sai do chão antes, para duas prateleiras poderem trocar de lugar entre si.
      if (rows[0]?.is_active && mudouDeLugar(rows[0], shelf)) await client.query('UPDATE warehouse_racks SET is_active = FALSE WHERE id = $1', [rows[0].id]);
    }
    for (const shelf of data.prateleiras) {
      const street = ruasSalvas.get(shelf.ruaId);
      const existente = existentes.get(shelf);
      if (!existente) {
        const criado = await importShelf(client, shelf, street);
        totais.racksCreated += criado.criado ? 1 : 0;
        totais.positionsGenerated += criado.posicoes;
      } else {
        await atualizarPrateleira(client, existente, shelf, totais);
      }
    }

    const { rows: [versao] } = await client.query(
      `INSERT INTO layout_versions (version_no, published_by, snapshot)
       VALUES ((SELECT COALESCE(MAX(version_no), 0) + 1 FROM layout_versions), $1, $2) RETURNING version_no`,
      [actor.login, JSON.stringify(data)],
    );
    await client.query(
      `INSERT INTO audit_logs (entity, entity_id, action, actor_user, actor_name, details)
       VALUES ('warehouse_layout', 'salvar', 'LAYOUT_SALVO', $1, $2, $3)`,
      [actor.login, actor.name, JSON.stringify({ ...totais, versao: versao.version_no })],
    );
    return { ...totais, numero: versao.version_no };
  });
}

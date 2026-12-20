// Salva o layout desenhado no editor no banco (ADM). Compara cada prateleira com o que já existe:
// - nova: cria o rack e gera as posições;
// - alterada sem carga: atualiza a geometria e, se mudou o tamanho, regenera as posições;
// - com carga: não muda de tamanho (R-08) e não pode ser removida;
// - sumiu do editor: é removida só se estiver vazia.
// Tudo numa transação. A versão salva também fica guardada para o editor reabrir.
import { DomainError } from '../http/problem.js';
import { inTransaction } from './service.js';
import { assertEditorLayout, ensureStreet, ensureZones, importShelf, zoneIdOf, codeFromName } from './importar.js';

const TOLERANCIA = 1e-6;
const mesmo = (a, b) => Math.abs(Number(a) - Number(b)) < TOLERANCIA;

async function estaOcupado(client, rackId) {
  const { rows } = await client.query('SELECT fn_rack_is_busy($1) AS ocupado', [rackId]);
  return rows[0].ocupado;
}

async function atualizarPrateleira(client, existente, shelf, totais) {
  const largura = shelf.posicoes * shelf.larguraPosicao;
  const profundidade = shelf.profundidade;
  const altura = shelf.niveis * shelf.alturaNivel;
  const mudouTamanho = Number(existente.levels_count) !== shelf.niveis
    || Number(existente.positions_per_level) !== shelf.posicoes;
  const mudouGeometria = !mesmo(existente.pos_x, shelf.x) || !mesmo(existente.pos_y, shelf.y)
    || !mesmo(existente.rotation_deg, shelf.rotacao) || !mesmo(existente.width_m, largura)
    || !mesmo(existente.depth_m, profundidade) || !mesmo(existente.height_m, altura);
  if (!mudouTamanho && !mudouGeometria) return;

  const ocupada = await estaOcupado(client, existente.id);
  if (mudouTamanho && ocupada) {
    throw new DomainError({
      status: 409, code: 'RACK_COM_UNIDADE', title: 'Prateleira com carga não pode mudar de tamanho',
      detail: `A prateleira ${shelf.nome} tem carga. Tire a carga antes de mudar posições ou níveis.`,
    });
  }
  await client.query(
    `UPDATE warehouse_racks
     SET pos_x = $2, pos_y = $3, rotation_deg = $4, width_m = $5, depth_m = $6, height_m = $7,
         levels_count = $8, positions_per_level = $9
     WHERE id = $1`,
    [existente.id, shelf.x, shelf.y, shelf.rotacao, largura, profundidade, altura, shelf.niveis, shelf.posicoes],
  );
  if (mudouTamanho) {
    await client.query('DELETE FROM warehouse_slots WHERE rack_id = $1', [existente.id]);
    const { rows } = await client.query('SELECT fn_generate_rack_positions($1) AS total', [existente.id]);
    totais.positionsGenerated += Number(rows[0].total);
  }
  totais.racksUpdated += 1;
}

async function removerSobrando(client, streetId, codigosMantidos, totais) {
  const { rows } = await client.query(
    'SELECT id, rack_code FROM warehouse_racks WHERE street_id = $1 AND NOT (rack_code = ANY($2))',
    [streetId, [...codigosMantidos]],
  );
  for (const rack of rows) {
    if (await estaOcupado(client, rack.id)) {
      throw new DomainError({
        status: 409, code: 'RACK_COM_UNIDADE', title: 'Prateleira com carga não pode ser removida',
        detail: `A prateleira ${rack.rack_code} tem carga. Tire a carga antes de removê-la do layout.`,
      });
    }
    await client.query('DELETE FROM warehouse_slots WHERE rack_id = $1', [rack.id]);
    await client.query('DELETE FROM warehouse_racks WHERE id = $1', [rack.id]);
    totais.racksRemoved += 1;
  }
}

export async function salvarLayoutEditor(data, actor) {
  assertEditorLayout(data);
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
      streetsCreated: 0, racksCreated: 0, racksUpdated: 0, racksRemoved: 0, positionsGenerated: 0,
    };
    const ruasSalvas = new Map();
    for (const rua of data.ruas) {
      if (!rua.zona) {
        throw new DomainError({ status: 400, code: 'ZONA_OBRIGATORIA', title: 'Corredor sem zona', detail: rua.nome });
      }
      const zoneId = await zoneIdOf(client, rua.zona);
      const street = await ensureStreet(client, rua, zoneId);
      if (street.criada) totais.streetsCreated += 1;
      await client.query('UPDATE warehouse_streets SET pos_x = $2, pos_y = $3 WHERE id = $1', [street.id, rua.x1, rua.y1]);
      ruasSalvas.set(rua.id, street);
    }

    const codigosPorRua = new Map([...ruasSalvas.values()].map((s) => [s.id, new Set()]));
    for (const shelf of data.prateleiras) {
      const street = ruasSalvas.get(shelf.ruaId);
      const rackCode = codeFromName(shelf.nome);
      codigosPorRua.get(street.id).add(rackCode);
      const { rows } = await client.query(
        `SELECT id, levels_count, positions_per_level, pos_x, pos_y, rotation_deg, width_m, depth_m, height_m
         FROM warehouse_racks WHERE street_id = $1 AND rack_code = $2`,
        [street.id, rackCode],
      );
      if (rows.length === 0) {
        const criado = await importShelf(client, shelf, street);
        totais.racksCreated += criado.criado ? 1 : 0;
        totais.positionsGenerated += criado.posicoes;
      } else {
        await atualizarPrateleira(client, rows[0], shelf, totais);
      }
    }

    for (const street of ruasSalvas.values()) {
      await removerSobrando(client, street.id, codigosPorRua.get(street.id), totais);
    }

    await client.query(
      `INSERT INTO layout_versions (version_no, published_by, snapshot)
       VALUES ((SELECT COALESCE(MAX(version_no), 0) + 1 FROM layout_versions), $1, $2)`,
      [actor.login, JSON.stringify(data)],
    );
    await client.query(
      `INSERT INTO audit_logs (entity, entity_id, action, actor_user, actor_name, details)
       VALUES ('warehouse_layout', 'salvar', 'LAYOUT_SALVO', $1, $2, $3)`,
      [actor.login, actor.name, JSON.stringify(totais)],
    );
    return totais;
  });
}

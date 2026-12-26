// Layout do armazém: leitura, criação de ruas e racks, e publicação de versão (spec, seções 3.2, 5.5 e 9.4).
// Cada gravação roda numa transação com o ator definido no banco, para a auditoria registrar quem fez.
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';

const DB_ERRORS = {
  RACK_SOBREPOSTO: { status: 409, code: 'RACK_SOBREPOSTO', title: 'Duas prateleiras ficaram no mesmo lugar do armazém. Desfaça a última mudança e tente de novo.' },
  RACK_COM_UNIDADE: { status: 409, code: 'RACK_COM_UNIDADE', title: 'Esta prateleira tem carga e não pode mudar' },
};
const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';
const CHECK_VIOLATION = '23514';

// Traduz erros do banco para erros de negócio com código estável.
export function translateDatabaseError(error) {
  if (error instanceof DomainError) return error;
  for (const [marker, domainError] of Object.entries(DB_ERRORS)) {
    if (error.message?.includes(marker)) return new DomainError(domainError);
  }
  if (error.code === UNIQUE_VIOLATION) {
    return new DomainError({ status: 409, code: 'CODIGO_JA_EXISTE', title: 'Já existe um cadastro com este código' });
  }
  if (error.code === FOREIGN_KEY_VIOLATION) {
    return new DomainError({ status: 409, code: 'REGISTRO_EM_USO', title: 'Há registros ligados a estes dados. Nada foi mudado.' });
  }
  if (error.code === CHECK_VIOLATION) {
    return new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail: error.message });
  }
  return error;
}

export async function inTransaction(actor, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      "SELECT set_config('app.actor_user', $1, true), set_config('app.actor_name', $2, true)",
      [actor.login, actor.name],
    );
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw translateDatabaseError(error);
  } finally {
    client.release();
  }
}

async function audit(client, entityId, action, actor, details) {
  await client.query(
    `INSERT INTO audit_logs (entity, entity_id, action, actor_user, actor_name, details)
     VALUES ('warehouse_layout', $1, $2, $3, $4, $5)`,
    [entityId, action, actor.login, actor.name, JSON.stringify(details)],
  );
}

async function findStreetId(client, zoneCode, streetCode) {
  const { rows } = await client.query(
    `SELECT st.id FROM warehouse_streets st
     JOIN warehouse_zones z ON z.id = st.zone_id
     WHERE z.zone_code = $1 AND st.street_code = $2`,
    [zoneCode, streetCode],
  );
  if (rows.length === 0) {
    throw new DomainError({ status: 404, code: 'RUA_NAO_ENCONTRADA', title: 'Rua não encontrada nesta zona' });
  }
  return rows[0].id;
}

export async function createStreet(input, actor) {
  return inTransaction(actor, async (client) => {
    const { rows: zones } = await client.query(
      'SELECT id FROM warehouse_zones WHERE zone_code = $1',
      [input.zoneCode],
    );
    if (zones.length === 0) {
      throw new DomainError({ status: 404, code: 'ZONA_NAO_ENCONTRADA', title: 'Zona não encontrada' });
    }
    const { rows } = await client.query(
      `INSERT INTO warehouse_streets (zone_id, street_code, pos_x, pos_y, rotation_deg)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, street_code`,
      [zones[0].id, input.streetCode, input.posX, input.posY, input.rotationDeg],
    );
    await audit(client, rows[0].id, 'RUA_CRIADA', actor, input);
    return { streetCode: rows[0].street_code, zoneCode: input.zoneCode };
  });
}

export async function createRack(input, actor) {
  return inTransaction(actor, async (client) => {
    const streetId = await findStreetId(client, input.zoneCode, input.streetCode);
    const { rows } = await client.query(
      `INSERT INTO warehouse_racks (street_id, rack_code, rack_type, levels_count, positions_per_level,
                                    pos_x, pos_y, rotation_deg, width_m, depth_m, height_m, capacity_kg_pos)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING id, rack_code`,
      [streetId, input.rackCode, input.rackType, input.levelsCount, input.positionsPerLevel,
       input.posX, input.posY, input.rotationDeg, input.widthM, input.depthM, input.heightM,
       input.capacityKgPos],
    );
    const { rows: generated } = await client.query(
      'SELECT fn_generate_rack_positions($1) AS total',
      [rows[0].id],
    );
    await audit(client, rows[0].id, 'RACK_CRIADO', actor, { ...input, positionsGenerated: generated[0].total });
    return {
      rack: { rackId: rows[0].id, rackCode: rows[0].rack_code, streetCode: input.streetCode, zoneCode: input.zoneCode },
      positionsGenerated: Number(generated[0].total),
    };
  });
}

export async function publishLayout(actor) {
  return inTransaction(actor, async (client) => {
    const { rows } = await client.query('SELECT fn_publish_layout($1) AS version', [actor.login]);
    return { version: Number(rows[0].version) };
  });
}

// Zonas com ruas e racks, para o editor e o mapa. Números vêm do Postgres como texto; convertidos aqui.
export async function listLayout() {
  const { rows } = await pool.query(`
    SELECT z.zone_code, z.name AS zone_name, z.is_bonded,
           st.street_code, st.pos_x AS street_x, st.pos_y AS street_y, st.rotation_deg AS street_rotation,
           r.id AS rack_id, r.rack_code, r.rack_type, r.pos_x, r.pos_y, r.rotation_deg,
           r.width_m, r.depth_m, r.height_m, r.levels_count, r.positions_per_level,
           (SELECT COUNT(*) FROM warehouse_slots s WHERE s.rack_id = r.id) AS positions_total
    FROM warehouse_zones z
    LEFT JOIN warehouse_streets st ON st.zone_id = z.id
    LEFT JOIN warehouse_racks r ON r.street_id = st.id
    ORDER BY z.zone_code, st.street_code, r.rack_code`);

  const zones = new Map();
  for (const row of rows) {
    if (!zones.has(row.zone_code)) {
      zones.set(row.zone_code, { zoneCode: row.zone_code, name: row.zone_name, isBonded: row.is_bonded, streets: new Map() });
    }
    const zone = zones.get(row.zone_code);
    if (!row.street_code) continue;
    if (!zone.streets.has(row.street_code)) {
      zone.streets.set(row.street_code, {
        streetCode: row.street_code,
        posX: Number(row.street_x),
        posY: Number(row.street_y),
        rotationDeg: Number(row.street_rotation),
        racks: [],
      });
    }
    if (row.rack_id) {
      zone.streets.get(row.street_code).racks.push({
        rackId: row.rack_id,
        rackCode: row.rack_code,
        rackType: row.rack_type,
        posX: Number(row.pos_x),
        posY: Number(row.pos_y),
        rotationDeg: Number(row.rotation_deg),
        widthM: Number(row.width_m),
        depthM: Number(row.depth_m),
        heightM: Number(row.height_m),
        levelsCount: row.levels_count,
        positionsPerLevel: row.positions_per_level,
        positionsTotal: Number(row.positions_total),
      });
    }
  }

  return [...zones.values()].map((zone) => ({ ...zone, streets: [...zone.streets.values()] }));
}

// Último layout importado do editor (snapshot), para o editor abrir o que está no banco. Null se nunca importou.
// `numero` diz de qual versão a pessoa partiu. Ele volta em /layout/salvar, para ninguém apagar o que outra pessoa salvou nesse meio-tempo.
export async function layoutAtual() {
  const { rows } = await pool.query(
    "SELECT version_no, snapshot FROM layout_versions WHERE snapshot ? 'versao' ORDER BY version_no DESC LIMIT 1",
  );
  return rows[0] ? { ...rows[0].snapshot, numero: rows[0].version_no } : null;
}

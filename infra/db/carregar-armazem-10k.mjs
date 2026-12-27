// Cria o armazém de exemplo no banco (mesmo caminho do botão do editor) e depois o estoque e os agendamentos de exemplo.
// Pode rodar de novo: o exemplo anterior é substituído, e o estoque só é criado se não houver estoque de exemplo. Etiquetas no padrão L.
import { criarArmazemExemplo } from '../../apps/api/src/layout/criarExemplo.js';
import { pool } from '../../apps/api/src/db.js';

const SEED_RANDOM = 0.42;
const TAXA_OCUPACAO = 0.85;
const ATOR = { login: 'coord.dev', name: 'Coordenadora de Teste' };

async function criarEstoque(client) {
  const { rows } = await client.query("SELECT COUNT(*)::int AS total FROM inventory_units WHERE dados_exemplo");
  if (rows[0].total > 0) return { criadas: 0, motivo: 'estoque já existe' };

  await client.query('SELECT setseed($1)', [SEED_RANDOM]);
  const { rowCount } = await client.query(
    `WITH posicoes AS (
       SELECT s.id AS slot_id, z.zone_code,
              ROW_NUMBER() OVER (ORDER BY s.slot_code) AS n
       FROM warehouse_slots s
       JOIN warehouse_zones z ON z.id = s.zone_id
       WHERE z.zone_code IN ('CORR_ALF', 'CORR_NAO') AND s.slot_type = 'RACK'
     ), escolhidas AS (
       SELECT * FROM posicoes WHERE random() < $1
     )
     INSERT INTO inventory_units (dados_exemplo, client_id, customs_regime, dta_number, current_slot_id,
                                  status, net_weight_kg, uom, last_movement_at, embalagem, lote_codigo, volumes)
     SELECT TRUE,
            (SELECT id FROM clients WHERE client_code = 'CLI-DEV'),
            CASE WHEN e.zone_code = 'CORR_ALF' AND random() < 0.2 THEN 'DTA'::customs_regime ELSE 'NACIONAL'::customs_regime END,
            CASE WHEN e.zone_code = 'CORR_ALF' AND random() < 0.2 THEN 'DTA-26/0100001' ELSE NULL END,
            e.slot_id,
            'DISPONIVEL',
            (100 + floor(random() * 800))::numeric,
            'UN',
            NOW(),
            (ARRAY['CAIXA_MADEIRA', 'PALETE_MADEIRA', 'BOBINA', 'ROLO'])[1 + floor(random() * 4)::int],
            (271000 + floor(e.n / 25))::int::text,
            (1 + floor(random() * 5))::numeric
     FROM escolhidas e`,
    [TAXA_OCUPACAO],
  );
  await client.query('SELECT fn_origem_desova_exemplo()');
  return { criadas: rowCount, motivo: null };
}

// Três agendamentos de exemplo, com parte do estoque reservado para eles (RESERVADA_CARGA).
async function criarAgendamentos(client) {
  const { rows } = await client.query("SELECT COUNT(*)::int AS total FROM load_appointments WHERE appointment_code LIKE 'AGD-10K-%'");
  if (rows[0].total > 0) return { criados: 0, motivo: 'já existem' };
  await client.query(`
    INSERT INTO load_appointments (appointment_code, client_id, plate, dock_code, status, scheduled_window_at, transportadora, veiculo)
    SELECT v.codigo, (SELECT id FROM clients WHERE client_code = 'CLI-DEV'), v.placa, v.doca, 'AGENDADO',
           NOW() + (v.horas || ' hours')::interval, v.transp, v.veiculo
    FROM (VALUES ('AGD-10K-01', 'PLA1A01', 'DOCA-01', '1', 'Transportadora Rápida Ltda', 'Carreta'),
                 ('AGD-10K-02', 'PLA2B02', 'DOCA-02', '2', 'Trans Norte Logística', 'Truck'),
                 ('AGD-10K-03', 'PLA3C03', 'DOCA-03', '3', 'Log Sul Cargas', 'Bitrem')) AS v(codigo, placa, doca, horas, transp, veiculo)`);
  const { rowCount } = await client.query(`
    WITH escolhidas AS (
      SELECT id, ROW_NUMBER() OVER (ORDER BY random()) AS n
      FROM inventory_units
      WHERE dados_exemplo AND status = 'DISPONIVEL' AND current_slot_id IS NOT NULL
      ORDER BY random() LIMIT 360
    ), ligadas AS (
      SELECT e.id AS unit_id, la.id AS appointment_id
      FROM escolhidas e
      JOIN load_appointments la ON la.appointment_code = 'AGD-10K-0' || (1 + (e.n % 3))
    ), inseridas AS (
      INSERT INTO appointment_items (appointment_id, unit_id, expected_qty, picked_qty)
      SELECT appointment_id, unit_id, 1, 0 FROM ligadas
      RETURNING unit_id
    )
    UPDATE inventory_units SET status = 'RESERVADA_CARGA' WHERE id IN (SELECT unit_id FROM inseridas)`);
  return { criados: 3, cargasReservadas: rowCount };
}

async function main() {
  const importacao = await criarArmazemExemplo(ATOR, { substituir: true });
  console.log('Layout importado:', JSON.stringify(importacao));

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.actor_user', $1, true), set_config('app.actor_name', $2, true)", [ATOR.login, ATOR.name]);
    const estoque = await criarEstoque(client);
    const agendamentos = await criarAgendamentos(client);
    console.log('Agendamentos:', JSON.stringify(agendamentos));
    await client.query('COMMIT');
    console.log('Estoque:', JSON.stringify(estoque));
  } catch (erro) {
    await client.query('ROLLBACK');
    throw erro;
  } finally {
    client.release();
  }

  const { rows } = await pool.query(`
    SELECT
      (SELECT COUNT(*) FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id WHERE z.zone_code IN ('CORR_ALF','CORR_NAO')) AS posicoes,
      (SELECT COUNT(*) FROM inventory_units WHERE dados_exemplo) AS unidades,
      (SELECT COUNT(*) FROM inventory_units WHERE dados_exemplo AND customs_regime = 'DTA') AS dta`);
  console.log('Conferência:', JSON.stringify(rows[0]));
}

main()
  .catch((erro) => {
    console.error('Falha ao carregar o armazém:', erro.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());

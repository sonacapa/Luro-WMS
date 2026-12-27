// Gera o estoque de exemplo no banco, nas posições do layout atual (dados fictícios de desenvolvimento).
// Só cria se ainda não houver estoque de exemplo. Etiquetas no padrão L (geradas pelo banco), com desova de origem.
import { auditar } from '../coletor/service.js';
import { inTransaction } from '../layout/service.js';

const SEED_RANDOM = 0.42;
const TAXA_OCUPACAO = 0.85;

async function criarCargas(client) {
  await client.query('SELECT setseed($1)', [SEED_RANDOM]);
  const { rowCount } = await client.query(
    `WITH posicoes AS (
       SELECT s.id AS slot_id, z.zone_code,
              ROW_NUMBER() OVER (ORDER BY s.slot_code) AS n
       FROM warehouse_slots s
       JOIN warehouse_zones z ON z.id = s.zone_id
       WHERE z.zone_code IN ('CORR_ALF', 'CORR_NAO') AND s.slot_type = 'RACK' AND s.is_active
         AND NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.current_slot_id = s.id)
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
  return rowCount;
}

// Três agendamentos de exemplo, cada um com dois lotes inteiros.
async function criarAgendamentos(client) {
  await client.query(`
    INSERT INTO load_appointments (appointment_code, client_id, plate, dock_code, status, scheduled_window_at, transportadora, veiculo)
    SELECT v.codigo, (SELECT id FROM clients WHERE client_code = 'CLI-DEV'), v.placa, v.doca, 'AGENDADO',
           NOW() + (v.horas || ' hours')::interval, v.transp, v.veiculo
    FROM (VALUES ('AGD-10K-01', 'PLA1A01', 'DOCA-01', '1', 'Transportadora Rápida Ltda', 'Carreta'),
                 ('AGD-10K-02', 'PLA2B02', 'DOCA-02', '2', 'Trans Norte Logística', 'Truck'),
                 ('AGD-10K-03', 'PLA3C03', 'DOCA-03', '3', 'Log Sul Cargas', 'Bitrem')) AS v(codigo, placa, doca, horas, transp, veiculo)
    ON CONFLICT (appointment_code) DO NOTHING`);
  const { rowCount } = await client.query(`
    WITH lotes AS (
      SELECT lote_codigo, ROW_NUMBER() OVER (ORDER BY random()) AS n FROM inventory_units
      WHERE status NOT IN ('EXPEDIDA', 'CANCELADA') AND lote_codigo IS NOT NULL GROUP BY lote_codigo
      HAVING bool_and(dados_exemplo AND status = 'DISPONIVEL' AND active_locks_count = 0 AND current_slot_id IS NOT NULL) ORDER BY 2 LIMIT 6
    ), ligadas AS (
      SELECT u.id AS unit_id, la.id AS appointment_id
      FROM lotes l JOIN inventory_units u ON u.lote_codigo = l.lote_codigo AND u.status = 'DISPONIVEL'
      JOIN load_appointments la ON la.appointment_code = 'AGD-10K-0' || (1 + (l.n % 3))
    ), inseridas AS (
      INSERT INTO appointment_items (appointment_id, unit_id, expected_qty, picked_qty)
      SELECT appointment_id, unit_id, 1, 0 FROM ligadas
      RETURNING unit_id
    )
    UPDATE inventory_units SET status = 'RESERVADA_CARGA' WHERE id IN (SELECT unit_id FROM inseridas)`);
  return rowCount;
}

export function gerarEstoqueExemplo(actor) {
  return inTransaction(actor, async (client) => {
    const { rows } = await client.query("SELECT COUNT(*)::int AS total FROM inventory_units WHERE dados_exemplo");
    if (rows[0].total > 0) return { criadas: 0, reservadas: 0, motivo: 'estoque de exemplo já existe' };
    const criadas = await criarCargas(client);
    await client.query('SELECT fn_origem_desova_exemplo()');
    const reservadas = await criarAgendamentos(client);
    await auditar(client, 'inventory_units', 'exemplo', 'ESTOQUE_EXEMPLO_GERADO', actor, null, { criadas, reservadas });
    return { criadas, reservadas, motivo: null };
  });
}

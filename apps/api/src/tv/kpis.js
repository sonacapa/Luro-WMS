// Indicadores do modo TV (spec, seção 9.5). Os números vêm da view v_tv_daily_kpis: a API não recalcula ocupação.
// A operação é por quantidade de volumes (ADR 0001), sem metro cúbico.
import { pool } from '../db.js';

const QUANTIDADE_DECIMALS = 3;

function toNumber(value) {
  return value === null || value === undefined ? 0 : Number(value);
}

function roundTo(value, decimals) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

// Percentual é o único cálculo feito aqui, a partir das duas quantidades.
function percentualCarregado(agendada, carregada) {
  if (agendada === 0) return 0;
  return Math.round((carregada / agendada) * 100);
}

export function toKpiResponse(row) {
  const agendada = roundTo(toNumber(row.quantidade_agendada), QUANTIDADE_DECIMALS);
  const carregada = roundTo(toNumber(row.quantidade_carregada), QUANTIDADE_DECIMALS);
  return {
    businessDate: row.business_date,
    vehicles: {
      total: toNumber(row.carregamentos_total),
      concluded: toNumber(row.carregamentos_concluidos),
      inProgress: toNumber(row.carregamentos_em_andamento),
      pending: toNumber(row.carregamentos_pendentes),
      withProblem: toNumber(row.carregamentos_com_problema),
    },
    lots: {
      scheduled: toNumber(row.lotes_agendados),
      loaded: toNumber(row.lotes_carregados),
    },
    quantity: {
      scheduled: agendada,
      loaded: carregada,
      loadedPercent: percentualCarregado(agendada, carregada),
    },
    loadingTime: {
      averageSeconds: Math.round(toNumber(row.tempo_medio_carregamento_seg)),
      totalSeconds: Math.round(toNumber(row.tempo_total_carregamento_seg)),
      inProgressSeconds: Math.round(toNumber(row.tempo_em_andamento_seg)),
    },
  };
}

const KPI_COLUMNS = `
  business_date::text AS business_date,
  carregamentos_total, carregamentos_concluidos, carregamentos_em_andamento,
  carregamentos_pendentes, carregamentos_com_problema,
  lotes_agendados, lotes_carregados,
  quantidade_agendada, quantidade_carregada,
  tempo_medio_carregamento_seg, tempo_total_carregamento_seg, tempo_em_andamento_seg`;

export async function getTodayKpis() {
  const { rows } = await pool.query(`SELECT ${KPI_COLUMNS} FROM v_tv_daily_kpis`);
  return toKpiResponse(rows[0]);
}

// Carregamentos de hoje, um por linha, para os cartões do TV mostrarem o detalhe ao clicar.
export async function getTodayLoads() {
  const { rows } = await pool.query(
    `SELECT la.appointment_code AS agendamento, la.plate AS placa, la.transportadora, la.veiculo,
            la.dock_code AS doca, la.status, la.scheduled_window_at AS "agendadoPara",
            la.arrived_at AS chegada, la.loading_started_at AS inicio, la.loading_finished_at AS fim,
            la.loading_started_by AS "iniciadoPor",
            COUNT(ai.id)::int AS etiquetas,
            COUNT(ai.id) FILTER (WHERE ai.picked_qty >= ai.expected_qty)::int AS coletadas,
            COUNT(DISTINCT COALESCE(u.lote_codigo, 'SEM LOTE')) FILTER (WHERE ai.id IS NOT NULL)::int AS lotes,
            COALESCE(SUM(u.volumes), 0)::float AS volumes,
            COALESCE(SUM(u.volumes) FILTER (WHERE ai.picked_qty >= ai.expected_qty), 0)::float AS "volumesCarregados",
            EXTRACT(EPOCH FROM (COALESCE(la.loading_finished_at, NOW()) - la.loading_started_at))::int AS "duracaoSeg"
     FROM load_appointments la
     LEFT JOIN appointment_items ai ON ai.appointment_id = la.id
     LEFT JOIN inventory_units u ON u.id = ai.unit_id
     WHERE (la.scheduled_window_at AT TIME ZONE 'America/Sao_Paulo')::date = (NOW() AT TIME ZONE 'America/Sao_Paulo')::date
       AND la.status <> 'CANCELADO'
     GROUP BY la.id
     ORDER BY la.scheduled_window_at`,
  );
  return rows;
}

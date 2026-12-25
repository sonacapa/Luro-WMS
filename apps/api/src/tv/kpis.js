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

// Desovas para o modo TV: pendentes e fechadas hoje (as desovas fictícias de origem do estoque, MBL-EX-*, ficam de fora).
export async function getTodayDevanning() {
  const { rows } = await pool.query(
    `SELECT s.id, s.container_no AS conteiner, s.master_bl AS "masterBl", s.dock_code AS doca, s.scheduled_at AS previsto,
            CASE s.status WHEN 'ABERTA' THEN 'AGUARDANDO_LACRE' WHEN 'DIVERGENCIA' THEN 'LACRE_DIVERGENTE'
                          WHEN 'EM_ANDAMENTO' THEN 'EM_ANDAMENTO' WHEN 'CONCLUIDA' THEN 'FECHADA' ELSE s.status::text END AS status,
            s.closed_at AS "fechadaEm", (s.status = 'ABERTA' AND s.customs_checked_at IS NULL) AS "semDocumento",
            (SELECT COUNT(*) FROM devanning_lots l WHERE l.session_id = s.id AND l.deconsolidated_at IS NULL)::int AS lotes,
            COALESCE((SELECT SUM(qty_declared) FROM devanning_lots l WHERE l.session_id = s.id AND l.deconsolidated_at IS NULL), 0)::float AS declarado,
            COALESCE((SELECT SUM(u.volumes) FROM inventory_units u WHERE u.devanning_session_id = s.id AND u.status <> 'CANCELADA' AND NOT u.aguarda_conferencia), 0)::float AS contado,
            (SELECT COUNT(*) FROM devanning_scans d WHERE d.session_id = s.id AND NOT d.cancelada AND d.divergence_type = 'FALTA')::int AS faltas,
            (SELECT COUNT(*) FROM devanning_scans d WHERE d.session_id = s.id AND NOT d.cancelada AND d.divergence_type = 'SOBRA')::int AS sobras,
            (SELECT COUNT(*) FROM devanning_scans d WHERE d.session_id = s.id AND NOT d.cancelada AND d.divergence_type = 'AVARIA')::int AS avarias
     FROM devanning_sessions s
     WHERE s.master_bl IS NOT NULL AND s.master_bl NOT LIKE 'MBL-EX-%'
       AND (s.status IN ('ABERTA', 'EM_ANDAMENTO', 'DIVERGENCIA')
            OR (s.status = 'CONCLUIDA' AND (s.closed_at AT TIME ZONE 'America/Sao_Paulo')::date = (NOW() AT TIME ZONE 'America/Sao_Paulo')::date))
     ORDER BY COALESCE(s.scheduled_at, s.opened_at)`,
  );
  const conta = (st) => rows.filter((r) => r.status === st).length;
  const abertas = rows.filter((r) => r.status !== 'FECHADA');
  return {
    resumo: {
      aguardandoLacre: conta('AGUARDANDO_LACRE'),
      emAndamento: conta('EM_ANDAMENTO'),
      lacreDivergente: conta('LACRE_DIVERGENTE'),
      fechadasHoje: conta('FECHADA'),
      volumesDeclarados: abertas.reduce((a, r) => a + r.declarado, 0),
      volumesContados: abertas.reduce((a, r) => a + r.contado, 0),
      faltas: rows.reduce((a, r) => a + r.faltas, 0),
      sobras: rows.reduce((a, r) => a + r.sobras, 0),
      avarias: rows.reduce((a, r) => a + r.avarias, 0),
    },
    desovas: rows,
  };
}

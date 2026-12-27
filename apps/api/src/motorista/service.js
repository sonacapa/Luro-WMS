// O que o motorista vê do agendamento dele. Só o necessário para carregar: nada de aduana, posição no armazém ou outros veículos.
import { minutosDeAtraso } from '../agendamentos/atraso.js';
import { auditar } from '../coletor/service.js';
import { pool } from '../db.js';
import { lerFoto } from '../desova/vistoria.js';
import { fotoDaAvaria } from '../estoque/avaria.js';
import { AVARIADA_SQL, termoDeAvaria } from '../estoque/saidaAvariada.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { dadosDoTerminal } from '../terminal/service.js';
import { MOTORISTA, VISIVEL_SQL } from './acesso.js';

const MIN_MS = 60_000;
const ETAPA = { AGENDADO: 'PENDENTE', NO_PATIO: 'NO_TERMINAL', EM_DOCA: 'LIBERADO', CARREGANDO: 'CARREGANDO', CONFERIDO: 'CARREGADO', FINALIZADO: 'CONCLUIDO', RETIDO_BLOQUEIO: 'PROCURE_A_EQUIPE', NO_SHOW: 'PROCURE_A_EQUIPE' };
const minutos = (de, ate) => (de ? Math.max(0, Math.floor((new Date(ate) - new Date(de)) / MIN_MS)) : null);
const naoEncontrado = () => new DomainError({ status: 404, code: 'AGENDAMENTO_NAO_ENCONTRADO', title: 'Agendamento não encontrado' });

// Volumes avariados de cada etiqueta: o que foi registrado na desova e no armazém, sem passar do total dela.
const AVARIADOS_SQL = `LEAST(COALESCE(u.volumes, 1e9),
  COALESCE((SELECT SUM(d.qty_counted) FROM devanning_scans d WHERE d.unit_id = u.id AND d.divergence_type = 'AVARIA' AND NOT d.cancelada), 0)
  + COALESCE((SELECT SUM(x.qty) FROM unit_damages x WHERE x.unit_id = u.id), 0))`;

export function verAgendamento({ status, a_caminho, ...a }, agora = new Date()) {
  const passou = minutosDeAtraso(a.agendadoPara, agora);
  // Chegou e não foi liberado: quem atrasou foi o terminal. Não chegou: foi o motorista.
  const atraso = passou > 0 && (status === 'AGENDADO' || status === 'NO_PATIO') ? { de: status === 'AGENDADO' ? 'MOTORISTA' : 'TERMINAL', minutos: passou } : null;
  const fimDaEspera = a.liberado ?? a.inicio;
  return {
    ...a, etapa: ETAPA[status], atraso,
    aCaminho: Boolean(a_caminho),
    espera: status === 'NO_PATIO' ? minutos(a.chegada, agora) : a.chegada && fimDaEspera ? minutos(a.chegada, fimDaEspera) : null,
    carregamento: a.inicio ? minutos(a.inicio, a.fim ?? agora) : null,
    total: a.chegada && a.fim ? minutos(a.chegada, a.fim) : null,
  };
}

export async function agendamentosDoMotorista(celular) {
  const { rows } = await pool.query(
    `SELECT la.appointment_code AS agendamento, la.plate AS placa, la.transportadora, la.status, la.dock_code AS doca, la.scheduled_window_at AS "agendadoPara",
            la.arrived_at AS chegada, la.called_to_dock_at AS liberado, la.loading_started_at AS inicio, la.loading_finished_at AS fim, la.motorista_a_caminho_em AS a_caminho,
            COALESCE(SUM(u.volumes), 0)::float AS volumes,
            COALESCE(SUM(u.volumes) FILTER (WHERE ai.picked_qty >= ai.expected_qty), 0)::float AS "volumesCarregados",
            COALESCE(SUM(${AVARIADOS_SQL}) FILTER (WHERE ${AVARIADA_SQL}), 0)::float AS "volumesAvariados"
     FROM load_appointments la LEFT JOIN appointment_items ai ON ai.appointment_id = la.id LEFT JOIN inventory_units u ON u.id = ai.unit_id
     WHERE la.motorista_celular = $1 AND ${VISIVEL_SQL}
     GROUP BY la.id ORDER BY la.status = 'FINALIZADO', la.scheduled_window_at`, [celular]);
  await pool.query(`UPDATE load_appointments la SET motorista_viu_em = NOW() WHERE la.motorista_celular = $1 AND la.motorista_viu_em IS NULL AND ${VISIVEL_SQL}`, [celular]);
  const { nome, endereco } = (await dadosDoTerminal()) ?? {};
  const agora = new Date();
  return { agora, terminal: { nome: nome ?? null, endereco: endereco ?? null }, agendamentos: rows.map((a) => verAgendamento(a, agora)) };
}

async function exigirDele(executor, celular, codigo) {
  const { rows: [a] } = await executor.query(`SELECT la.id, la.status, la.motorista_a_caminho_em AS a_caminho FROM load_appointments la WHERE la.appointment_code = $1 AND la.motorista_celular = $2 AND ${VISIVEL_SQL}`, [codigo, celular]);
  if (!a) throw naoEncontrado();
  return a;
}

export function estouIndo(celular, codigo) {
  return inTransaction(MOTORISTA, async (client) => {
    const a = await exigirDele(client, celular, codigo);
    if (a.status !== 'EM_DOCA') throw new DomainError({ status: 409, code: 'STATUS_INVALIDO', title: 'O agendamento mudou. Veja a situação na tela.' });
    if (!a.a_caminho) {
      await client.query('UPDATE load_appointments SET motorista_a_caminho_em = NOW() WHERE id = $1', [a.id]);
      await auditar(client, 'load_appointments', codigo, 'MOTORISTA_A_CAMINHO', MOTORISTA, null, {});
    }
    return { agendamento: codigo };
  });
}

// O termo é o mesmo da equipe, só para leitura. Os endereços das fotos apontam para as rotas do motorista.
export async function termoDoMotorista(celular, codigo) {
  await exigirDele(pool, celular, codigo);
  const termo = await termoDeAvaria(codigo);
  const proprio = (f) => `/motorista/agendamentos/${codigo}/fotos${f}`;
  const lotes = termo.lotes.map((l) => ({ ...l, itens: l.itens.map((i) => ({ ...i, avarias: i.avarias.map((a) => ({ ...a, fotos: a.fotos.map(proprio) })) })) }));
  const { rowCount } = await pool.query("SELECT 1 FROM audit_logs WHERE entity = 'load_appointments' AND entity_id = $1 AND action = 'MOTORISTA_LEU_TERMO' LIMIT 1", [codigo]);
  if (rowCount === 0 && lotes.length > 0) await inTransaction(MOTORISTA, (client) => auditar(client, 'load_appointments', codigo, 'MOTORISTA_LEU_TERMO', MOTORISTA, null, { lotes: lotes.map((l) => l.lote) }));
  return { ...termo, lotes };
}

// Só abre foto que está no termo deste agendamento.
export async function fotoDoTermo(celular, codigo, caminho) {
  await exigirDele(pool, celular, codigo);
  const semFoto = () => new DomainError({ status: 404, code: 'FOTO_NAO_ENCONTRADA', title: 'Foto não encontrada' });
  const termo = await termoDeAvaria(codigo);
  if (!termo.lotes.some((l) => l.itens.some((i) => i.avarias.some((a) => a.fotos.includes(caminho))))) throw semFoto();
  const daDesova = /^\/devanning\/([^/]+)\/fotos\/([^/]+)$/.exec(caminho);
  if (daDesova) return lerFoto(daDesova[1], daDesova[2]);
  const doArmazem = /^\/avarias\/([^/]+)\/foto$/.exec(caminho);
  if (doArmazem) return fotoDaAvaria(doArmazem[1]);
  throw semFoto();
}

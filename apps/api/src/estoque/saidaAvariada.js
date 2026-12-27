// Carga avariada pode sair com o lote. O que ela exige: avaria registrada (tipo, motivo, medidas e foto) e o termo entregue ao motorista.
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { auditar } from '../coletor/service.js';
import { impedimentoDaTrava } from '../coletor/avariada.js';
import { avariasDaEtiqueta } from './avaria.js';

const REGISTRADA_SQL = `(EXISTS (SELECT 1 FROM unit_damages d WHERE d.unit_id = u.id) OR EXISTS (SELECT 1 FROM devanning_scans d WHERE d.unit_id = u.id AND d.divergence_type = 'AVARIA' AND NOT d.cancelada))`;
// Alias `u`. Toda trava impede a saída, menos a de avaria já registrada.
export const TRAVADA_PARA_SAIR_SQL = `(u.active_locks_count > 0 AND EXISTS (SELECT 1 FROM unit_locks k WHERE k.unit_id = u.id AND k.is_active AND (k.lock_type <> 'BLOQ_AVARIA' OR NOT ${REGISTRADA_SQL})))`;
export const AVARIADA_SQL = "(u.active_locks_count > 0 AND EXISTS (SELECT 1 FROM unit_locks k WHERE k.unit_id = u.id AND k.is_active AND k.lock_type = 'BLOQ_AVARIA'))";

// Por que a etiqueta não pode ser separada ou carregada: { motivo, mensagem } ou null.
export async function impedimentoDeSaida(client, unidade) {
  if (Number(unidade.active_locks_count) === 0) return null;
  const { rowCount } = await client.query("SELECT 1 FROM unit_locks WHERE unit_id = $1 AND is_active AND lock_type <> 'BLOQ_AVARIA' LIMIT 1", [unidade.id]);
  if (rowCount > 0) return { motivo: 'UNIDADE_BLOQUEADA', mensagem: 'Etiqueta bloqueada. Não pode sair.' };
  return impedimentoDaTrava(client, unidade);
}

// Avariadas do agendamento que ainda não estão em nenhum termo entregue.
export const SEM_TERMO_SQL = `NOT EXISTS (SELECT 1 FROM damage_terms t WHERE t.appointment_id = ai.appointment_id AND u.lpn = ANY(t.etiquetas))`;
export async function avariadasSemTermo(client, agendamentoId) {
  const { rows } = await client.query(
    `SELECT u.lpn FROM appointment_items ai JOIN inventory_units u ON u.id = ai.unit_id WHERE ai.appointment_id = $1 AND ${AVARIADA_SQL} AND ${SEM_TERMO_SQL} ORDER BY u.lpn`, [agendamentoId]);
  return rows.map((r) => r.lpn);
}

const naoEncontrado = (codigo) => new DomainError({ status: 404, code: 'AGENDAMENTO_NAO_ENCONTRADO', title: 'Agendamento não encontrado', detail: codigo });

export async function termoDeAvaria(codigo) {
  const { rows: [a] } = await pool.query(
    `SELECT id, appointment_code AS agendamento, plate AS placa, transportadora, veiculo, dock_code AS doca, status FROM load_appointments WHERE appointment_code = $1`, [codigo]);
  if (!a) throw naoEncontrado(codigo);
  const [{ rows: itens }, { rows: entregas }] = await Promise.all([
    pool.query(
      `SELECT u.lpn AS etiqueta, u.lote_codigo AS lote, u.volumes::float AS volumes, COALESCE(l.house_bl, u.bl_number) AS "houseBl", s.container_no AS conteiner,
              l.consignee_name AS consignatario, l.cargo_description AS mercadoria, ${SEM_TERMO_SQL} AS "semTermo"
       FROM appointment_items ai JOIN inventory_units u ON u.id = ai.unit_id LEFT JOIN devanning_lots l ON l.id = u.devanning_lot_id
       LEFT JOIN devanning_sessions s ON s.id = l.session_id WHERE ai.appointment_id = $1 AND ${AVARIADA_SQL} ORDER BY u.lote_codigo, u.lpn`, [a.id]),
    pool.query('SELECT motorista, etiquetas, entregue_por AS "entreguePor", entregue_em AS "entregueEm" FROM damage_terms WHERE appointment_id = $1 ORDER BY entregue_em', [a.id]),
  ]);
  const { id, ...cabecalho } = a;
  return { ...cabecalho, itens: await Promise.all(itens.map(async (i) => ({ ...i, avarias: await avariasDaEtiqueta(i.etiqueta) }))), entregas };
}

const NO_TERMINAL = ['NO_PATIO', 'EM_DOCA', 'CARREGANDO', 'CONFERIDO', 'RETIDO_BLOQUEIO'];
// `etiquetas` é o que estava no papel: se mudou enquanto a pessoa imprimia, o termo entregue estaria incompleto.
export function entregarTermo(codigo, dados, ator) {
  const motorista = typeof dados?.motorista === 'string' ? dados.motorista.trim().slice(0, 80) : '';
  const doPapel = Array.isArray(dados?.etiquetas) ? dados.etiquetas.map(String).sort() : [];
  if (motorista.length < 3) throw new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Informe o nome do motorista.' });
  return inTransaction(ator, async (client) => {
    const { rows: [a] } = await client.query('SELECT id, status, plate FROM load_appointments WHERE appointment_code = $1 FOR UPDATE', [codigo]);
    if (!a) throw naoEncontrado(codigo);
    if (!NO_TERMINAL.includes(a.status)) throw new DomainError({ status: 409, code: 'STATUS_INVALIDO', title: 'O termo é entregue com o veículo no terminal. Registre a chegada primeiro.' });
    const { rows } = await client.query(`SELECT u.lpn FROM appointment_items ai JOIN inventory_units u ON u.id = ai.unit_id WHERE ai.appointment_id = $1 AND ${AVARIADA_SQL} ORDER BY u.lpn`, [a.id]);
    const agora = rows.map((r) => r.lpn).sort();
    if (agora.length === 0) throw new DomainError({ status: 409, code: 'SEM_AVARIA', title: 'Este carregamento não tem carga avariada.' });
    if (agora.join() !== doPapel.join()) throw new DomainError({ status: 409, code: 'TERMO_DESATUALIZADO', title: 'As avarias deste carregamento mudaram. Abra o termo de novo e imprima outra vez.' });
    await client.query('INSERT INTO damage_terms (appointment_id, motorista, etiquetas, entregue_por) VALUES ($1, $2, $3, $4)', [a.id, motorista, agora, ator.login]);
    await auditar(client, 'load_appointments', codigo, 'TERMO_AVARIA_ENTREGUE', ator, null, { motorista, etiquetas: agora, placa: a.plate });
    return { agendamento: codigo, mensagem: `Termo de avaria entregue a ${motorista}.` };
  });
}

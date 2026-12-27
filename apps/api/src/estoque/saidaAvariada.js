// Carga avariada pode sair com o lote. O que ela exige: avaria registrada (tipo, motivo, medidas e foto), que é o que vai escrito no termo entregue ao motorista.
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { auditar } from '../coletor/service.js';
import { impedimentoDaTrava } from '../coletor/avariada.js';
import { avariasDaEtiqueta } from './avaria.js';
import { dadosDoTerminal } from '../terminal/service.js';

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

const naoEncontrado = (codigo) => new DomainError({ status: 404, code: 'AGENDAMENTO_NAO_ENCONTRADO', title: 'Agendamento não encontrado', detail: codigo });

// Dados do termo, por lote: cada lote é uma folha, porque cada cliente recebe só o que é dele. `lote` nulo traz todos do carregamento.
export async function termoDeAvaria(codigo, lote = null) {
  const { rows: [a] } = await pool.query(
    'SELECT id, appointment_code AS agendamento, plate AS placa, transportadora, veiculo FROM load_appointments WHERE appointment_code = $1', [codigo]);
  if (!a) throw naoEncontrado(codigo);
  const { rows } = await pool.query(
    `SELECT u.lpn AS etiqueta, u.lote_codigo AS lote, u.volumes::float AS volumes, COALESCE(l.house_bl, u.bl_number) AS "houseBl", s.container_no AS conteiner,
            l.consignee_name AS consignatario, l.cargo_description AS mercadoria
     FROM appointment_items ai JOIN inventory_units u ON u.id = ai.unit_id LEFT JOIN devanning_lots l ON l.id = u.devanning_lot_id
     LEFT JOIN devanning_sessions s ON s.id = l.session_id
     WHERE ai.appointment_id = $1 AND ${AVARIADA_SQL} AND ($2::text IS NULL OR u.lote_codigo = $2) ORDER BY u.lote_codigo, u.lpn`, [a.id, lote]);
  const itens = await Promise.all(rows.map(async (i) => ({ ...i, avarias: await avariasDaEtiqueta(i.etiqueta) })));
  const { id, ...cabecalho } = a;
  const lotes = [...new Set(itens.map((i) => i.lote))].map((l) => ({ lote: l, itens: itens.filter((i) => i.lote === l) }));
  return { ...cabecalho, terminal: await dadosDoTerminal(), lotes };
}

// Só para o histórico: quem abriu a impressão do termo e quando. Não libera nem impede nada.
export function registrarImpressao(codigo, lote, ator) {
  return inTransaction(ator, async (client) => {
    const { rows } = await client.query(
      `SELECT DISTINCT u.lote_codigo AS lote FROM load_appointments la JOIN appointment_items ai ON ai.appointment_id = la.id JOIN inventory_units u ON u.id = ai.unit_id
       WHERE la.appointment_code = $1 AND ${AVARIADA_SQL} AND ($2::text IS NULL OR u.lote_codigo = $2) ORDER BY 1`, [codigo, lote]);
    if (rows.length === 0) throw new DomainError({ status: 404, code: 'SEM_AVARIA', title: 'Não há carga avariada neste carregamento' });
    await auditar(client, 'load_appointments', codigo, 'TERMO_AVARIA_IMPRESSO', ator, null, { lotes: rows.map((x) => x.lote) });
    return { agendamento: codigo };
  });
}

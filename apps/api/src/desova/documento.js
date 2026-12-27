// Liberação da desova pela documentação de importação (IN RFB 800/2007, art. 36): carga sem bloqueio registrado e, quando
// consolidada, com a desconsolidação concluída na Receita. Marca a data; só então o contêiner entra na lista do conferente.
import { recusarDocaDaDesova } from '../agendamentos/docas.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { auditar, negado } from '../coletor/service.js';
import { invalido, lotesComProgresso, sessaoTravada, txt } from './comum.js';

const TIPOS = ['DIRETO', 'CONSOLIDADO'];
const conflito = (code, title) => new DomainError({ status: 409, code, title });

// Contêiner que a documentação ainda não liberou não recebe etiqueta, conferência de lacre nem abertura. Null quando pode.
export const recusaSemLiberacao = (s) => (s.customs_checked_at || s.seal_broken_at ? null
  : negado('DOCUMENTO_NAO_CONFIRMADO', null, 'A documentação de importação ainda não liberou este contêiner para desova.'));

export function confirmarDocumento(id, dados, ator) {
  const referencia = txt(dados.referencia, 300);
  if (!TIPOS.includes(dados.tipo)) throw invalido('Informe se a carga é direta ou consolidada.');
  if (dados.semBloqueio !== true) throw invalido('Confirme que não há bloqueio registrado para a carga.');
  if (!referencia) throw invalido('Informe a consulta ou o documento conferido.');
  const previsto = typeof dados.previsto === 'string' ? new Date(dados.previsto) : null;
  if (!previsto || Number.isNaN(previsto.getTime())) throw invalido('Informe a data e a hora da desova.');
  return inTransaction(ator, async (client) => {
    const s = await sessaoTravada(client, id);
    if (s.seal_broken_at || s.status === 'CONCLUIDA') throw conflito('LACRE_JA_ROMPIDO', 'O contêiner já foi aberto');
    const doca = txt(dados.doca, 20)?.toUpperCase() ?? null;
    await recusarDocaDaDesova(client, doca);
    const lotes = await lotesComProgresso(client, id);
    const soMaster = lotes.length === 1 && lotes[0].houseBl === s.master_bl;
    if (dados.tipo === 'DIRETO' && !soMaster) throw conflito('CARGA_CONSOLIDADA', 'Este contêiner tem BL house. Confirme como carga consolidada');
    if (dados.tipo === 'CONSOLIDADO' && soMaster) throw conflito('DESCONSOLIDACAO_PENDENTE', 'Só o BL master está registrado. A carga consolidada precisa dos BLs house');
    await client.query(
      'UPDATE devanning_sessions SET customs_check_type = $2, customs_check_reference = $3, customs_checked_by = $4, customs_checked_at = NOW(), scheduled_at = $5, dock_code = COALESCE($6, dock_code) WHERE id = $1',
      [id, dados.tipo, referencia, ator.login, previsto, doca],
    );
    await auditar(client, 'devanning_sessions', s.container_no, 'DOCUMENTO_CONFIRMADO', ator, null, { tipo: dados.tipo, referencia, semBloqueio: true, previsto, doca });
    return { id, tipo: dados.tipo, mensagem: `Contêiner ${s.container_no} liberado. Ele já está na lista da Desova.` };
  });
}

// Surgiu um bloqueio ou a data mudou: o contêiner sai da lista do conferente. Depois de aberto não há como retirar.
export function retirarLiberacao(id, dados, ator) {
  const motivo = txt(dados.motivo, 500);
  if (!motivo) throw invalido('Informe o motivo.');
  return inTransaction(ator, async (client) => {
    const s = await sessaoTravada(client, id);
    if (s.seal_broken_at || s.status === 'CONCLUIDA') throw conflito('LACRE_JA_ROMPIDO', 'O contêiner já foi aberto');
    if (!s.customs_checked_at) throw conflito('NAO_LIBERADO', 'O contêiner não está liberado');
    await desfazerConfirmacao(client, id);
    await auditar(client, 'devanning_sessions', s.container_no, 'LIBERACAO_RETIRADA', ator, null, { motivo });
    return { id, mensagem: `Liberação retirada. O contêiner ${s.container_no} saiu da lista da Desova.` };
  });
}

export async function desfazerConfirmacao(client, id) {
  await client.query(
    'UPDATE devanning_sessions SET customs_check_type = NULL, customs_check_reference = NULL, customs_checked_by = NULL, customs_checked_at = NULL WHERE id = $1', [id]);
}

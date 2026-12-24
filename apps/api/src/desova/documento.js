// Confirmação aduaneira antes de abrir o contêiner (IN RFB 800/2007, art. 36): carga sem bloqueio registrado e, quando
// consolidada, com a desconsolidação concluída no sistema da Receita. É da coordenação, não do conferente.
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { auditar } from '../coletor/service.js';
import { invalido, lotesComProgresso, sessaoTravada, txt } from './comum.js';

const TIPOS = ['DIRETO', 'CONSOLIDADO'];
const conflito = (code, title) => new DomainError({ status: 409, code, title });

// Contêiner só com carga nacional não depende da confirmação.
export const exigeDocumento = (lotes) => lotes.some((l) => l.regime !== 'NACIONAL');

export function confirmarDocumento(id, dados, ator) {
  const referencia = txt(dados.referencia, 300);
  if (!TIPOS.includes(dados.tipo)) throw invalido('Informe se a carga é direta ou consolidada.');
  if (dados.semBloqueio !== true) throw invalido('Confirme que não há bloqueio registrado para a carga.');
  if (!referencia) throw invalido('Informe a consulta ou o documento conferido.');
  return inTransaction(ator, async (client) => {
    const s = await sessaoTravada(client, id);
    if (s.seal_broken_at || s.status === 'CONCLUIDA') throw conflito('LACRE_JA_ROMPIDO', 'O contêiner já foi aberto');
    const lotes = await lotesComProgresso(client, id);
    const soMaster = lotes.length === 1 && lotes[0].houseBl === s.master_bl;
    if (dados.tipo === 'DIRETO' && !soMaster) throw conflito('CARGA_CONSOLIDADA', 'Este contêiner tem BL house. Confirme como carga consolidada');
    if (dados.tipo === 'CONSOLIDADO' && soMaster) throw conflito('DESCONSOLIDACAO_PENDENTE', 'Só o BL master está registrado. Registre os BLs house na etapa BLs antes de confirmar');
    await client.query(
      'UPDATE devanning_sessions SET customs_check_type = $2, customs_check_reference = $3, customs_checked_by = $4, customs_checked_at = NOW() WHERE id = $1',
      [id, dados.tipo, referencia, ator.login],
    );
    await auditar(client, 'devanning_sessions', s.container_no, 'DOCUMENTO_CONFIRMADO', ator, null, { tipo: dados.tipo, referencia, semBloqueio: true });
    return { id, tipo: dados.tipo, mensagem: 'Documentação confirmada. O contêiner pode ser aberto.' };
  });
}

export async function desfazerConfirmacao(client, id) {
  await client.query(
    'UPDATE devanning_sessions SET customs_check_type = NULL, customs_check_reference = NULL, customs_checked_by = NULL, customs_checked_at = NULL WHERE id = $1', [id]);
}

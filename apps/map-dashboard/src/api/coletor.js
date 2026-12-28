// Chamadas do coletor. Cada ação de escrita envia uma Idempotency-Key nova (UUID), para o reenvio ser seguro.
import { request } from './client.js';

const novaChave = () => globalThis.crypto.randomUUID();
const escrita = (token, caminho, corpo, chave = novaChave()) =>
  request(caminho, { method: 'POST', token, body: corpo, headers: { 'Idempotency-Key': chave } });

export const resumoColetor = (token) => request('/collector/resumo', { token });
export const listarAgendamentos = (token, periodo = 'hoje') =>
  request(`/collector/agendamentos?periodo=${periodo}`, { token });
export const detalharAgendamento = (token, codigo) =>
  request(`/collector/agendamentos/${encodeURIComponent(codigo)}`, { token });
export const listarLotes = (token, codigo) =>
  request(`/collector/agendamentos/${encodeURIComponent(codigo)}/lotes`, { token });
export const etiquetasPendentesLote = (token, codigo, lote) =>
  request(`/collector/agendamentos/${encodeURIComponent(codigo)}/lotes/${encodeURIComponent(lote)}/pendentes`, { token });
export const registroAgendamento = (token, codigo) =>
  request(`/collector/agendamentos/${encodeURIComponent(codigo)}/registro`, { token });
export const veiculosNoTerminal = (token) => request('/collector/terminal', { token });
export const registrarChegada = (token, agendamento) => escrita(token, '/collector/chegada', { agendamento });
export const iniciarCarregamento = (token, agendamento) => escrita(token, '/collector/iniciar', { agendamento });
export const coletarEtiqueta = (token, { agendamento, lpn }) => escrita(token, '/collector/coleta', { agendamento, lpn });

export const semPosicao = (token) => request('/collector/sem-posicao', { token });
// Onde guardar, perto do mesmo lote. `fora`: posições que a pessoa já recusou nesta carga.
export const sugestaoParaEtiqueta = (token, lpn, fora = []) =>
  request(`/collector/sugestao/${encodeURIComponent(lpn)}${fora.length ? `?fora=${encodeURIComponent(fora.join(','))}` : ''}`, { token }).then((r) => r.sugestao);
export const prateleiraDaPosicao = (token, codigo, lote, desde) =>
  request(`/collector/prateleira?codigo=${encodeURIComponent(codigo)}${lote ? `&lote=${encodeURIComponent(lote)}` : ''}${desde ? `&desde=${desde}` : ''}`, { token }).then((r) => r.prateleira);
export const registrarNaoAchei = (token, lpn, motivo) => escrita(token, '/collector/nao-achei', { lpn, motivo });
export const sugestoesSeparacao = (token) => request('/collector/sugestao?area=SEPARACAO', { token });
// `confirmado`: quantas etiquetas a pessoa viu na posição antes de aceitar guardar mais uma.
// Consultas usadas para o ✓ do campo (só marca quando o servidor confirma).
export const consultarPosicao = (token, codigo) =>
  request(`/collector/posicao?codigo=${encodeURIComponent(codigo)}`, { token });
export const buscarColetor = (token, termo) =>
  request(`/collector/busca?q=${encodeURIComponent(termo)}`, { token });

export const enderecarLpn = (token, { lpn, destino, semBipe }, chave, confirmado) =>
  escrita(token, '/collector/enderecamento', { lpn, destino, confirmado, semBipe }, chave);
export const transferirLpn = (token, { lpn, origem, destino, semBipe }, chave, confirmado) =>
  escrita(token, '/collector/transferencia', { lpn, origem, destino, confirmado, semBipe }, chave);
export const consultarTroca = (token, etiqueta) => request(`/collector/troca-etiqueta/${encodeURIComponent(etiqueta)}`, { token });
export const trocarEtiqueta = (token, dados) => escrita(token, '/collector/troca-etiqueta', dados);
export const listaDeSeparacao = (token) => request('/collector/separacao', { token });
export const separarEtiqueta = (token, { lpn, destino }, chave, confirmado) => escrita(token, '/collector/separacao', { lpn, destino, confirmado }, chave);

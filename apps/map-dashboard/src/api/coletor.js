// Chamadas do coletor. Cada ação de escrita envia uma Idempotency-Key nova (UUID), para o reenvio ser seguro.
import { request } from './client.js';

const novaChave = () => globalThis.crypto.randomUUID();
const escrita = (token, caminho, corpo) =>
  request(caminho, { method: 'POST', token, body: corpo, headers: { 'Idempotency-Key': novaChave() } });

export const listarAgendamentos = (token) => request('/collector/agendamentos', { token });
export const detalharAgendamento = (token, codigo) =>
  request(`/collector/agendamentos/${encodeURIComponent(codigo)}`, { token });
export const veiculosNoTerminal = (token) => request('/collector/terminal', { token });
export const registrarChegada = (token, agendamento) => escrita(token, '/collector/chegada', { agendamento });
export const iniciarCarregamento = (token, agendamento) => escrita(token, '/collector/iniciar', { agendamento });
export const coletarEtiqueta = (token, { agendamento, lpn }) => escrita(token, '/collector/coleta', { agendamento, lpn });
export const sugestaoPosicao = (token) => request('/collector/sugestao', { token });
export const buscarColetor = (token, termo) =>
  request(`/collector/busca?q=${encodeURIComponent(termo)}`, { token });
export const enderecarLpn = (token, { lpn, destino }) => escrita(token, '/collector/enderecamento', { lpn, destino });
export const transferirLpn = (token, { lpn, origem, destino }) =>
  escrita(token, '/collector/transferencia', { lpn, origem, destino });

export const separarEtiqueta = (token, { lpn, destino }) => escrita(token, '/collector/separacao', { lpn, destino });
export const sugestaoSeparacao = (token) => request('/collector/sugestao?area=SEPARACAO', { token });
export const listarLotes = (token, codigo) =>
  request(`/collector/agendamentos/${encodeURIComponent(codigo)}/lotes`, { token });
export const etiquetasPendentesLote = (token, codigo, lote) =>
  request(`/collector/agendamentos/${encodeURIComponent(codigo)}/lotes/${encodeURIComponent(lote)}/pendentes`, { token });
export const registroAgendamento = (token, codigo) =>
  request(`/collector/agendamentos/${encodeURIComponent(codigo)}/registro`, { token });

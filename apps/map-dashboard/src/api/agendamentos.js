// Agendamentos do painel: criar, listar, chamar para doca, não comparecimento e fechar.
import { request } from './client.js';

export const listarAgendamentosPainel = (token) => request('/appointments', { token });
export const opcoesDeAgendamento = (token) => request('/appointments/opcoes', { token });
export const criarAgendamento = (token, dados) => request('/appointments', { method: 'POST', token, body: dados });
const acao = (nome) => (token, codigo, corpo = {}) =>
  request(`/appointments/${encodeURIComponent(codigo)}/${nome}`, { method: 'POST', token, body: corpo });
export const chamarParaDoca = acao('call-to-dock');
export const marcarNaoCompareceu = acao('no-show');
export const fecharAgendamento = acao('close');
export const reverterAgendamento = acao('revert');
export const cancelarAgendamento = acao('cancel');
export const editarAgendamento = (token, codigo, dados) => request(`/appointments/${encodeURIComponent(codigo)}`, { method: 'PATCH', token, body: dados });

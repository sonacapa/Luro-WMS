// Desova: painel (criar, listar, detalhe, liberar lacre, fechar) e coletor (lacre, etiquetas, divergências).
import { request } from './client.js';

const chave = () => ({ 'Idempotency-Key': globalThis.crypto.randomUUID() });

export const listarDesovas = (token, filtro = 'todas') => request(`/devanning${filtro && filtro !== 'todas' ? `?filtro=${filtro}` : ''}`, { token });
export const reverterDesova = (token, id) => request(`/devanning/${id}/revert`, { method: 'POST', token, body: {} });
export const criarDesova = (token, dados) => request('/devanning', { method: 'POST', token, body: dados });
export const detalheDesova = (token, id) => request(`/devanning/${id}`, { token });
export const liberarLacre = (token, id, dados) => request(`/devanning/${id}/release-seal`, { method: 'POST', token, body: dados });
export const fecharDesova = (token, id, dados) => request(`/devanning/${id}/close`, { method: 'POST', token, body: dados });

export const desovasAbertas = (token) => request('/collector/desovas', { token });
export const conferirLacre = (token, id, dados) => request(`/collector/desovas/${id}/lacre`, { method: 'POST', token, body: dados, headers: chave() });
export const gerarEtiqueta = (token, id, dados) => request(`/collector/desovas/${id}/etiquetas`, { method: 'POST', token, body: dados, headers: chave() });
export const cancelarEtiqueta = (token, id, lpn) => request(`/collector/desovas/${id}/etiquetas/${encodeURIComponent(lpn)}/cancelar`, { method: 'POST', token, body: {} });
export const registrarDivergencia = (token, id, dados) => request(`/collector/desovas/${id}/divergencias`, { method: 'POST', token, body: dados, headers: chave() });

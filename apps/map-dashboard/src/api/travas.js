// Travas de unidades (aplicar, listar ativas, baixar).
import { request } from './client.js';

export const listarTravas = (token) => request('/locks', { token });
export const aplicarTrava = (token, lpn, dados) =>
  request(`/units/${encodeURIComponent(lpn)}/locks`, { method: 'POST', token, body: dados });
export const baixarTrava = (token, id, dados) => request(`/locks/${id}/release`, { method: 'POST', token, body: dados });

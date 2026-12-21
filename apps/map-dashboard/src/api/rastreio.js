// Trilha de uma etiqueta (auditoria, travas e movimentações).
import { request } from './client.js';

export const trilhaDaEtiqueta = (token, lpn) => request(`/audit/units/${encodeURIComponent(lpn)}`, { token });

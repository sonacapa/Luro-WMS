// Chamada do Dossiê do sistema (somente ADM; a API recusa os demais perfis).
import { request } from './client.js';

export const lerDossie = (token) => request('/dossie', { token });

export const lerApresentacao = (token) => request('/dossie/apresentacao', { token });

// Chamadas da API de usuários (CRUD do ADM) e da troca de senha própria.
import { request } from './client.js';

export const listarUsuarios = (token) => request('/usuarios', { token });
export const criarUsuario = (token, dados) => request('/usuarios', { method: 'POST', token, body: dados });
export const atualizarUsuario = (token, id, mudancas) =>
  request(`/usuarios/${id}`, { method: 'PATCH', token, body: mudancas });
export const redefinirSenhaUsuario = (token, id, senhaInicial) =>
  request(`/usuarios/${id}/redefinir-senha`, { method: 'POST', token, body: { senhaInicial } });
export const excluirUsuario = (token, id) => request(`/usuarios/${id}`, { method: 'DELETE', token });
export const trocarMinhaSenha = (token, dados) =>
  request('/auth/trocar-senha', { method: 'POST', token, body: dados });

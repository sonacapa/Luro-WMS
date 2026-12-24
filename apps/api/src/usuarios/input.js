// Validação das entradas de usuários (CRUD do ADM). Falha cedo, com mensagem clara.
import { DomainError } from '../http/problem.js';

export const PAPEIS = ['COLETOR', 'OPERADOR', 'COORDENADOR', 'ADMIN', 'AUDITOR', 'GESTOR', 'GESTOR_TV', 'DOCUMENTACAO'];
const LOGIN_PATTERN = /^[a-z0-9._-]{3,40}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MIN_PASSWORD_LENGTH = 10;
const MAX_PASSWORD_LENGTH = 256;
const MAX_NAME_LENGTH = 120;

function invalid(detail) {
  return new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail });
}

function text(value, campo, max) {
  if (typeof value !== 'string' || value.trim().length === 0) throw invalid(`${campo} é obrigatório.`);
  if (value.trim().length > max) throw invalid(`${campo} passou de ${max} caracteres.`);
  return value.trim();
}

function senha(value, campo) {
  if (typeof value !== 'string' || value.length < MIN_PASSWORD_LENGTH) {
    throw invalid(`${campo} precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`);
  }
  if (value.length > MAX_PASSWORD_LENGTH) throw invalid(`${campo} é longa demais.`);
  return value;
}

function papel(value) {
  if (!PAPEIS.includes(value)) throw invalid('Papel inválido.');
  return value;
}

export function parseUuid(value) {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new DomainError({ status: 404, code: 'USUARIO_NAO_ENCONTRADO', title: 'Usuário não encontrado' });
  }
  return value;
}

export function parseNovoUsuario(body) {
  const login = typeof body?.login === 'string' ? body.login.trim().toLowerCase() : '';
  if (!LOGIN_PATTERN.test(login)) {
    throw invalid('Login: use de 3 a 40 letras minúsculas, números, ponto, traço ou underline.');
  }
  return {
    login,
    fullName: text(body.fullName, 'Nome', MAX_NAME_LENGTH),
    role: papel(body.role),
    senhaInicial: senha(body.senhaInicial, 'Senha inicial'),
  };
}

export function parseAtualizacao(body) {
  const mudancas = {};
  if (body?.fullName !== undefined) mudancas.fullName = text(body.fullName, 'Nome', MAX_NAME_LENGTH);
  if (body?.role !== undefined) mudancas.role = papel(body.role);
  if (body?.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') throw invalid('Ativo precisa ser verdadeiro ou falso.');
    mudancas.isActive = body.isActive;
  }
  if (Object.keys(mudancas).length === 0) throw invalid('Nenhuma alteração informada.');
  return mudancas;
}

export function parseSenhaPropria(body) {
  if (typeof body?.senhaAtual !== 'string' || body.senhaAtual.length === 0) {
    throw invalid('Informe a senha atual.');
  }
  const novaSenha = senha(body.novaSenha, 'Nova senha');
  if (novaSenha === body.senhaAtual) throw invalid('A nova senha precisa ser diferente da atual.');
  return { senhaAtual: body.senhaAtual, novaSenha };
}

export function parseSenhaInicial(body) {
  return senha(body?.senhaInicial, 'Senha inicial');
}

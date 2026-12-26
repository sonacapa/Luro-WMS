// Cliente da API. Erros vêm em RFC 7807: a mensagem para o operador é o `title`.

const API_BASE = '/api/v1';
// Nestes erros o `detail` diz o que fazer: qual campo está errado, qual corredor tem carga.
const COM_DETALHE = new Set(['DADOS_INVALIDOS', 'RACK_COM_UNIDADE']);

export class ApiError extends Error {
  constructor({ status, code, message }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export async function request(path, { method = 'GET', body, token, headers: extras } = {}) {
  const headers = { ...extras };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError({
      status: 0,
      code: 'SEM_CONEXAO',
      message: 'Não foi possível falar com o servidor. Verifique a rede e tente de novo.',
    });
  }

  if (response.status === 204) return null;

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError({
      status: response.status,
      code: payload?.code ?? 'ERRO_DESCONHECIDO',
      // Em dado inválido o motivo vem no `detail`; o título é só "Dados inválidos".
      message: (COM_DETALHE.has(payload?.code) && payload.detail) || payload?.title || 'Erro inesperado. Tente de novo.',
    });
  }
  return payload;
}

export function login({ login: loginName, password }) {
  return request('/auth/login', { method: 'POST', body: { login: loginName, password } });
}

export function trocarSenhaVencida({ login: loginName, senhaAtual, novaSenha }) {
  return request('/auth/senha-vencida', { method: 'POST', body: { login: loginName, senhaAtual, novaSenha } });
}

export function logout(token) {
  return request('/auth/logout', { method: 'POST', token, body: {} });
}

export function fetchMe(token) {
  return request('/users/me', { token });
}

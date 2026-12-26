// Rotas de autenticação e do próprio usuário (spec, seção 8.1).
import { Router } from 'express';
import { DomainError } from '../http/problem.js';
import { requireAuth } from '../auth/middleware.js';
import { deviceIsRegistered, login, publicUser, revokeSession, trocarSenhaVencida } from '../auth/service.js';
import { parseSenhaPropria } from '../usuarios/input.js';
import { trocarSenhaPropria } from '../usuarios/service.js';

const LOGIN_PATTERN = /^[a-z0-9._-]{3,40}$/;
const MAX_PASSWORD_LENGTH = 256;

function invalidInput(detail) {
  return new DomainError({
    status: 400,
    code: 'DADOS_INVALIDOS',
    title: 'Dados inválidos',
    detail,
  });
}

function parseLoginBody(body) {
  const loginName = typeof body?.login === 'string' ? body.login.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  const deviceId = body?.deviceId === undefined ? null : body.deviceId;

  if (!LOGIN_PATTERN.test(loginName)) {
    throw invalidInput('Usuário inválido.');
  }
  if (password.length === 0 || password.length > MAX_PASSWORD_LENGTH) {
    throw invalidInput('Senha obrigatória.');
  }
  if (deviceId !== null && typeof deviceId !== 'string') {
    throw invalidInput('Dispositivo inválido.');
  }
  return { login: loginName, password, deviceId };
}

async function assertDeviceRegistered(deviceId) {
  if (deviceId === null) return;
  if (!(await deviceIsRegistered(deviceId))) {
    throw new DomainError({
      status: 400,
      code: 'DEVICE_NOT_REGISTERED',
      title: 'Dispositivo não cadastrado',
    });
  }
}

export function authRouter() {
  const router = Router();

  router.post('/auth/login', async (req, res) => {
    const input = parseLoginBody(req.body);
    await assertDeviceRegistered(input.deviceId);
    res.json(await login(input));
  });

  // Sem sessão: a senha venceu e a pessoa ainda não conseguiu entrar.
  router.post('/auth/senha-vencida', async (req, res) => {
    const dados = parseSenhaPropria(req.body);
    const input = parseLoginBody({ login: req.body?.login, password: dados.senhaAtual });
    res.json(await trocarSenhaVencida(input, (user) => trocarSenhaPropria(user.id, dados, { id: user.id, login: user.login, name: user.full_name })));
  });

  router.post('/auth/logout', requireAuth, async (req, res) => {
    await revokeSession(req.auth.session_id, { login: req.auth.login, name: req.auth.full_name });
    res.status(204).end();
  });

  // Troca a própria senha. Usada no primeiro acesso (senha temporária) e quando o usuário quiser.
  router.post('/auth/trocar-senha', requireAuth, async (req, res) => {
    const dados = parseSenhaPropria(req.body);
    await trocarSenhaPropria(req.auth.user_id, dados, { id: req.auth.user_id, login: req.auth.login, name: req.auth.full_name });
    res.status(204).end();
  });

  router.get('/users/me', requireAuth, (req, res) => {
    res.json(publicUser({
      login: req.auth.login,
      full_name: req.auth.full_name,
      role: req.auth.role,
    }));
  });

  return router;
}

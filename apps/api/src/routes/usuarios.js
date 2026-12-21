// Rotas de usuários (CRUD). Só o ADM acessa. Spec: seção 12 (perfis e permissões).
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import {
  parseAtualizacao, parseNovoUsuario, parseSenhaInicial, parseUuid,
} from '../usuarios/input.js';
import {
  atualizarUsuario, buscarUsuario, criarUsuario, desativarUsuario, listarUsuarios, redefinirSenhaDoUsuario,
} from '../usuarios/service.js';

const SOMENTE_ADMIN = ['ADMIN'];

function atorDe(req) {
  return { id: req.auth.user_id, login: req.auth.login, name: req.auth.full_name };
}

export function usuariosRouter() {
  const router = Router();
  const proteger = [requireAuth, requireRole(...SOMENTE_ADMIN)];

  router.get('/usuarios', ...proteger, async (req, res) => {
    res.json(await listarUsuarios());
  });

  router.get('/usuarios/:id', ...proteger, async (req, res) => {
    res.json(await buscarUsuario(parseUuid(req.params.id)));
  });

  router.post('/usuarios', ...proteger, async (req, res) => {
    const dados = parseNovoUsuario(req.body);
    res.status(201).json(await criarUsuario(dados, atorDe(req)));
  });

  router.patch('/usuarios/:id', ...proteger, async (req, res) => {
    const mudancas = parseAtualizacao(req.body);
    res.json(await atualizarUsuario(parseUuid(req.params.id), mudancas, atorDe(req)));
  });

  router.post('/usuarios/:id/redefinir-senha', ...proteger, async (req, res) => {
    const senhaInicial = parseSenhaInicial(req.body);
    res.json(await redefinirSenhaDoUsuario(parseUuid(req.params.id), senhaInicial, atorDe(req)));
  });

  // "Excluir" desativa o usuário e encerra as sessões; o histórico de auditoria é preservado.
  router.delete('/usuarios/:id', ...proteger, async (req, res) => {
    await desativarUsuario(parseUuid(req.params.id), atorDe(req));
    res.status(204).end();
  });

  return router;
}

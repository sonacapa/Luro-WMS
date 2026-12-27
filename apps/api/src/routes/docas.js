// Docas do terminal. Todos os perfis veem; só o ADM cadastra, muda e exclui.
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import { criarDocas, editarDoca, excluirDoca, situacaoDasDocas } from '../agendamentos/docas.js';

const ator = (req) => ({ id: req.auth.user_id, login: req.auth.login, name: req.auth.full_name });

export function docasRouter() {
  const r = Router();
  const adm = [requireAuth, requireRole('ADMIN')];
  r.get('/docks', requireAuth, async (req, res) => res.json({ docas: await situacaoDasDocas() }));
  r.post('/docks', ...adm, async (req, res) => res.status(201).json(await criarDocas(req.body, ator(req))));
  r.patch('/docks/:id', ...adm, async (req, res) => res.json(await editarDoca(String(req.params.id), req.body, ator(req))));
  r.delete('/docks/:id', ...adm, async (req, res) => res.json(await excluirDoca(String(req.params.id), ator(req))));
  return r;
}

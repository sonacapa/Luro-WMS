// Dados do terminal: só o ADM vê e altera a tela. Os documentos leem direto do serviço.
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import { dadosDoTerminal, salvarDadosDoTerminal } from '../terminal/service.js';

export function terminalRouter() {
  const r = Router();
  const proteger = [requireAuth, requireRole('ADMIN')];
  r.get('/terminal', ...proteger, async (req, res) => res.json({ terminal: await dadosDoTerminal() }));
  r.put('/terminal', ...proteger, async (req, res) => {
    res.json({ terminal: await salvarDadosDoTerminal(req.body, { id: req.auth.user_id, login: req.auth.login, name: req.auth.full_name }) });
  });
  return r;
}

// Dados do terminal: só o ADM vê e altera a tela. Os documentos leem direto do serviço.
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import { situacaoDasDocas } from '../agendamentos/docas.js';
import { dadosDoTerminal, salvarDadosDoTerminal } from '../terminal/service.js';

// Docas: as informadas; antes de informar, as que o sistema já viu em uso, como sugestão.
async function resposta() {
  const [terminal, { informadas, docas }] = await Promise.all([dadosDoTerminal(), situacaoDasDocas()]);
  return { terminal, docas: informadas ?? docas.map((d) => d.doca) };
}

export function terminalRouter() {
  const r = Router();
  const proteger = [requireAuth, requireRole('ADMIN')];
  r.get('/terminal', ...proteger, async (req, res) => res.json(await resposta()));
  r.put('/terminal', ...proteger, async (req, res) => {
    await salvarDadosDoTerminal(req.body, { id: req.auth.user_id, login: req.auth.login, name: req.auth.full_name });
    res.json(await resposta());
  });
  return r;
}

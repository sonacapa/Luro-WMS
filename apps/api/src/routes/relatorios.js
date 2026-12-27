// Relatórios montados pela pessoa. Os mesmos perfis que consultam o registro de ações. POST só porque o pedido é grande: nada é gravado.
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import { assuntos, gerarRelatorio } from '../relatorios/service.js';

export function relatoriosRouter() {
  const r = Router();
  const proteger = [requireAuth, requireRole('COORDENADOR', 'ADMIN', 'AUDITOR', 'GESTOR')];
  r.get('/relatorios/assuntos', ...proteger, (req, res) => res.json({ assuntos: assuntos() }));
  r.post('/relatorios', ...proteger, async (req, res) => res.json(await gerarRelatorio(req.body)));
  return r;
}

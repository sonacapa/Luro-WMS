// Rastreio de etiqueta: trilha completa para fiscalização e apuração de divergências (somente leitura).
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import { trilhaDaEtiqueta } from '../rastreio/service.js';

const LEITURA = ['OPERADOR', 'COORDENADOR', 'ADMIN', 'AUDITOR', 'GESTOR'];

export function rastreioRouter() {
  const router = Router();
  router.get('/audit/units/:lpn', requireAuth, requireRole(...LEITURA), async (req, res) => {
    res.json(await trilhaDaEtiqueta(String(req.params.lpn).trim().toUpperCase()));
  });
  return router;
}

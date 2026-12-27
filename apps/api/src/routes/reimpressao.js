// Reimprimir etiquetas: quem opera ou coordena o armazém.
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import { buscarLotes, etiquetasDoLote, reimprimir } from '../estoque/reimpressao.js';

export function reimpressaoRouter() {
  const r = Router();
  const proteger = [requireAuth, requireRole('OPERADOR', 'COORDENADOR', 'ADMIN')];
  r.get('/labels/lots', ...proteger, async (req, res) => res.json(await buscarLotes(req.query.busca)));
  r.get('/labels', ...proteger, async (req, res) => res.json({ etiquetas: await etiquetasDoLote(String(req.query.lote ?? '')) }));
  r.post('/labels/reprint', ...proteger, async (req, res) => {
    res.json(await reimprimir(req.body ?? {}, { id: req.auth.user_id, login: req.auth.login, name: req.auth.full_name }));
  });
  return r;
}

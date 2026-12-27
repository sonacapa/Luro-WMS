// Situação aduaneira dos lotes: ver (operação e gestão) e informar (documentação e administrador).
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import { listarSituacoes, parseSituacao, salvarSituacao } from '../aduana/service.js';

const LEITURA = ['DOCUMENTACAO', 'COORDENADOR', 'ADMIN', 'OPERADOR', 'GESTOR', 'AUDITOR'];
const REGISTRA = ['DOCUMENTACAO', 'ADMIN'];

export function aduanaRouter() {
  const r = Router();
  r.get('/situacao-aduaneira', requireAuth, requireRole(...LEITURA), async (req, res) => res.json(await listarSituacoes()));
  r.put('/situacao-aduaneira/:lote', requireAuth, requireRole(...REGISTRA), async (req, res) =>
    res.json(await salvarSituacao(req.params.lote.trim().toUpperCase(), parseSituacao(req.body), { id: req.auth.user_id, login: req.auth.login, name: req.auth.full_name })));
  return r;
}

// Rotas de travas (spec, seção 8.1). Quem trabalha no galpão não bloqueia: aplicar é da documentação, da coordenação e do administrador; baixar, da coordenação e do administrador (R-05).
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import { DomainError } from '../http/problem.js';
import { aplicarTrava, baixarTrava, baixarTravaDoLote, listarTravasAtivas, parseBaixa, parseNovaTrava, travarLote } from '../travas/service.js';

const PAPEIS_TRAVA = ['DOCUMENTACAO', 'COORDENADOR', 'ADMIN'];
const PAPEIS_BAIXA = ['COORDENADOR', 'ADMIN'];
const PAPEIS_LEITURA = ['OPERADOR', 'COORDENADOR', 'ADMIN', 'AUDITOR', 'GESTOR', 'DOCUMENTACAO'];
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function atorDe(req) {
  return { id: req.auth.user_id, login: req.auth.login, name: req.auth.full_name };
}

export function travasRouter() {
  const router = Router();

  router.get('/locks', requireAuth, requireRole(...PAPEIS_LEITURA), async (req, res) => {
    res.json(await listarTravasAtivas());
  });

  router.post('/units/:lpn/locks', requireAuth, requireRole(...PAPEIS_TRAVA), async (req, res) => {
    const dados = parseNovaTrava(req.body);
    res.status(201).json(await aplicarTrava(req.params.lpn.trim().toUpperCase(), dados, atorDe(req)));
  });

  router.post('/locks/:id/release', requireAuth, requireRole(...PAPEIS_BAIXA), async (req, res) => {
    if (!UUID_PATTERN.test(req.params.id)) throw new DomainError({ status: 404, code: 'TRAVA_NAO_ENCONTRADA', title: 'Trava não encontrada' });
    res.json(await baixarTrava(req.params.id, parseBaixa(req.body), atorDe(req), req.auth.role));
  });

  router.post('/lotes/:lote/locks', requireAuth, requireRole(...PAPEIS_TRAVA), async (req, res) => {
    res.status(201).json(await travarLote(req.params.lote.trim().toUpperCase(), parseNovaTrava(req.body), atorDe(req)));
  });

  router.post('/lotes/:lote/locks/:tipo/release', requireAuth, requireRole(...PAPEIS_BAIXA), async (req, res) => {
    res.json(await baixarTravaDoLote(req.params.lote.trim().toUpperCase(), req.params.tipo, parseBaixa(req.body), atorDe(req), req.auth.role));
  });

  return router;
}

// Rota do Dossiê do sistema. Só o ADM lê o conteúdo (checado no servidor, não só na tela).
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import { APRESENTACAO } from '../dossie/apresentacao.js';
import { DOSSIE } from '../dossie/conteudo.js';

const SOMENTE_ADMIN = ['ADMIN'];

export function dossieRouter() {
  const router = Router();

  router.get('/dossie', requireAuth, requireRole(...SOMENTE_ADMIN), (req, res) => {
    res.json(DOSSIE);
  });

  router.get('/dossie/apresentacao', requireAuth, requireRole(...SOMENTE_ADMIN), (req, res) => {
    res.json(APRESENTACAO);
  });

  return router;
}

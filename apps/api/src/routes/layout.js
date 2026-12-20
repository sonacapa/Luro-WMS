// Rotas do layout (spec, seção 8.1). Leitura para quem opera; edição só para coordenador e admin.
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import { parseRackInput, parseStreetInput } from '../layout/input.js';
import { createRack, createStreet, layoutAtual, listLayout, publishLayout } from '../layout/service.js';
import { importEditorLayout } from '../layout/importar.js';
import { salvarLayoutEditor } from '../layout/salvar.js';
import { criarArmazemExemplo } from '../layout/criarExemplo.js';

// Quem vê o layout: todos da operação (não a conta da TV). Quem edita: só o ADM.
const LAYOUT_READERS = ['ADMIN', 'COORDENADOR', 'GESTOR', 'OPERADOR', 'AUDITOR', 'COLETOR'];
const LAYOUT_EDITORS = ['ADMIN'];

function actorOf(req) {
  return { login: req.auth.login, name: req.auth.full_name };
}

export function layoutRouter() {
  const router = Router();

  router.get('/layout/atual', requireAuth, requireRole(...LAYOUT_READERS), async (req, res) => {
    res.json(await layoutAtual());
  });

  router.get('/layout/zones', requireAuth, requireRole(...LAYOUT_READERS), async (req, res) => {
    res.json(await listLayout());
  });

  router.post('/layout/streets', requireAuth, requireRole(...LAYOUT_EDITORS), async (req, res) => {
    const street = await createStreet(parseStreetInput(req.body), actorOf(req));
    res.status(201).json(street);
  });

  router.post('/layout/racks', requireAuth, requireRole(...LAYOUT_EDITORS), async (req, res) => {
    const created = await createRack(parseRackInput(req.body), actorOf(req));
    res.status(201).json(created);
  });

  router.post('/layout/import', requireAuth, requireRole(...LAYOUT_EDITORS), async (req, res) => {
    const totais = await importEditorLayout(req.body, actorOf(req));
    res.status(201).json(totais);
  });

  // Salva o layout desenhado no editor (ADM). Prateleira com carga não muda nem some.
  router.post('/layout/salvar', requireAuth, requireRole(...LAYOUT_EDITORS), async (req, res) => {
    res.status(201).json(await salvarLayoutEditor(req.body, actorOf(req)));
  });

  router.post('/layout/exemplo', requireAuth, requireRole(...LAYOUT_EDITORS), async (req, res) => {
    res.status(201).json(await criarArmazemExemplo(actorOf(req)));
  });

  router.post('/layout/publish', requireAuth, requireRole(...LAYOUT_EDITORS), async (req, res) => {
    res.json(await publishLayout(actorOf(req)));
  });

  return router;
}

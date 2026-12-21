// Rotas do coletor (spec, seção 8.1). Mutações exigem Idempotency-Key (UUID v4) gerada no dispositivo.
import { Router } from 'express';
import { DomainError } from '../http/problem.js';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import {
  buscar, carregamento, enderecamento, inicio, sugerirPosicao, transferencia,
} from '../coletor/service.js';

const PAPEIS_COLETOR = ['COLETOR', 'OPERADOR', 'COORDENADOR', 'ADMIN'];
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_DEVICE_LENGTH = 80;

function chaveDeIdempotencia(req) {
  const chave = req.get('Idempotency-Key');
  if (!chave || !UUID_PATTERN.test(chave)) {
    throw new DomainError({
      status: 400, code: 'IDEMPOTENCY_KEY_INVALIDA', title: 'Chave de idempotência ausente ou inválida',
      detail: 'Envie o cabeçalho Idempotency-Key com um UUID.',
    });
  }
  return chave.toLowerCase();
}

function dispositivoDe(req) {
  const id = req.get('X-Device-Id');
  return id ? id.slice(0, MAX_DEVICE_LENGTH) : null;
}

function atorDe(req) {
  return { id: req.auth.user_id, login: req.auth.login, name: req.auth.full_name };
}

function texto(valor) {
  return typeof valor === 'string' ? valor : '';
}

export function coletorRouter() {
  const router = Router();
  const proteger = [requireAuth, requireRole(...PAPEIS_COLETOR)];

  router.get('/collector/inicio', ...proteger, async (req, res) => {
    res.json(await inicio());
  });

  router.get('/collector/sugestao', ...proteger, async (req, res) => {
    res.json({ endereco: await sugerirPosicao() });
  });

  router.get('/collector/busca', ...proteger, async (req, res) => {
    res.json(await buscar(texto(req.query.q)));
  });

  router.post('/collector/carregamento', ...proteger, async (req, res) => {
    const chave = chaveDeIdempotencia(req);
    const { doca, lpn, endereco } = req.body ?? {};
    res.json(await carregamento({ doca: texto(doca), lpn: texto(lpn), endereco: texto(endereco) }, atorDe(req), chave, dispositivoDe(req)));
  });

  router.post('/collector/enderecamento', ...proteger, async (req, res) => {
    const chave = chaveDeIdempotencia(req);
    const { lpn, destino } = req.body ?? {};
    res.json(await enderecamento({ lpn: texto(lpn), destino: texto(destino) }, atorDe(req), chave, dispositivoDe(req)));
  });

  router.post('/collector/transferencia', ...proteger, async (req, res) => {
    const chave = chaveDeIdempotencia(req);
    const { lpn, origem, destino } = req.body ?? {};
    res.json(await transferencia({ lpn: texto(lpn), origem: texto(origem), destino: texto(destino) }, atorDe(req), chave, dispositivoDe(req)));
  });

  return router;
}

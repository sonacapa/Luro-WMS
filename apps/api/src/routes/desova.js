// Rotas da desova. Painel: coordenador/admin criam, liberam lacre e fecham. Coletor: conferente confere lacre,
// gera etiquetas e registra divergências (mutações com Idempotency-Key).
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import { DomainError } from '../http/problem.js';
import {
  cancelarEtiqueta, conferirLacre, criarDesova, detalheDesova, fecharDesova, gerarEtiqueta, liberarLacre,
  listarDesovas, parseNovaDesova, registrarDivergencia, reverterDesova,
} from '../desova/service.js';

const COORD = ['COORDENADOR', 'ADMIN'];
const LEITURA = ['COORDENADOR', 'ADMIN', 'OPERADOR', 'GESTOR', 'AUDITOR', 'COLETOR'];
const COLETOR = ['COLETOR', 'OPERADOR', 'COORDENADOR', 'ADMIN'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ator = (req) => ({ id: req.auth.user_id, login: req.auth.login, name: req.auth.full_name });
const dispositivo = (req) => req.get('X-Device-Id')?.slice(0, 80) ?? null;
function idDe(req) {
  if (!UUID.test(req.params.id)) throw new DomainError({ status: 404, code: 'DESOVA_NAO_ENCONTRADA', title: 'Desova não encontrada' });
  return req.params.id;
}
function chave(req) {
  const c = req.get('Idempotency-Key');
  if (!c || !UUID.test(c)) throw new DomainError({ status: 400, code: 'IDEMPOTENCY_KEY_INVALIDA', title: 'Chave de idempotência ausente ou inválida' });
  return c.toLowerCase();
}

export function desovaRouter() {
  const r = Router();
  r.get('/devanning', requireAuth, requireRole(...LEITURA), async (req, res) => res.json(await listarDesovas({ abertas: req.query.abertas === '1', filtro: req.query.filtro ?? null })));
  r.post('/devanning/:id/revert', requireAuth, requireRole('ADMIN'), async (req, res) => res.json(await reverterDesova(idDe(req), ator(req))));
  r.post('/devanning', requireAuth, requireRole(...COORD), async (req, res) => res.status(201).json(await criarDesova(parseNovaDesova(req.body), ator(req))));
  r.get('/devanning/:id', requireAuth, requireRole(...LEITURA), async (req, res) => res.json(await detalheDesova(idDe(req))));
  r.post('/devanning/:id/release-seal', requireAuth, requireRole(...COORD), async (req, res) => res.json(await liberarLacre(idDe(req), req.body ?? {}, ator(req))));
  r.post('/devanning/:id/close', requireAuth, requireRole(...COORD), async (req, res) => res.json(await fecharDesova(idDe(req), req.body ?? {}, ator(req))));

  r.get('/collector/desovas', requireAuth, requireRole(...COLETOR), async (req, res) => res.json(await listarDesovas({ abertas: true })));
  r.post('/collector/desovas/:id/lacre', requireAuth, requireRole(...COLETOR), async (req, res) => {
    res.json(await conferirLacre(idDe(req), { lacre: req.body?.lacre, rompido: req.body?.rompido === true }, ator(req), chave(req), dispositivo(req)));
  });
  r.post('/collector/desovas/:id/etiquetas', requireAuth, requireRole(...COLETOR), async (req, res) => {
    res.json(await gerarEtiqueta(idDe(req), { loteId: req.body?.loteId, volumes: req.body?.volumes }, ator(req), chave(req), dispositivo(req)));
  });
  r.post('/collector/desovas/:id/etiquetas/:lpn/cancelar', requireAuth, requireRole(...COLETOR), async (req, res) => {
    res.json(await cancelarEtiqueta(idDe(req), String(req.params.lpn).toUpperCase(), ator(req)));
  });
  r.post('/collector/desovas/:id/divergencias', requireAuth, requireRole(...COLETOR), async (req, res) => {
    res.json(await registrarDivergencia(idDe(req), req.body ?? {}, ator(req), chave(req), dispositivo(req)));
  });
  return r;
}

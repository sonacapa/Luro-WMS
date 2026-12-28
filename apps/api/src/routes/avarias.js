// Avaria no armazém. Registrar: quem usa o coletor. Consultar: também quem audita.
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import { DomainError } from '../http/problem.js';
import { avariasDaEtiqueta, consultarParaAvaria, fotoDaAvaria, registrarAvariaNoArmazem } from '../estoque/avaria.js';
import { registrarImpressao, termoDeAvaria } from '../estoque/saidaAvariada.js';

const COLETOR = ['COLETOR', 'OPERADOR', 'COORDENADOR', 'ADMIN'];
const LEITURA = [...COLETOR, 'GESTOR', 'AUDITOR'];
const DE_TRAVAS = [...LEITURA, 'DOCUMENTACAO']; // A documentação vê a avaria na tela de travas.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function avariasRouter() {
  const r = Router();
  r.get('/collector/avaria/:lpn', requireAuth, requireRole(...COLETOR), async (req, res) => res.json(await consultarParaAvaria(req.params.lpn)));
  r.post('/collector/avaria', requireAuth, requireRole(...COLETOR), async (req, res) => {
    const chave = req.get('Idempotency-Key');
    if (!chave || !UUID.test(chave)) throw new DomainError({ status: 400, code: 'IDEMPOTENCY_KEY_INVALIDA', title: 'Chave de idempotência ausente ou inválida' });
    const ator = { id: req.auth.user_id, login: req.auth.login, name: req.auth.full_name };
    const dados = req.body ?? {};
    res.json(await registrarAvariaNoArmazem(dados.etiqueta, dados, ator, chave.toLowerCase(), req.get('X-Device-Id')?.slice(0, 80) ?? null));
  });
  // Termo de avaria: quem separa ou carrega vê e imprime.
  const codigo = (req) => String(req.params.codigo ?? '').trim().toUpperCase();
  const lote = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 40) : null);
  r.get('/appointments/:codigo/termo-avaria', requireAuth, requireRole(...LEITURA), async (req, res) => res.json(await termoDeAvaria(codigo(req), lote(req.query.lote))));
  r.post('/appointments/:codigo/termo-avaria/impressao', requireAuth, requireRole(...LEITURA), async (req, res) => {
    res.status(201).json(await registrarImpressao(codigo(req), lote(req.body?.lote), { id: req.auth.user_id, login: req.auth.login, name: req.auth.full_name }));
  });
  r.get('/units/:lpn/avarias', requireAuth, requireRole(...DE_TRAVAS), async (req, res) => res.json(await avariasDaEtiqueta(req.params.lpn.trim().toUpperCase())));
  r.get('/avarias/:id/foto', requireAuth, requireRole(...DE_TRAVAS), async (req, res) => {
    if (!UUID.test(req.params.id)) throw new DomainError({ status: 404, code: 'FOTO_NAO_ENCONTRADA', title: 'Foto não encontrada' });
    const imagem = await fotoDaAvaria(req.params.id, req.query.tamanho === 'miniatura');
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' }).type('image/jpeg').send(imagem);
  });
  return r;
}

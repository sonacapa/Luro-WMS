// Avaria no armazém. Registrar: quem usa o coletor. Consultar: também quem audita.
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import { DomainError } from '../http/problem.js';
import { avariasDaEtiqueta, consultarParaAvaria, fotoDaAvaria, registrarAvariaNoArmazem } from '../estoque/avaria.js';
import { entregarTermo, termoDeAvaria } from '../estoque/saidaAvariada.js';

const COLETOR = ['COLETOR', 'OPERADOR', 'COORDENADOR', 'ADMIN'];
const LEITURA = [...COLETOR, 'GESTOR', 'AUDITOR'];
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
  // Termo de avaria do carregamento: quem carrega imprime e registra a entrega ao motorista.
  const codigo = (req) => String(req.params.codigo ?? '').trim().toUpperCase();
  r.get('/appointments/:codigo/termo-avaria', requireAuth, requireRole(...LEITURA), async (req, res) => res.json(await termoDeAvaria(codigo(req))));
  r.post('/appointments/:codigo/termo-avaria', requireAuth, requireRole(...COLETOR), async (req, res) => {
    res.status(201).json(await entregarTermo(codigo(req), req.body, { id: req.auth.user_id, login: req.auth.login, name: req.auth.full_name }));
  });
  r.get('/units/:lpn/avarias', requireAuth, requireRole(...LEITURA), async (req, res) => res.json(await avariasDaEtiqueta(req.params.lpn.trim().toUpperCase())));
  r.get('/avarias/:id/foto', requireAuth, requireRole(...LEITURA), async (req, res) => {
    if (!UUID.test(req.params.id)) throw new DomainError({ status: 404, code: 'FOTO_NAO_ENCONTRADA', title: 'Foto não encontrada' });
    const imagem = await fotoDaAvaria(req.params.id, req.query.tamanho === 'miniatura');
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' }).type('image/jpeg').send(imagem);
  });
  return r;
}

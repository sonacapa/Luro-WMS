// Rotas da desova. Painel: coordenador/admin criam, liberam lacre e fecham. Coletor: conferente confere lacre,
// gera etiquetas e registra divergências (mutações com Idempotency-Key).
import express, { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import { DomainError } from '../http/problem.js';
import {
  cancelarDivergencia, conferirLacre, detalheDesova, esconderLacres, fecharDesova, liberarLacre,
  listarDesovas, registrarDivergencia, reverterDesova, romperLacre,
} from '../desova/service.js';
import { medirAvaria } from '../desova/avaria.js';
import { confirmarDocumento, retirarLiberacao } from '../desova/documento.js';
import { conferirEtiqueta } from '../desova/ficha.js';
import { listarPendencias, regularizarPendencia } from '../desova/pendencias.js';
import { cancelarEtiqueta, gerarEtiqueta, gerarEtiquetasDosLotes } from '../desova/etiquetas.js';
import { criarDesova, desconsolidarBl, parseNovaDesova } from '../desova/manifesto.js';
import { consultarTroca, trocarEtiqueta } from '../desova/troca.js';
import { deBase64 } from '../desova/comum.js';
import { guardarFoto, lerFoto, registrarPonto } from '../desova/vistoria.js';

const LIMITE_FOTO = '2mb';
const COORD = ['COORDENADOR', 'ADMIN'];
const DOCUMENTACAO = ['DOCUMENTACAO', 'ADMIN'];
const REGISTRA = [...COORD, 'DOCUMENTACAO'];
const LEITURA = ['DOCUMENTACAO', 'COORDENADOR', 'ADMIN', 'OPERADOR', 'GESTOR', 'AUDITOR', 'COLETOR'];
// Quem confere o lacre no contêiner.
const CONFERENTE = ['COLETOR', 'OPERADOR'];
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
  r.get('/devanning', requireAuth, requireRole(...LEITURA), async (req, res) => res.json(await listarDesovas({ abertas: req.query.abertas === '1', filtro: req.query.filtro ?? null, conteiner: typeof req.query.conteiner === 'string' ? req.query.conteiner.toUpperCase().slice(0, 20) : null })));
  r.get('/devanning/pendencias', requireAuth, requireRole(...LEITURA), async (req, res) => res.json(await listarPendencias()));
  r.post('/devanning/pendencias/:id/regularizar', requireAuth, requireRole(...COORD), async (req, res) => res.json(await regularizarPendencia(idDe(req), req.body ?? {}, ator(req))));
  r.post('/devanning/:id/revert', requireAuth, requireRole('ADMIN'), async (req, res) => res.json(await reverterDesova(idDe(req), ator(req))));
  r.post('/devanning', requireAuth, requireRole(...REGISTRA), async (req, res) => res.status(201).json(await criarDesova(parseNovaDesova(req.body), ator(req))));
  r.get('/devanning/:id', requireAuth, requireRole(...LEITURA), async (req, res) => {
    const d = await detalheDesova(idDe(req));
    // Operação nunca vê o número manifestado antes de conferir, nem quando diverge. Coordenação e documentação veem no painel.
    const confereAsCegas = CONFERENTE.includes(req.auth.role) && d.condicaoLacre !== 'INTEGRO';
    res.json(confereAsCegas ? esconderLacres(d) : d);
  });
  r.post('/devanning/:id/lotes/:loteId/desconsolidar', requireAuth, requireRole(...COORD), async (req, res) => {
    if (!UUID.test(req.params.loteId)) throw new DomainError({ status: 404, code: 'LOTE_INVALIDO', title: 'BL não encontrado nesta desova' });
    res.json(await desconsolidarBl(idDe(req), req.params.loteId, req.body, ator(req)));
  });
  r.post('/devanning/:id/documento', requireAuth, requireRole(...DOCUMENTACAO), async (req, res) => res.json(await confirmarDocumento(idDe(req), req.body ?? {}, ator(req))));
  r.post('/devanning/:id/documento/retirar', requireAuth, requireRole(...DOCUMENTACAO), async (req, res) => res.json(await retirarLiberacao(idDe(req), req.body ?? {}, ator(req))));
  r.post('/devanning/:id/release-seal', requireAuth, requireRole(...COORD), async (req, res) => res.json(await liberarLacre(idDe(req), req.body ?? {}, ator(req))));
  r.post('/devanning/:id/close', requireAuth, requireRole(...COORD), async (req, res) => res.json(await fecharDesova(idDe(req), req.body ?? {}, ator(req))));

  r.get('/collector/troca-etiqueta/:lpn', requireAuth, requireRole(...COLETOR), async (req, res) => res.json(await consultarTroca(req.params.lpn)));
  r.post('/collector/troca-etiqueta', requireAuth, requireRole(...COLETOR), async (req, res) => {
    res.json(await trocarEtiqueta(req.body ?? {}, ator(req), chave(req), dispositivo(req)));
  });
  r.get('/collector/desovas', requireAuth, requireRole(...COLETOR), async (req, res) => res.json(await listarDesovas({ abertas: true })));
  r.post('/collector/desovas/:id/lacre', requireAuth, requireRole(...COLETOR), async (req, res) => {
    res.json(await conferirLacre(idDe(req), { lacre: req.body?.lacre, lacreAduaneiro: req.body?.lacreAduaneiro, rompido: req.body?.rompido === true }, ator(req), chave(req), dispositivo(req)));
  });
  r.post('/collector/desovas/:id/romper-lacre', requireAuth, requireRole(...COLETOR), async (req, res) => {
    res.json(await romperLacre(idDe(req), ator(req), chave(req), dispositivo(req)));
  });
  r.post('/collector/desovas/:id/etiquetas/lote', requireAuth, requireRole(...COLETOR), async (req, res) => {
    res.json(await gerarEtiquetasDosLotes(idDe(req), { lotes: req.body?.lotes }, ator(req), chave(req), dispositivo(req)));
  });
  r.post('/collector/desovas/:id/conferencia', requireAuth, requireRole(...COLETOR), async (req, res) => {
    res.json(await conferirEtiqueta(idDe(req), req.body ?? {}, ator(req), chave(req), dispositivo(req)));
  });
  r.post('/collector/desovas/:id/etiquetas', requireAuth, requireRole(...COLETOR), async (req, res) => {
    res.json(await gerarEtiqueta(idDe(req), { loteId: req.body?.loteId, volumes: req.body?.volumes }, ator(req), chave(req), dispositivo(req)));
  });
  r.post('/collector/desovas/:id/etiquetas/:lpn/cancelar', requireAuth, requireRole(...COLETOR), async (req, res) => {
    res.json(await cancelarEtiqueta(idDe(req), String(req.params.lpn).toUpperCase(), ator(req), COORD.includes(req.auth.role)));
  });
  r.post('/collector/desovas/:id/divergencias', requireAuth, requireRole(...COLETOR), async (req, res) => {
    res.json(await registrarDivergencia(idDe(req), req.body ?? {}, ator(req), chave(req), dispositivo(req)));
  });
  r.post('/collector/desovas/:id/divergencias/:divergenciaId/cancelar', requireAuth, requireRole(...COLETOR), async (req, res) => {
    if (!/^[0-9]{1,18}$/.test(req.params.divergenciaId)) throw new DomainError({ status: 404, code: 'DIVERGENCIA_NAO_ENCONTRADA', title: 'Registro não encontrado' });
    res.json(await cancelarDivergencia(idDe(req), req.params.divergenciaId, ator(req), COORD.includes(req.auth.role)));
  });
  r.post('/collector/desovas/:id/divergencias/:divergenciaId/medicao', requireAuth, requireRole(...COLETOR), async (req, res) => {
    if (!/^[0-9]{1,18}$/.test(req.params.divergenciaId)) throw new DomainError({ status: 404, code: 'AVARIA_NAO_ENCONTRADA', title: 'Avaria não encontrada' });
    res.json(await medirAvaria(idDe(req), req.params.divergenciaId, req.body, ator(req), dispositivo(req)));
  });
  r.post('/collector/desovas/:id/vistoria', requireAuth, requireRole(...COLETOR), async (req, res) => {
    res.json(await registrarPonto(idDe(req), req.body ?? {}, ator(req), dispositivo(req)));
  });
  r.post('/collector/desovas/:id/fotos', requireAuth, requireRole(...COLETOR), express.raw({ type: 'image/jpeg', limit: LIMITE_FOTO }), async (req, res) => {
    const loteId = UUID.test(req.query.lote ?? '') ? req.query.lote : null;
    const etiqueta = typeof req.query.etiqueta === 'string' && req.query.etiqueta ? req.query.etiqueta.toUpperCase().slice(0, 64) : null;
    // A foto vem como JPEG puro ou, com a miniatura, em JSON.
    const enviado = Buffer.isBuffer(req.body) ? { imagem: req.body } : { imagem: deBase64(req.body?.imagem), miniatura: deBase64(req.body?.miniatura) };
    res.status(201).json(await guardarFoto(idDe(req), { tipo: req.query.tipo, loteId, etiqueta, nota: req.query.nota, ...enviado }, ator(req), dispositivo(req)));
  });
  r.get('/devanning/:id/fotos/:fotoId', requireAuth, requireRole(...LEITURA), async (req, res) => {
    if (!UUID.test(req.params.fotoId)) throw new DomainError({ status: 404, code: 'FOTO_NAO_ENCONTRADA', title: 'Foto não encontrada' });
    const imagem = await lerFoto(idDe(req), req.params.fotoId, req.query.tamanho === 'miniatura');
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' }).type('image/jpeg').send(imagem);
  });
  return r;
}

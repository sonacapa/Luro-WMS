// Rotas do coletor (spec, seção 8.1). Mutações exigem Idempotency-Key (UUID v4) gerada no dispositivo.
import { Router } from 'express';
import { DomainError } from '../http/problem.js';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import { buscar, consultarPosicao, enderecamento, listarQuadras, resumoDoColetor, semPosicao, sugerirPosicoes, transferencia } from '../coletor/service.js';
import { prateleiraDaPosicao, sugerirParaEtiqueta } from '../coletor/sugestao.js';
import { listaDeSeparacao, quantasASeparar, registrarNaoAchei, separarEtiqueta } from '../coletor/separacao.js';
import {
  agendamentosDoDia, coletarEtiqueta, detalheAgendamento, etiquetasPendentesDoLote, iniciarCarregamento, lotesDoAgendamento,
  registrarChegada, registroDoAgendamento, veiculosNoTerminal,
} from '../coletor/carregamento.js';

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
  return typeof valor === 'string' ? valor.trim() : '';
}

function codigoAgendamento(valor) {
  const codigo = texto(valor);
  if (!codigo) throw new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail: 'Informe o agendamento.' });
  return codigo.toUpperCase();
}

export function coletorRouter() {
  const router = Router();
  const proteger = [requireAuth, requireRole(...PAPEIS_COLETOR)];

  router.get('/collector/resumo', ...proteger, async (req, res) => {
    const [resumo, terminal, separar] = await Promise.all([resumoDoColetor(), veiculosNoTerminal(), quantasASeparar()]);
    res.json({ ...resumo, noTerminal: terminal.length, aSeparar: separar });
  });

  router.get('/collector/agendamentos', ...proteger, async (req, res) => {
    res.json(await agendamentosDoDia(req.query.periodo === 'futuros' ? 'futuros' : 'hoje'));
  });

  router.get('/collector/agendamentos/:codigo', ...proteger, async (req, res) => {
    res.json(await detalheAgendamento(codigoAgendamento(req.params.codigo)));
  });

  router.get('/collector/agendamentos/:codigo/registro', ...proteger, async (req, res) => {
    res.json(await registroDoAgendamento(codigoAgendamento(req.params.codigo)));
  });

  router.get('/collector/agendamentos/:codigo/lotes', ...proteger, async (req, res) => {
    res.json(await lotesDoAgendamento(codigoAgendamento(req.params.codigo)));
  });

  router.get('/collector/agendamentos/:codigo/lotes/:lote/pendentes', ...proteger, async (req, res) => {
    res.json(await etiquetasPendentesDoLote(codigoAgendamento(req.params.codigo), texto(req.params.lote)));
  });

  router.get('/collector/terminal', ...proteger, async (req, res) => {
    res.json(await veiculosNoTerminal());
  });

  router.get('/collector/sugestao', ...proteger, async (req, res) => {
    const tipo = req.query.area === 'SEPARACAO' ? 'SEPARACAO' : 'RACK';
    const quadra = texto(req.query.quadra).toUpperCase() || null;
    res.json({ enderecos: await sugerirPosicoes(tipo, 5, quadra) });
  });

  router.get('/collector/sem-posicao', ...proteger, async (req, res) => {
    res.json(await semPosicao());
  });

  router.get('/collector/sugestao/:lpn', ...proteger, async (req, res) => {
    // `fora`: posições que a pessoa já recusou nesta carga.
    const fora = texto(req.query.fora).toUpperCase().split(',').filter(Boolean).slice(0, 50);
    res.json({ sugestao: await sugerirParaEtiqueta(texto(req.params.lpn), fora) });
  });

  router.get('/collector/prateleira', ...proteger, async (req, res) => {
    res.json({ prateleira: await prateleiraDaPosicao(texto(req.query.codigo).toUpperCase(), texto(req.query.lote).toUpperCase() || null, Number.parseInt(texto(req.query.desde), 10)) });
  });

  router.get('/collector/quadras', ...proteger, async (req, res) => {
    res.json(await listarQuadras());
  });

  router.get('/collector/posicao', ...proteger, async (req, res) => {
    res.json(await consultarPosicao(texto(req.query.codigo).toUpperCase()));
  });

  router.get('/collector/busca', ...proteger, async (req, res) => {
    res.json(await buscar(texto(req.query.q)));
  });

  router.post('/collector/chegada', ...proteger, async (req, res) => {
    const chave = chaveDeIdempotencia(req);
    res.json(await registrarChegada(codigoAgendamento(req.body?.agendamento), atorDe(req), chave, dispositivoDe(req)));
  });

  router.post('/collector/iniciar', ...proteger, async (req, res) => {
    const chave = chaveDeIdempotencia(req);
    res.json(await iniciarCarregamento(codigoAgendamento(req.body?.agendamento), atorDe(req), chave, dispositivoDe(req)));
  });

  router.post('/collector/coleta', ...proteger, async (req, res) => {
    const chave = chaveDeIdempotencia(req);
    const lpn = texto(req.body?.lpn).toUpperCase();
    res.json(await coletarEtiqueta(codigoAgendamento(req.body?.agendamento), lpn, atorDe(req), chave, dispositivoDe(req)));
  });

  router.get('/collector/separacao', ...proteger, async (req, res) => {
    res.json(await listaDeSeparacao());
  });

  router.post('/collector/separacao', ...proteger, async (req, res) => {
    const chave = chaveDeIdempotencia(req);
    const { lpn, destino, confirmado } = req.body ?? {};
    res.json(await separarEtiqueta({ lpn: texto(lpn), destino: texto(destino), confirmado }, atorDe(req), chave, dispositivoDe(req)));
  });

  router.post('/collector/nao-achei', ...proteger, async (req, res) => {
    res.json(await registrarNaoAchei({ lpn: texto(req.body?.lpn).toUpperCase(), motivo: req.body?.motivo }, atorDe(req), dispositivoDe(req)));
  });

  router.post('/collector/enderecamento', ...proteger, async (req, res) => {
    const chave = chaveDeIdempotencia(req);
    const { lpn, destino, confirmado, semBipe } = req.body ?? {};
    res.json(await enderecamento({ lpn: texto(lpn).toUpperCase(), destino: texto(destino).toUpperCase(), confirmado, semBipe: semBipe === true }, atorDe(req), chave, dispositivoDe(req)));
  });

  router.post('/collector/transferencia', ...proteger, async (req, res) => {
    const chave = chaveDeIdempotencia(req);
    const { lpn, origem, destino, confirmado, semBipe } = req.body ?? {};
    res.json(await transferencia({
      lpn: texto(lpn).toUpperCase(), origem: texto(origem).toUpperCase(), destino: texto(destino).toUpperCase(), confirmado, semBipe: semBipe === true,
    }, atorDe(req), chave, dispositivoDe(req)));
  });

  return router;
}

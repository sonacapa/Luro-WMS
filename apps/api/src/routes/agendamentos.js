// Rotas de agendamentos (painel). Criar, listar e chamar para doca: coordenador ou admin.
// Fechar e marcar não comparecimento: coordenador ou admin (spec, seção 12).
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import {
  cancelarAgendamento, chamarParaDoca, criarAgendamento, editarAgendamento, fecharAgendamento, listarAgendamentos, marcarNoShow, opcoesDeAgendamento,
  parseMudancas, parseNovoAgendamento, reverterAgendamento,
} from '../agendamentos/service.js';

const PAPEIS = ['COORDENADOR', 'ADMIN'];
const LEITURA = ['COORDENADOR', 'ADMIN', 'GESTOR', 'OPERADOR', 'AUDITOR'];
const ator = (req) => ({ id: req.auth.user_id, login: req.auth.login, name: req.auth.full_name });
const codigo = (req) => String(req.params.codigo ?? '').trim().toUpperCase();

export function agendamentosRouter() {
  const router = Router();
  router.get('/appointments', requireAuth, requireRole(...LEITURA), async (req, res) => res.json(await listarAgendamentos()));
  router.get('/appointments/opcoes', requireAuth, requireRole(...PAPEIS), async (req, res) => res.json(await opcoesDeAgendamento()));
  router.post('/appointments', requireAuth, requireRole(...PAPEIS), async (req, res) => {
    res.status(201).json(await criarAgendamento(parseNovoAgendamento(req.body), ator(req)));
  });
  router.patch('/appointments/:codigo', requireAuth, requireRole(...PAPEIS), async (req, res) => res.json(await editarAgendamento(codigo(req), parseMudancas(req.body), ator(req))));
  router.post('/appointments/:codigo/cancel', requireAuth, requireRole(...PAPEIS), async (req, res) => res.json(await cancelarAgendamento(codigo(req), req.body?.motivo, ator(req))));
  router.post('/appointments/:codigo/call-to-dock', requireAuth, requireRole(...PAPEIS), async (req, res) => {
    const doca = typeof req.body?.doca === 'string' && req.body.doca.trim() ? req.body.doca.trim().toUpperCase() : null;
    res.json(await chamarParaDoca(codigo(req), doca, ator(req)));
  });
  router.post('/appointments/:codigo/no-show', requireAuth, requireRole(...PAPEIS), async (req, res) => res.json(await marcarNoShow(codigo(req), ator(req))));
  router.post('/appointments/:codigo/close', requireAuth, requireRole(...PAPEIS), async (req, res) => res.json(await fecharAgendamento(codigo(req), ator(req))));
  router.post('/appointments/:codigo/revert', requireAuth, requireRole('ADMIN'), async (req, res) => res.json(await reverterAgendamento(codigo(req), ator(req))));
  return router;
}

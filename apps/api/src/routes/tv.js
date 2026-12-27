// Rotas do modo TV: somente leitura (spec, seções 8.1 e 9.5).
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import { resumoDoColetor } from '../coletor/service.js';
import { resumoDoInicio } from '../tv/inicio.js';
import { pendenciasDoInicio } from '../tv/pendencias.js';
import { getTodayDevanning, getTodayKpis, getTodayLoads } from '../tv/kpis.js';

// Gestor, conta da TV e admin. Os demais perfis não veem o painel.
const TV_READERS = ['GESTOR', 'GESTOR_TV', 'ADMIN'];
// Tela inicial: só totais, sem cliente nem placa. Todos os perfis menos a conta da TV, que não tem início.
const INICIO_LEITORES = ['ADMIN', 'GESTOR', 'COORDENADOR', 'OPERADOR', 'COLETOR', 'DOCUMENTACAO', 'AUDITOR'];
// A lista mostra placa e contêiner: só quem já os vê nas telas de operação. A documentação recebe só o que é dela.
const PENDENCIAS_LEITORES = ['ADMIN', 'GESTOR', 'COORDENADOR', 'OPERADOR', 'AUDITOR', 'DOCUMENTACAO'];

export function tvRouter() {
  const router = Router();

  router.get('/tv/kpis/today', requireAuth, requireRole(...TV_READERS), async (req, res) => {
    res.json(await getTodayKpis());
  });

  router.get('/tv/carregamentos/today', requireAuth, requireRole(...TV_READERS), async (req, res) => {
    res.json(await getTodayLoads());
  });

  router.get('/tv/desovas/today', requireAuth, requireRole(...TV_READERS), async (req, res) => {
    res.json(await getTodayDevanning());
  });

  router.get('/inicio/resumo', requireAuth, requireRole(...INICIO_LEITORES), async (req, res) => {
    const [resumo, { semPosicao }] = await Promise.all([resumoDoInicio(), resumoDoColetor()]);
    res.json({ ...resumo, semPosicao });
  });

  router.get('/inicio/pendencias', requireAuth, requireRole(...PENDENCIAS_LEITORES), async (req, res) => {
    const lista = await pendenciasDoInicio();
    res.json(req.auth.role === 'DOCUMENTACAO' ? lista.filter((p) => ['documentacao', 'situacao'].includes(p.tela)) : lista);
  });

  return router;
}

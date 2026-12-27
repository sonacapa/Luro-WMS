// Rota do mapa de ocupação (spec, seção 8.1). Somente leitura.
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import { listarOcupacao } from '../mapa/ocupacao.js';
import { cargasDaPosicao } from '../mapa/posicao.js';
import { gerarEstoqueExemplo } from '../mapa/estoqueExemplo.js';

// Todos os cargos da operação veem e pesquisam o mapa. Só a conta da TV fica de fora (seção 12).
const MAPA_LEITORES = ['ADMIN', 'COORDENADOR', 'GESTOR', 'OPERADOR', 'AUDITOR', 'COLETOR'];

export function mapaRouter() {
  const router = Router();
  router.get('/warehouse/map', requireAuth, requireRole(...MAPA_LEITORES), async (req, res) => {
    res.json(await listarOcupacao());
  });
  router.get('/warehouse/map/:endereco', requireAuth, requireRole(...MAPA_LEITORES), async (req, res) => {
    res.json(await cargasDaPosicao(req.params.endereco));
  });
  // Só o ADM gera o estoque de exemplo (dados fictícios para desenvolvimento e testes).
  router.post('/warehouse/estoque-exemplo', requireAuth, requireRole('ADMIN'), async (req, res) => {
    res.status(201).json(await gerarEstoqueExemplo({ login: req.auth.login, name: req.auth.full_name }));
  });

  return router;
}

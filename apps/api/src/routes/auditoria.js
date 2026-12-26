// Registro de ações: quem fez o quê, quando e em qual item. Somente leitura; o banco não deixa alterar nem apagar.
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/roles.js';
import { listarAcoes } from '../auditoria/service.js';

const LEITURA = ['COORDENADOR', 'ADMIN', 'AUDITOR', 'GESTOR'];

export function auditoriaRouter() {
  const r = Router();
  r.get('/auditoria', requireAuth, requireRole(...LEITURA), async (req, res) => {
    const busca = typeof req.query.busca === 'string' ? req.query.busca.trim().slice(0, 80) : '';
    const antes = /^[0-9]{1,18}$/.test(req.query.antes ?? '') ? req.query.antes : null;
    const { acao, data } = req.query;
    const dia = typeof data === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(data) && !Number.isNaN(Date.parse(data)) ? data : null;
    res.json(await listarAcoes({ busca, antes, acao: typeof acao === 'string' ? acao : null, data: dia }));
  });
  return r;
}

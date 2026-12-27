// Monta a aplicação Express: rotas, JSON e tratamento de erros em RFC 7807.
import express from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DomainError, sendProblem } from './http/problem.js';
import { authRouter } from './routes/auth.js';
import { layoutRouter } from './routes/layout.js';
import { mapaRouter } from './routes/mapa.js';
import { tvRouter } from './routes/tv.js';
import { usuariosRouter } from './routes/usuarios.js';
import { coletorRouter } from './routes/coletor.js';
import { auditoriaRouter } from './routes/auditoria.js';
import { avariasRouter } from './routes/avarias.js';
import { travasRouter } from './routes/travas.js';
import { agendamentosRouter } from './routes/agendamentos.js';
import { rastreioRouter } from './routes/rastreio.js';
import { desovaRouter } from './routes/desova.js';
import { dossieRouter } from './routes/dossie.js';
import { aduanaRouter } from './routes/aduana.js';
import { relatoriosRouter } from './routes/relatorios.js';
import { reimpressaoRouter } from './routes/reimpressao.js';
import { docasRouter } from './routes/docas.js';
import { terminalRouter } from './routes/terminal.js';
import { motoristaRouter } from './routes/motorista.js';

const JSON_BODY_LIMIT = '2mb';
// Painel já compilado (npm run build -w apps/map-dashboard). Quando existe, a API serve o painel na mesma origem.
const DASHBOARD_DIR = fileURLToPath(new URL('../../map-dashboard/dist', import.meta.url));

function handleError(error, req, res, next) {
  if (res.headersSent) return next(error);

  if (error instanceof DomainError) {
    return sendProblem(res, {
      status: error.status,
      code: error.code,
      title: error.title,
      detail: error.detail,
    });
  }
  if (error.type === 'entity.parse.failed') {
    return sendProblem(res, {
      status: 400,
      code: 'JSON_INVALIDO',
      title: 'Corpo da requisição não é um JSON válido',
    });
  }
  if (error.type === 'entity.too.large') {
    return sendProblem(res, { status: 413, code: 'CONTEUDO_GRANDE_DEMAIS', title: 'Arquivo grande demais (máximo de 2 MB)' });
  }
  console.error('Erro interno:', error);
  return sendProblem(res, {
    status: 500,
    code: 'ERRO_INTERNO',
    title: 'Erro interno. Tente novamente ou avise o suporte.',
  });
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: JSON_BODY_LIMIT }));

  app.use('/api/v1', authRouter());
  app.use('/api/v1', tvRouter());
  app.use('/api/v1', layoutRouter());
  app.use('/api/v1', mapaRouter());
  app.use('/api/v1', usuariosRouter());
  app.use('/api/v1', coletorRouter());
  app.use('/api/v1', avariasRouter());
  app.use('/api/v1', auditoriaRouter());
  app.use('/api/v1', travasRouter());
  app.use('/api/v1', agendamentosRouter());
  app.use('/api/v1', rastreioRouter());
  app.use('/api/v1', desovaRouter());
  app.use('/api/v1', dossieRouter());
  app.use('/api/v1', aduanaRouter());
  app.use('/api/v1', terminalRouter());
  app.use('/api/v1', docasRouter());
  app.use('/api/v1', reimpressaoRouter());
  app.use('/api/v1', relatoriosRouter());
  app.use('/api/v1', motoristaRouter());

  if (existsSync(DASHBOARD_DIR)) {
    app.use(express.static(DASHBOARD_DIR));
    app.get('/motorista', (req, res) => res.sendFile(path.join(DASHBOARD_DIR, 'motorista.html')));
    app.get('/{*rota}', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      return res.sendFile(path.join(DASHBOARD_DIR, 'index.html'));
    });
  }

  app.use((req, res) => sendProblem(res, {
    status: 404,
    code: 'ROTA_NAO_ENCONTRADA',
    title: 'Rota não encontrada',
  }));
  app.use(handleError);

  return app;
}

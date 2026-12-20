// Monta a aplicação Express: rotas, JSON e tratamento de erros em RFC 7807.
import express from 'express';
import { DomainError, sendProblem } from './http/problem.js';
import { authRouter } from './routes/auth.js';
import { layoutRouter } from './routes/layout.js';
import { mapaRouter } from './routes/mapa.js';
import { tvRouter } from './routes/tv.js';

const JSON_BODY_LIMIT = '2mb';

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

  app.use((req, res) => sendProblem(res, {
    status: 404,
    code: 'ROTA_NAO_ENCONTRADA',
    title: 'Rota não encontrada',
  }));
  app.use(handleError);

  return app;
}

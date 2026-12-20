// Exige um token Bearer válido. Anexa o usuário em req.auth.
import { DomainError } from '../http/problem.js';
import { findSessionUser } from './service.js';

const BEARER_PREFIX = 'Bearer ';

function extractToken(header) {
  if (typeof header !== 'string' || !header.startsWith(BEARER_PREFIX)) return null;
  const token = header.slice(BEARER_PREFIX.length).trim();
  return token.length > 0 ? token : null;
}

export async function requireAuth(req, res, next) {
  const token = extractToken(req.headers.authorization);
  const session = token ? await findSessionUser(token) : null;
  if (!session) {
    return next(new DomainError({
      status: 401,
      code: 'NAO_AUTENTICADO',
      title: 'Sessão inválida ou expirada. Entre novamente.',
    }));
  }
  req.auth = { token, ...session };
  return next();
}

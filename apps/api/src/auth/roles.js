// Exige que o usuário logado tenha uma das funções informadas (spec, seção 12). Usar depois de requireAuth.
import { DomainError } from '../http/problem.js';

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.auth || !allowedRoles.includes(req.auth.role)) {
      return next(new DomainError({
        status: 403,
        code: 'PERFIL_SEM_PERMISSAO',
        title: 'Seu perfil não tem permissão para esta ação',
      }));
    }
    return next();
  };
}

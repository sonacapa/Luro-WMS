// Erros no formato RFC 7807 (application/problem+json), com `code` de negócio (spec, seção 8).

const PROBLEM_BASE_URI = 'https://luro-wms.local/erros/';

export function sendProblem(res, { status, code, title, detail }) {
  res
    .status(status)
    .type('application/problem+json')
    .json({
      type: `${PROBLEM_BASE_URI}${code.toLowerCase()}`,
      title,
      status,
      detail: detail ?? title,
      code,
    });
}

// Erro de negócio com status HTTP e código estável para o cliente.
export class DomainError extends Error {
  constructor({ status, code, title, detail }) {
    super(title);
    this.status = status;
    this.code = code;
    this.title = title;
    this.detail = detail;
  }
}

import { DomainError } from '../http/problem.js';

const CELULAR = /^[1-9][0-9]9[0-9]{8}$/;

// "(13) 99999-0000", "+55 13 99999-0000" e "13999990000" viram o mesmo número. Devolve null se não for um celular.
export function limparCelular(valor) {
  const digitos = typeof valor === 'string' ? valor.slice(0, 30).replace(/\D/g, '') : '';
  const numero = digitos.length === 13 && digitos.startsWith('55') ? digitos.slice(2) : digitos.replace(/^0/, '');
  return CELULAR.test(numero) ? numero : null;
}

export function lerCelular(valor) {
  const numero = limparCelular(valor);
  if (!numero) throw new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail: 'Informe o celular do motorista com DDD (ex.: 13 99999-0000).' });
  return numero;
}
// No registro de ações, que não pode ser apagado, o número fica só com o final.
export const celularNoRegistro = (numero) => (numero ? `final ${numero.slice(-4)}` : null);

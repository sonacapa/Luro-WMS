// Número de contêiner ISO 6346: 4 letras + 6 dígitos + dígito verificador. Mesma regra do servidor.
const VALOR = 'A10B12C13D14E15F16G17H18I19J20K21L23M24N25O26P27Q28R29S30T31U32V34W35X36Y37Z38';

export function digitoConteiner(base10) {
  if (!/^[A-Z]{4}[0-9]{6}$/.test(base10)) return null;
  let soma = 0;
  for (let i = 0; i < 10; i += 1) {
    const c = base10[i];
    const v = /[0-9]/.test(c) ? Number(c) : Number(VALOR.slice(VALOR.indexOf(c) + 1, VALOR.indexOf(c) + 3));
    soma += v * 2 ** i;
  }
  return (soma % 11) % 10;
}

// Mensagem de ajuda enquanto o usuário digita: valida e, se errado, diz o dígito certo.
export function ajudaConteiner(valor) {
  const c = valor.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!c) return { ok: false, texto: 'Formato: 4 letras + 7 números (ex.: MSCU1234503).' };
  if (!/^[A-Z]{4}[0-9]{0,7}$/.test(c)) return { ok: false, texto: 'Comece com 4 letras e depois 7 números.' };
  if (c.length < 11) return { ok: false, texto: `Faltam ${11 - c.length} caractere(s).` };
  const esperado = digitoConteiner(c.slice(0, 10));
  return Number(c[10]) === esperado
    ? { ok: true, texto: 'Número válido.' }
    : { ok: false, texto: `Dígito verificador incorreto: para ${c.slice(0, 10)} o último número deve ser ${esperado} (${c.slice(0, 10)}${esperado}).` };
}

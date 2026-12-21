// Etiquetas de teste no padrão do sistema (L + 9 dígitos). Faixa L9..., longe da sequência real.
// O mesmo nome devolve sempre o mesmo código dentro de uma execução.
const BASE = String(Date.now() % 100000).padStart(5, '0');
const codigos = new Map();
let contador = 0;

export function etiquetaTeste(nome) {
  if (!codigos.has(nome)) {
    contador += 1;
    codigos.set(nome, `L9${BASE}${String(contador).padStart(3, '0')}`);
  }
  return codigos.get(nome);
}

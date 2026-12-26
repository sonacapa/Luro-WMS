// Sessão e tela abertas sobrevivem ao recarregar a página. Ficam só nesta aba e somem quando ela fecha (sessionStorage).
const CHAVE = 'luro.sessao';
const CHAVE_TELA = 'luro.tela';

function ler(chave) {
  try { return JSON.parse(window.sessionStorage.getItem(chave)); } catch { return null; }
}
function gravar(chave, valor) {
  // Sem armazenamento (navegação restrita) o sistema funciona igual, só não lembra ao recarregar.
  try { if (valor === null) window.sessionStorage.removeItem(chave); else window.sessionStorage.setItem(chave, JSON.stringify(valor)); } catch { /* sem armazenamento */ }
}

export function sessaoGuardada() {
  const s = ler(CHAVE);
  return typeof s?.token === 'string' && typeof s.user?.role === 'string' ? s : null;
}
export const guardarSessao = (sessao) => gravar(CHAVE, sessao);
export const telaGuardada = () => ler(CHAVE_TELA);
export const guardarTela = (tela) => gravar(CHAVE_TELA, tela);

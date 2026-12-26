// Peças que se repetem nas telas: barra de progresso, destaque do próximo passo, lista de dados e filtro.
import { useSyncExternalStore } from 'react';
import '../styles/pecas.css';

export function Progresso({ feito, total, texto, rotulo }) {
  const falta = Math.max(total - feito, 0);
  return (
    <div className="pc-progresso">
      <p><b>{texto}</b><span>{falta === 0 ? 'Completo' : `${falta === 1 ? 'Falta' : 'Faltam'} ${falta}`}</span></p>
      <div role="progressbar" aria-label={rotulo ?? texto} aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.min(feito, total)}><i style={{ width: `${total ? Math.min(100, (feito / total) * 100) : 0}%` }} /></div>
    </div>
  );
}

// O que fazer agora, em letra grande: dá para ler sem chegar perto do aparelho.
export function Destaque({ acima, titulo, detalhe, children }) {
  return (
    <section className="pc-destaque" aria-live="polite">
      <span>{acima}</span>
      <h2>{titulo}{detalhe && <><br />{detalhe}</>}</h2>
      {children}
    </section>
  );
}

// Dados em pares, lado a lado. O que não foi informado aparece dito, nunca em branco.
export const Pares = ({ itens }) => (
  <dl className="pc-pares">{itens.filter(Boolean).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || 'Não informado'}</dd></div>)}</dl>
);

export function Filtro({ rotulo, opcoes, valor, onEscolher }) {
  return (
    <div className="pc-filtro" role="group" aria-label={rotulo}>
      {opcoes.map(([v, nome]) => <button key={v} type="button" aria-pressed={valor === v} onClick={() => onEscolher(v)}>{nome}</button>)}
    </div>
  );
}

// Tabela no computador, cartões no tablet e no celular.
const LARGURA_TABELA = '(min-width: 1000px)';
const assinar = (f) => { const m = window.matchMedia(LARGURA_TABELA); m.addEventListener('change', f); return () => m.removeEventListener('change', f); };
export const useTelaLarga = () => useSyncExternalStore(assinar, () => window.matchMedia(LARGURA_TABELA).matches);

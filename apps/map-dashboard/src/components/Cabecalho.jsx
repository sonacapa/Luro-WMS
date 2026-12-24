// Topo de todas as telas: Voltar sempre à esquerda, título ao lado e ações à direita. `children` recebe abas ou etapas.
import { voltarUmNivel } from '../utils/voltar.js';
import '../styles/cabecalho.css';

// Voltar sobe um nível por vez; `onSair` é chamado quando não há mais nada aberto na tela.
export function Cabecalho({ titulo, subtitulo, onSair, acoes, children }) {
  return (
    <header className="cab">
      <button type="button" className="cab__voltar" onClick={() => { if (!voltarUmNivel()) onSair(); }}><span aria-hidden="true">←</span> Voltar</button>
      <div className="cab__titulo"><h1>{titulo}</h1>{subtitulo && <small>{subtitulo}</small>}</div>
      {acoes && <div className="cab__acoes">{acoes}</div>}
      {children && <div className="cab__extra">{children}</div>}
    </header>
  );
}

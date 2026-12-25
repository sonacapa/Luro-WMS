// Topo de todas as telas: Voltar sempre à esquerda, título ao lado e ações à direita. `children` recebe abas ou etapas.
import { useTituloDaAba } from '../utils/titulo.js';
import { voltarUmNivel } from '../utils/voltar.js';
import '../styles/cabecalho.css';

// Voltar sobe um nível por vez; `onSair` é chamado quando não há mais nada aberto na tela.
export function Cabecalho({ titulo, subtitulo, onSair, acoes, children }) {
  useTituloDaAba(titulo);
  return (
    <header className="cab">
      <button type="button" className="cab__voltar" onClick={() => { if (!voltarUmNivel()) onSair(); }}><span aria-hidden="true">←</span> Voltar</button>
      <div className="cab__marca" role="img" aria-label="LuRo WMS">
        <img className="cab__logo" src="/brand/luro-logo.png" alt="" width={96} height={44} />
        <img className="cab__icone" src="/brand/luro-icone.png" alt="" width={26} height={30} />
        <span aria-hidden="true">LuRo<br />WMS</span>
      </div>
      <div className="cab__titulo"><h1>{titulo}</h1>{subtitulo && <small>{subtitulo}</small>}</div>
      {acoes && <div className={`cab__acoes${Array.isArray(acoes) ? ' cab__acoes--varias' : ''}`}>{acoes}</div>}
      {children && <div className="cab__extra">{children}</div>}
    </header>
  );
}

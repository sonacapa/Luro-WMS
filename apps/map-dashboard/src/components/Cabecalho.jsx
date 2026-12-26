// Topo de todas as telas: título à esquerda e ações à direita. `children` recebe abas ou etapas.
// Voltar aparece quando há algo aberto dentro da tela; para trocar de tela existe o menu.
import { useTituloDaAba } from '../utils/titulo.js';
import { useNivelAberto, voltarUmNivel } from '../utils/voltar.js';
import '../styles/cabecalho.css';

export function Cabecalho({ titulo, subtitulo, acoes, children }) {
  useTituloDaAba(titulo);
  const dentro = useNivelAberto();
  return (
    <header className="cab">
      {dentro && <button type="button" className="cab__voltar" onClick={voltarUmNivel}><span aria-hidden="true">←</span> Voltar</button>}
      <img className="cab__icone" src="/brand/luro-icone.png" alt="LuRo WMS" width={26} height={30} />
      <div className="cab__titulo"><h1>{titulo}</h1>{subtitulo && <small>{subtitulo}</small>}</div>
      {acoes && <div className={`cab__acoes${Array.isArray(acoes) ? ' cab__acoes--varias' : ''}`}>{acoes}</div>}
      {children && <div className="cab__extra">{children}</div>}
    </header>
  );
}

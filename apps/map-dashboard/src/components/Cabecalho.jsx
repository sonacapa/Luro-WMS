// Topo de todas as telas: título à esquerda e ações à direita. `children` recebe as etapas do trabalho.
// `operacao`: trabalho no galpão. Com algo aberto (e sempre no celular), vira uma barra com Voltar, logo e situação da internet, e o menu lateral sai do caminho.
import { useSyncExternalStore } from 'react';
import { useTituloDaAba } from '../utils/titulo.js';
import { useNivelAberto, voltarUmNivel } from '../utils/voltar.js';
import '../styles/cabecalho.css';

const assinarRede = (f) => {
  window.addEventListener('online', f);
  window.addEventListener('offline', f);
  return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f); };
};

const CELULAR = '(max-width: 699px)';
const assinarLargura = (f) => { const m = window.matchMedia(CELULAR); m.addEventListener('change', f); return () => m.removeEventListener('change', f); };
const useCelular = () => useSyncExternalStore(assinarLargura, () => window.matchMedia(CELULAR).matches);

function Conexao() {
  const temRede = useSyncExternalStore(assinarRede, () => navigator.onLine);
  return <span className={`cab__rede selo selo--${temRede ? 'ok' : 'aviso'}`} role="status">{temRede ? 'Conectado' : 'Sem internet'}</span>;
}

export function Cabecalho({ titulo, subtitulo, acoes, operacao = false, children }) {
  useTituloDaAba(titulo);
  const dentro = useNivelAberto();
  const celular = useCelular();
  const barra = dentro && (operacao || celular);
  return (
    <header className={`cab${barra ? ' cab--barra' : ''}`}>
      {dentro && <button type="button" className="cab__voltar" onClick={voltarUmNivel}>Voltar</button>}
      {barra && <img className="cab__logo" src="/brand/luro-logo.png" alt="LuRo WMS" />}
      <div className="cab__titulo"><h1>{titulo}</h1>{subtitulo && <p>{subtitulo}</p>}</div>
      {acoes && <div className="cab__acoes">{acoes}</div>}
      {barra && <Conexao />}
      {children && <div className="cab__extra">{children}</div>}
    </header>
  );
}

// Apresentação do sistema (Gestão): vídeo narrado, com as partes para pular direto. Slides e dossiê são só do administrador.
import { useRef, useState } from 'react';
import { Cabecalho } from '../components/Cabecalho.jsx';
import { ApresentacaoScreen } from './ApresentacaoScreen.jsx';
import { PARTES, parteAtual, relogio } from '../utils/video.js';
import '../styles/video.css';

const VIDEO = '/apresentacao/luro-wms.mp4';
const CAPA = '/apresentacao/luro-wms-capa.jpg';

export function VideoScreen({ session, onAbrir, onSessionExpired }) {
  const video = useRef(null);
  const [tempo, setTempo] = useState(0);
  const [slides, setSlides] = useState(false);
  const admin = session.user.role === 'ADMIN';
  const atual = parteAtual(tempo);

  function ir(inicio) {
    const v = video.current;
    v.currentTime = inicio;
    setTempo(inicio);
    // O navegador pode recusar tocar sozinho: o vídeo fica parado no ponto certo, com o botão de tocar à mostra.
    v.play()?.catch(() => {});
    v.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  if (slides) return <ApresentacaoScreen session={session} onFechar={() => setSlides(false)} onSessionExpired={onSessionExpired} />;
  return (
    <>
      <Cabecalho titulo="Apresentação do sistema" subtitulo="O que o LuRo WMS faz hoje e o que vem depois" />
      <main className="vid">
        <div className="vid-quadro">
          <video ref={video} src={VIDEO} poster={CAPA} controls playsInline preload="metadata" onTimeUpdate={(e) => setTempo(e.currentTarget.currentTime)}
            aria-label="Vídeo de apresentação do LuRo WMS, com narração em português e o mesmo conteúdo em texto na tela" />
        </div>
        <section className="vid-partes" aria-labelledby="vid-t">
          <h2 id="vid-t">Partes do vídeo</h2>
          <ol>
            {PARTES.map(([inicio, nome], i) => (
              <li key={inicio}><button type="button" aria-current={i === atual ? 'true' : undefined} onClick={() => ir(inicio)}><span>{relogio(inicio)}</span>{nome}</button></li>
            ))}
          </ol>
        </section>
        <p className="vid-nota">As telas do vídeo usam dados fictícios. Cada parte mostra se já funciona ou se está em desenvolvimento.</p>
        {admin && (
          <div className="usr-acoes vid-mais">
            <button type="button" className="usr-btn usr-btn--secundario" onClick={() => setSlides(true)}>Abrir em slides</button>
            <button type="button" className="usr-btn usr-btn--secundario" onClick={() => onAbrir('dossie')}>Abrir o dossiê</button>
          </div>
        )}
      </main>
    </>
  );
}

// Apresentação do sistema para outras empresas (só ADM). O conteúdo vem do servidor; as telas são capturas com dados fictícios.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client.js';
import { lerApresentacao } from '../api/dossie.js';
import { useTituloDaAba } from '../utils/titulo.js';
import '../styles/apresentacao.css';

const TECLAS_AVANCAR = ['ArrowRight', 'PageDown', ' '];
const TECLAS_VOLTAR = ['ArrowLeft', 'PageUp'];

function Slide({ slide }) {
  const tipo = slide.tipo ?? (slide.imagem ? 'tela' : 'texto');
  return (
    <article className={`apr-slide apr-slide--${tipo}`} aria-labelledby="apr-titulo">
      <div className="apr-texto">
        {tipo === 'capa' && <img className="apr-logo" src="/brand/luro-logo.png" alt="LuRo WMS" />}
        <h1 id="apr-titulo">{slide.titulo}</h1>
        {slide.texto && <p>{slide.texto}</p>}
        {slide.itens && <ul>{slide.itens.map((item) => <li key={item}>{item}</li>)}</ul>}
      </div>
      {slide.imagem && <img className={`apr-tela apr-tela--${slide.formato ?? 'painel'}`} src={slide.imagem} alt={slide.alt} />}
    </article>
  );
}

function useTelaCheia(alvo) {
  const [cheia, setCheia] = useState(false);
  useEffect(() => {
    const aoMudar = () => setCheia(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', aoMudar);
    return () => document.removeEventListener('fullscreenchange', aoMudar);
  }, []);
  // O navegador pode recusar a tela cheia (iPhone, política da empresa). A apresentação segue na janela.
  const alternar = useCallback(() => {
    const pedido = document.fullscreenElement ? document.exitFullscreen() : alvo.current?.requestFullscreen?.();
    pedido?.catch(() => setCheia(false));
  }, [alvo]);
  return { cheia, alternar };
}

function Apresentador({ slides, onFechar }) {
  const janela = useRef(null);
  const palco = useRef(null);
  const [atual, setAtual] = useState(0);
  const [notas, setNotas] = useState(false);
  const { cheia, alternar } = useTelaCheia(janela);
  const ultimo = slides.length - 1;
  const ir = useCallback((passo) => setAtual((n) => Math.min(ultimo, Math.max(0, n + passo))), [ultimo]);

  useEffect(() => {
    function aoTeclar(evento) {
      if (evento.ctrlKey || evento.altKey || evento.metaKey) return;
      // Espaço em cima de um botão aciona o botão, não o slide.
      if (evento.key === ' ' && evento.target.closest?.('button')) return;
      if (TECLAS_AVANCAR.includes(evento.key)) ir(1);
      else if (TECLAS_VOLTAR.includes(evento.key)) ir(-1);
      else if (evento.key === 'Home') setAtual(0);
      else if (evento.key === 'End') setAtual(ultimo);
      else if (evento.key === 'Escape' && !document.fullscreenElement) onFechar();
      else return;
      evento.preventDefault();
    }
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [ir, ultimo, onFechar]);

  // Quem usa teclado ou leitor de tela começa no slide, e cada slide abre do topo.
  useEffect(() => { palco.current.focus(); }, []);
  useEffect(() => { palco.current.scrollTop = 0; }, [atual]);

  // Baixa a próxima tela antes de ela aparecer, para o slide não abrir vazio.
  useEffect(() => {
    const proxima = slides[atual + 1]?.imagem;
    if (proxima) new Image().src = proxima;
  }, [slides, atual]);

  const slide = slides[atual];
  return (
    <div className="apr" ref={janela}>
      <main className="apr-palco" ref={palco} tabIndex={-1} aria-live="polite"><Slide key={slide.id} slide={slide} /></main>
      {notas && <aside className="apr-nota" aria-label="Nota para quem apresenta">{slide.nota}</aside>}
      <nav className="apr-barra" aria-label="Controles da apresentação">
        <button type="button" onClick={onFechar}>Fechar</button>
        <button type="button" aria-pressed={notas} onClick={() => setNotas((v) => !v)}>Notas</button>
        <button type="button" onClick={alternar}>{cheia ? 'Sair da tela cheia' : 'Tela cheia'}</button>
        <span className="apr-contador">{atual + 1} de {slides.length}</span>
        <button type="button" aria-disabled={atual === 0} onClick={() => ir(-1)}>Anterior</button>
        <button type="button" className="apr-proximo" aria-disabled={atual === ultimo} onClick={() => ir(1)}>Próximo</button>
      </nav>
    </div>
  );
}

export function ApresentacaoScreen({ session, onFechar, onSessionExpired }) {
  const [slides, setSlides] = useState(null);
  const [erro, setErro] = useState('');
  useTituloDaAba('Apresentação do sistema');

  useEffect(() => {
    let ativo = true;
    lerApresentacao(session.token)
      .then((dados) => { if (ativo) setSlides(dados.slides); })
      .catch((e) => {
        if (!ativo) return;
        if (e instanceof ApiError && e.status === 401) return onSessionExpired();
        setErro(e instanceof ApiError ? e.message : 'Não foi possível carregar a apresentação.');
      });
    return () => { ativo = false; };
  }, [session.token, onSessionExpired]);

  useEffect(() => {
    if (slides) return undefined;
    const aoTeclar = (evento) => { if (evento.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [slides, onFechar]);

  if (slides) return <Apresentador slides={slides} onFechar={onFechar} />;
  return (
    <div className="apr">
      <main className="apr-palco">{erro ? <p role="alert">{erro}</p> : <p aria-busy="true">Carregando…</p>}</main>
      <nav className="apr-barra"><button type="button" onClick={onFechar}>Fechar</button></nav>
    </div>
  );
}

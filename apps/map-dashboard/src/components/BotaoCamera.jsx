// Botão "Ler com a câmera" ao lado do campo de bipagem. O código lido vai para o campo e o formulário é enviado.
import { useState } from 'react';
import { entregarBipe } from '../utils/bipe.js';
import { LeitorCamera } from './LeitorCamera.jsx';

export function BotaoCamera({ campo, rotulo = 'Ler com a câmera', icone = false }) {
  const [aberto, setAberto] = useState(false);

  function aoLer(texto) {
    setAberto(false);
    // Espera a janela fechar para o foco voltar ao campo antes de entregar o código.
    requestAnimationFrame(() => entregarBipe(campo.current, texto.trim().toUpperCase()));
  }

  return (
    <>
      {icone
        ? <button type="button" className="cl-camera" aria-label={rotulo} onClick={() => setAberto(true)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8V5a1 1 0 0 1 1-1h3M17 4h3a1 1 0 0 1 1 1v3M21 16v3a1 1 0 0 1-1 1h-3M7 20H4a1 1 0 0 1-1-1v-3M7 8v8M10.500 8v8M14 8v8M17 8v8" /></svg></button>
        : <button type="button" className="botao-camera" onClick={() => setAberto(true)}>{rotulo}</button>}
      {aberto && <LeitorCamera aoLer={aoLer} aoFechar={() => setAberto(false)} />}
    </>
  );
}

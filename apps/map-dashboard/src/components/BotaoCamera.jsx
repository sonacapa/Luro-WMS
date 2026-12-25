// Botão "Ler com a câmera" ao lado do campo de bipagem. O código lido vai para o campo e o formulário é enviado.
import { useState } from 'react';
import { entregarBipe } from '../utils/bipe.js';
import { LeitorCamera } from './LeitorCamera.jsx';

export function BotaoCamera({ campo, rotulo = 'Ler com a câmera' }) {
  const [aberto, setAberto] = useState(false);

  function aoLer(texto) {
    setAberto(false);
    // Espera a janela fechar para o foco voltar ao campo antes de entregar o código.
    requestAnimationFrame(() => entregarBipe(campo.current, texto.trim().toUpperCase()));
  }

  return (
    <>
      <button type="button" className="botao-camera" onClick={() => setAberto(true)}>{rotulo}</button>
      {aberto && <LeitorCamera aoLer={aoLer} aoFechar={() => setAberto(false)} />}
    </>
  );
}

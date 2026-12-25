// Janela com a câmera do tablet. Lê até achar um código e devolve o texto. Fecha sozinha após a leitura.
import { useEffect, useRef, useState } from 'react';
import { CONSTRAINTS_CAMERA, mensagemDeCamera } from '../camera/mensagens.js';
import '../styles/camera.css';

export function LeitorCamera({ aoLer, aoFechar }) {
  const dialogo = useRef(null);
  const video = useRef(null);
  const [erro, setErro] = useState('');
  const [lendo, setLendo] = useState(true);

  useEffect(() => {
    dialogo.current?.showModal();
    let controles = null;
    let ativo = true;
    let jaLeu = false;

    async function abrir() {
      try {
        // Import dinâmico: o decodificador (ZXing) só baixa quando a câmera é usada.
        const { criarLeitorCamera } = await import('../camera/leitorCamera.js');
        if (!ativo) return;
        controles = await criarLeitorCamera().decodeFromConstraints(CONSTRAINTS_CAMERA, video.current, (resultado) => {
          if (!resultado || jaLeu || !ativo) return;
          jaLeu = true;
          setLendo(false);
          aoLer(resultado.getText());
        });
        if (!ativo) controles.stop();
      } catch (error) {
        if (ativo) setErro(mensagemDeCamera(error));
      }
    }
    abrir();

    return () => {
      ativo = false;
      controles?.stop();
      dialogo.current?.close();
    };
    // aoLer e aoFechar mudam a cada render do pai; a câmera deve abrir uma única vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <dialog ref={dialogo} className="camera" onClose={aoFechar} aria-labelledby="camera-titulo">
      <h2 id="camera-titulo">Ler com a câmera</h2>
      {erro ? (
        <p className="camera__erro" role="alert">{erro}</p>
      ) : (
        <>
          <video ref={video} className="camera__video" muted playsInline autoPlay aria-label="Visão da câmera" />
          <p className="camera__ajuda" role="status">{lendo ? 'Aponte para o código de barras ou QR Code. A leitura é automática.' : 'Código lido.'}</p>
        </>
      )}
      <button type="button" className="camera__fechar" onClick={() => dialogo.current?.close()}>Fechar</button>
    </dialog>
  );
}

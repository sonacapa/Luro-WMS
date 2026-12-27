import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { largurasCode128, matrizQr } from '../utils/codigosEtiqueta.js';

// Margem branca obrigatória em volta de cada código, em módulos (10 no Code 128, 4 no QR).
const MARGEM_BARRAS = 10;
const MARGEM_QR = 4;

// Código de barras Code 128 em SVG.
export function CodigoBarras({ valor, altura = 70 }) {
  const barras = [];
  let x = MARGEM_BARRAS;
  largurasCode128(String(valor).toUpperCase()).forEach((largura, i) => {
    if (i % 2 === 0) barras.push(<rect key={x} x={x} y={0} width={largura} height={altura} />);
    x += largura;
  });
  const total = x + MARGEM_BARRAS;
  return (
    <svg viewBox={`0 0 ${total} ${altura}`} width="100%" height={altura} role="img" aria-label={`Código de barras ${valor}`} preserveAspectRatio="none" shapeRendering="crispEdges">
      <rect x="0" y="0" width={total} height={altura} fill="#fff" />
      <g fill="#000">{barras}</g>
    </svg>
  );
}

// QR Code em SVG, com o mesmo conteúdo do código de barras.
export function CodigoQr({ valor }) {
  const matriz = matrizQr(String(valor).toUpperCase());
  const lado = matriz.length + MARGEM_QR * 2;
  const desenho = matriz.flatMap((linha, y) => linha.map((preto, x) => (preto ? `M${x + MARGEM_QR} ${y + MARGEM_QR}h1v1h-1z` : ''))).join('');
  return (
    <svg className="etiqueta-impressao__qr" viewBox={`0 0 ${lado} ${lado}`} role="img" aria-label={`QR Code ${valor}`} shapeRendering="crispEdges">
      <rect width={lado} height={lado} fill="#fff" />
      <path d={desenho} fill="#000" />
    </svg>
  );
}

// Etiqueta de volume pronta para imprimir (modelo EAC-01: texto legível, Code 128 e QR Code).
function EtiquetaVolume({ etiqueta, conteiner }) {
  return (
    <div className="etiqueta-impressao">
      <div className="etiqueta-impressao__codigos">
        <div>
          <div className="etiqueta-impressao__lpn">{etiqueta.etiqueta}</div>
          <CodigoBarras valor={etiqueta.etiqueta} altura={60} />
        </div>
        <CodigoQr valor={etiqueta.etiqueta} />
      </div>
      <div className="etiqueta-impressao__info">
        <span>Lote: <b>{etiqueta.lote}</b></span>
        <span>Volumes: <b>{etiqueta.aguardaConferencia ? '______' : etiqueta.volumes}</b></span>
        <span>BL: <b>{etiqueta.houseBl}</b></span>
        <span>Regime: <b>{etiqueta.regime}</b></span>
        <span>Contêiner: <b>{etiqueta.conteiner ?? conteiner}</b></span>
        <span>{etiqueta.via ? `${etiqueta.via}ª via, ${new Date().toLocaleString('pt-BR')}` : new Date(etiqueta.geradaEm).toLocaleString('pt-BR')}</span>
        <span className="etiqueta-impressao__cliente">{etiqueta.consignatario}</span>
      </div>
    </div>
  );
}

// Imprime várias etiquetas, uma por página de 10 x 6 cm. Fica fora da tela e só aparece na impressão.
// A folha continua montada depois do print(): no Android ele retorna antes de o sistema ler a página.
export function FolhaEtiquetas({ etiquetas, conteiner }) {
  const impressa = useRef(null);
  useEffect(() => {
    if (etiquetas.length === 0 || impressa.current === etiquetas) return;
    impressa.current = etiquetas;
    window.print();
  }, [etiquetas]);
  return createPortal(
    <div className="folha-etiquetas">{etiquetas.map((e) => <EtiquetaVolume key={e.etiqueta} etiqueta={e} conteiner={conteiner} />)}</div>,
    document.body,
  );
}

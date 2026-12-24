import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

// Código de barras Code 39 em SVG (lido por padrão nos coletores Zebra). Suporta 0-9, A-Z e '-'.
// Cada caractere tem 9 elementos (barra/espaço alternados): n = estreito, w = largo. Início e fim com '*'.
const PADROES = {
  0: 'nnnwwnwnn', 1: 'wnnwnnnnw', 2: 'nnwwnnnnw', 3: 'wnwwnnnnn', 4: 'nnnwwnnnw', 5: 'wnnwwnnnn', 6: 'nnwwwnnnn',
  7: 'nnnwnnwnw', 8: 'wnnwnnwnn', 9: 'nnwwnnwnn', A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw',
  E: 'wnnnwwnnn', F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn', K: 'wnnnnnnww',
  L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn', P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn',
  S: 'nnwnnnwwn', T: 'nnnnwnwwn', U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '*': 'nwnnwnwnn',
};
const ESTREITO = 2;
const LARGO = 5;

export function CodigoBarras({ valor, altura = 70 }) {
  const texto = `*${String(valor).toUpperCase()}*`;
  const barras = [];
  let x = 10;
  for (const ch of texto) {
    const padrao = PADROES[ch];
    if (!padrao) continue;
    [...padrao].forEach((e, i) => {
      const largura = e === 'w' ? LARGO : ESTREITO;
      if (i % 2 === 0) barras.push(<rect key={`${x}`} x={x} y={0} width={largura} height={altura} />);
      x += largura;
    });
    x += ESTREITO;
  }
  return (
    <svg viewBox={`0 0 ${x + 10} ${altura}`} width="100%" height={altura} role="img" aria-label={`Código de barras ${valor}`} preserveAspectRatio="none">
      <rect x="0" y="0" width={x + 10} height={altura} fill="#fff" />
      <g fill="#000">{barras}</g>
    </svg>
  );
}

// Etiqueta de volume pronta para imprimir (texto legível + código de barras).
function EtiquetaVolume({ etiqueta, conteiner }) {
  return (
    <div className="etiqueta-impressao">
      <div className="etiqueta-impressao__lpn">{etiqueta.etiqueta}</div>
      <CodigoBarras valor={etiqueta.etiqueta} altura={60} />
      <div className="etiqueta-impressao__info">
        <span>Lote: <b>{etiqueta.lote}</b></span>
        <span>Volumes: <b>{etiqueta.aguardaConferencia ? '______' : etiqueta.volumes}</b></span>
        <span>BL: <b>{etiqueta.houseBl}</b></span>
        <span>Regime: <b>{etiqueta.regime}</b></span>
        <span>Contêiner: <b>{conteiner}</b></span>
        <span>{new Date(etiqueta.geradaEm).toLocaleString('pt-BR')}</span>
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

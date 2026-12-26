// Mapa visto de cima: cada quadrinho é uma posição da prateleira, com a cor da situação.
import { useEffect, useMemo, useRef, useState } from 'react';
import { SITUACOES, situacaoDaColuna, slotDaColuna } from '../../utils/mapa.js';

const MARGEM = 14;
const PASSO_MIN = 8.5; // Abaixo disso o quadrinho fica pequeno demais: o mapa rola de lado.
const PASSO_TOQUE = 14;
const PASSO_MAX = 22;
const ALTURA = 24;
const RUA = 38;
const ENTRE = 22;

function useLargura(ref) {
  const [largura, setLargura] = useState(0);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setLargura(e.contentRect.width));
    o.observe(ref.current);
    return () => o.disconnect();
  }, [ref]);
  return largura;
}

// Lados do corredor em volta da rua. Do último corredor (em cima) para o primeiro (embaixo).
function linhas(corredores) {
  const saida = [];
  let y = MARGEM;
  for (const c of [...corredores].reverse()) {
    const lados = [...c.lados].reverse();
    lados.forEach((lado, i) => {
      saida.push({ tipo: 'lado', corredor: c, lado, y });
      y += ALTURA;
      if (i % 2 === 0) { saida.push({ tipo: 'rua', corredor: c, y: y + RUA / 2 + 5 }); y += RUA; } else if (i < lados.length - 1) y += ENTRE / 2;
    });
    y += ENTRE;
  }
  return { itens: saida, altura: y - ENTRE + MARGEM };
}

export function Mapa2D({ corredores, nivel, filtro, escolhido, achados, onEscolher }) {
  const caixa = useRef(null);
  const largura = useLargura(caixa);
  const { itens, altura } = useMemo(() => linhas(corredores), [corredores]);
  const colunas = Math.max(1, ...corredores.flatMap((c) => c.lados.map((l) => l.posicoes)));
  const toque = largura > 0 && largura < 640;
  const passo = Math.min(PASSO_MAX, Math.max(toque ? PASSO_TOQUE : PASSO_MIN, (largura - MARGEM * 2) / colunas));
  const total = passo * colunas + MARGEM * 2;
  const marcados = useMemo(() => new Set(achados.map((s) => s.endereco)), [achados]);

  // Traz a posição escolhida para a parte visível.
  useEffect(() => {
    const el = caixa.current;
    if (escolhido && el.scrollWidth > el.clientWidth) el.scrollTo({ left: escolhido.posicao * passo - el.clientWidth / 2, behavior: 'smooth' });
  }, [escolhido?.endereco, passo]);

  function tocar(e) {
    const alvo = e.target.closest('[data-l]');
    if (!alvo) return;
    const slot = slotDaColuna(itens[alvo.dataset.l].lado, Number(alvo.dataset.p), nivel);
    if (slot) onEscolher(slot);
  }
  // Setas andam de posição em posição, para quem usa só o teclado.
  function tecla(e) {
    const lados = itens.filter((i) => i.tipo === 'lado');
    const passoX = { ArrowLeft: -1, ArrowRight: 1 }[e.key] ?? 0;
    const passoY = { ArrowUp: -1, ArrowDown: 1 }[e.key] ?? 0;
    if (!passoX && !passoY) return;
    e.preventDefault();
    const onde = Math.max(0, lados.findIndex((i) => i.corredor.codigo === escolhido?.rua && i.lado.codigo === escolhido?.rack));
    const destino = lados[Math.min(lados.length - 1, Math.max(0, onde + passoY))].lado;
    const slot = slotDaColuna(destino, Math.min(destino.posicoes, Math.max(1, (escolhido?.posicao ?? 0) + passoX)), nivel);
    if (slot) onEscolher(slot);
  }

  const espaco = passo > 12 ? 2 : 1;
  return (
    <div className="mp2" ref={caixa}>
      {largura > 0 && (
        <svg width={Math.max(total, 1)} height={altura} role="application" tabIndex={0} aria-label="Mapa dos corredores visto de cima. Use as setas para andar pelas posições." onClick={tocar} onKeyDown={tecla}>
          {itens.map((i, l) => (i.tipo === 'rua'
            // No celular o mapa rola de lado: o nome se repete para aparecer sempre.
            ? <g key={l}>{(toque ? Array.from({ length: Math.ceil(total / largura) }, (_, n) => (n + 0.5) * largura) : [total / 2]).map((x) => <text key={x} x={x} y={i.y} textAnchor="middle" aria-hidden={x > largura}>{i.corredor.nome}</text>)}</g>
            : (
              <g key={l}>
                {Array.from({ length: i.lado.posicoes }, (_, n) => {
                  const p = n + 1;
                  const situacao = situacaoDaColuna(i.lado, p, nivel);
                  return <rect key={p} data-l={l} data-p={p} x={MARGEM + n * passo} y={i.y} width={passo - espaco} height={ALTURA} rx={passo > 12 ? 2 : 1.2} fill={SITUACOES[situacao].cor} opacity={filtro && filtro !== situacao ? 0.16 : 1} />;
                })}
              </g>
            )))}
          {itens.map((i, l) => i.tipo === 'lado' && [...i.lado.celulas.values()].filter((s) => marcados.has(s.endereco)).map((s) => (
            <rect key={`${l}-${s.endereco}`} className="mp2__achado" x={MARGEM + (s.posicao - 1) * passo - 1} y={i.y - 2} width={passo - espaco + 2} height={ALTURA + 4} rx="3" />
          )))}
          {itens.map((i, l) => i.tipo === 'lado' && escolhido && i.corredor.codigo === (escolhido.rua ?? escolhido.zona) && i.lado.codigo === escolhido.rack && (
            <rect key={l} className="mp2__escolhido" x={MARGEM + (escolhido.posicao - 1) * passo - 2} y={i.y - 3} width={passo - espaco + 4} height={ALTURA + 6} rx="3" />
          ))}
        </svg>
      )}
    </div>
  );
}

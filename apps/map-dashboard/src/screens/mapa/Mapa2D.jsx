// Mapa visto de cima: cada quadrinho é uma posição da prateleira, com a cor da situação.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { POSICOES_POR_VAO, SITUACOES, situacaoDaColuna, slotDaColuna } from '../../utils/mapa.js';

const MARGEM = 14;
const PASSO_MIN = 8.5; // Abaixo disso o quadrinho fica pequeno demais: o mapa rola de lado.
const PASSO_TOQUE = 14;
const PASSO_MAX = 34;
const ALTURA = 24;
const RUA = 38;
const ENTRE = 22;
const ZOOM_MAX = 6;
const PASSO_ZOOM = 1.5;
const ESTICAR_MAX = 2; // Com espaço sobrando na altura, as prateleiras ficam mais altas.
const ENCOLHER_MIN = 0.55; // No editor e na tela cheia, com muitos corredores, encolhem para todos caberem.
const PASSO_NUMERO = 22; // A partir desta largura cabe o número da posição.

const rolagem = () => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

function useTamanho(ref) {
  const [tamanho, setTamanho] = useState({ largura: 0, alturaTela: 0 });
  useEffect(() => {
    // Mede a caixa por fora: a barra de rolagem que aparece com o zoom não muda o tamanho do mapa.
    const o = new ResizeObserver(() => { const { width, height } = ref.current.getBoundingClientRect(); setTamanho({ largura: Math.floor(width), alturaTela: Math.floor(height) }); });
    o.observe(ref.current);
    return () => o.disconnect();
  }, [ref]);
  return tamanho;
}

// Lados do corredor em volta da rua. Do último corredor (em cima) para o primeiro (embaixo).
function linhas(corredores) {
  const saida = [];
  const faixas = [];
  let y = MARGEM;
  for (const c of [...corredores].reverse()) {
    const lados = [...c.lados].reverse();
    const inicio = y;
    lados.forEach((lado, i) => {
      saida.push({ tipo: 'lado', corredor: c, lado, y });
      y += ALTURA;
      if (i % 2 === 0) { saida.push({ tipo: 'rua', corredor: c, y: y + RUA / 2 + 5 }); y += RUA; } else if (i < lados.length - 1) y += ENTRE / 2;
    });
    faixas.push({ corredor: c, y: inicio, altura: y - inicio });
    y += ENTRE;
  }
  return { itens: saida, faixas, altura: y - ENTRE + MARGEM };
}

// Quanto o mapa cresce na altura para cada aumento na largura: a posição é estreita, então a largura ganha mais.
const crescer = (zoom) => 1 + (zoom - 1) * 0.35;

// `onCorredor`: no editor de layout o toque escolhe o corredor inteiro, e `destaque` lista os códigos em destaque.
const SEM_ACHADOS = [];
export function Mapa2D({ corredores, nivel = null, filtro = null, escolhido = null, achados = SEM_ACHADOS, onEscolher, destaque = SEM_ACHADOS, onCorredor, foco = 0 }) {
  const caixa = useRef(null);
  const { largura, alturaTela } = useTamanho(caixa);
  const [zoomPedido, setZoom] = useState(1);
  const ancora = useRef(null); // Ponto do mapa que fica parado na tela durante o zoom.
  const { itens, faixas, altura: alturaBase } = useMemo(() => linhas(corredores), [corredores]);
  const colunas = Math.max(1, ...corredores.flatMap((c) => c.lados.map((l) => l.posicoes)));
  const toque = largura > 0 && largura < 640;
  const base = Math.min(PASSO_MAX, Math.max(toque ? PASSO_TOQUE : PASSO_MIN, (largura - MARGEM * 2) / colunas));
  const zoomMin = Math.min(1, Math.max(0.1, (largura - MARGEM * 2) / (base * colunas))); // No celular, dá para afastar até ver o corredor inteiro.
  const zoom = Math.max(zoomPedido, zoomMin); // Ao girar o aparelho o mínimo muda.
  const passo = base * zoom;
  const esticar = Math.min(ESTICAR_MAX, Math.max(onCorredor || document.fullscreenElement ? ENCOLHER_MIN : 1, (alturaTela - 4) / alturaBase));
  const fatorY = esticar * (zoom < 1 ? 1 : crescer(zoom));
  const alturaCelula = ALTURA * fatorY;
  const total = passo * colunas + MARGEM * 2;
  const altura = alturaBase * fatorY;
  const marcados = useMemo(() => new Set(achados.map((s) => s.endereco)), [achados]);

  const mudarZoom = useCallback((fator, px, py) => {
    const el = caixa.current;
    const [x, y] = [px ?? el.clientWidth / 2, py ?? el.clientHeight / 2];
    setZoom((atual) => {
      const novo = Math.min(ZOOM_MAX, Math.max(zoomMin, Math.max(atual, zoomMin) * fator));
      ancora.current ??= { x, y, fx: (el.scrollLeft + x) / el.scrollWidth, fy: (el.scrollTop + y) / el.scrollHeight };
      return Math.abs(novo - 1) < 0.03 ? 1 : novo;
    });
  }, [zoomMin]);
  useLayoutEffect(() => {
    const el = caixa.current;
    const a = ancora.current;
    if (a) { el.scrollLeft = a.fx * el.scrollWidth - a.x; el.scrollTop = a.fy * el.scrollHeight - a.y; }
    ancora.current = null;
  }, [zoom]);

  // Roda do mouse e dois dedos dão zoom; com o mapa ampliado, arrastar com o mouse anda por ele.
  const arrastou = useRef(false);
  const distancia = useRef(0); // Entre os dois dedos. Fica fora do efeito, que recomeça a cada mudança de zoom.
  useEffect(() => {
    const el = caixa.current;
    const local = (x, y) => { const r = el.getBoundingClientRect(); return [x - r.left, y - r.top]; };
    const rolar = (e) => {
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // Rolagem de lado continua normal.
      if (e.deltaY > 0 && zoom <= Math.min(1, zoomMin)) return; // Já está todo afastado: a página rola.
      // Sem zoom e com a tela rolada, a roda primeiro volta para cima. Só no topo ela aproxima.
      if (e.deltaY < 0 && zoom <= 1 && (el.scrollTop > 0 || window.scrollY > 0)) return;
      e.preventDefault();
      mudarZoom(Math.exp(-e.deltaY * 0.0022), ...local(e.clientX, e.clientY));
    };
    const doisDedos = (e) => {
      if (e.touches.length !== 2) { distancia.current = 0; return; }
      const [a, b] = e.touches;
      const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      e.preventDefault();
      if (distancia.current) mudarZoom(d / distancia.current, ...local((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2));
      distancia.current = d;
    };
    let inicio = null;
    const descer = (e) => { arrastou.current = false; if (e.pointerType === 'mouse' && e.button === 0) inicio = { x: e.clientX, y: e.clientY, l: el.scrollLeft, t: el.scrollTop }; };
    const mover = (e) => {
      if (!inicio) return;
      const [dx, dy] = [e.clientX - inicio.x, e.clientY - inicio.y];
      if (Math.hypot(dx, dy) > 4) arrastou.current = true;
      if (arrastou.current) { el.scrollLeft = inicio.l - dx; el.scrollTop = inicio.t - dy; }
    };
    const soltar = () => { inicio = null; };
    el.addEventListener('wheel', rolar, { passive: false });
    el.addEventListener('touchstart', doisDedos, { passive: false });
    el.addEventListener('touchmove', doisDedos, { passive: false });
    el.addEventListener('pointerdown', descer);
    window.addEventListener('pointermove', mover);
    window.addEventListener('pointerup', soltar);
    return () => {
      el.removeEventListener('wheel', rolar);
      el.removeEventListener('touchstart', doisDedos);
      el.removeEventListener('touchmove', doisDedos);
      el.removeEventListener('pointerdown', descer);
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', soltar);
    };
  }, [zoom, zoomMin, mudarZoom]);

  // Duas posições por vão: a folga maior separa um vão do outro.
  const espaco = passo > 12 ? 1 : 0.5;
  const entreVaos = Math.min(passo * 0.12, 4);
  const esquerda = (p) => MARGEM + (p - 1) * passo + espaco + ((p - 1) % POSICOES_POR_VAO === 0 ? entreVaos : 0);
  const larguraCelula = passo - espaco * 2 - entreVaos;

  // Traz a posição escolhida para a parte visível.
  const linhaEscolhida = itens.find((i) => i.tipo === 'lado' && i.corredor.codigo === (escolhido?.rua ?? escolhido?.zona) && i.lado.codigo === escolhido?.rack);
  useEffect(() => {
    const el = caixa.current;
    if (!linhaEscolhida) return;
    const [x, y] = [esquerda(escolhido.posicao), linhaEscolhida.y * fatorY];
    const fora = x < el.scrollLeft + 20 || x > el.scrollLeft + el.clientWidth - 40 || y < el.scrollTop || y + alturaCelula > el.scrollTop + el.clientHeight;
    if (fora) el.scrollTo({ left: x - el.clientWidth / 2, top: y - el.clientHeight / 2, behavior: rolagem() });
  }, [escolhido?.endereco, largura > 0, foco]);

  // No editor, o corredor escolhido ou novo também aparece sozinho.
  const faixaAtual = faixas.find((f) => f.corredor.codigo === destaque[0]);
  useEffect(() => {
    if (!faixaAtual || !alturaTela) return;
    const el = caixa.current;
    const [cima, baixo] = [faixaAtual.y * fatorY - 10, (faixaAtual.y + faixaAtual.altura) * fatorY + 10];
    if (cima < el.scrollTop || baixo > el.scrollTop + el.clientHeight) el.scrollTo({ top: cima, behavior: rolagem() });
  }, [faixaAtual?.corredor.codigo, alturaTela]);

  function tocar(e) {
    if (arrastou.current) return;
    if (onCorredor) { onCorredor(e.target.closest('[data-c]')?.dataset.c ?? null); return; }
    const alvo = e.target.closest('[data-l]');
    if (!alvo) return;
    const slot = slotDaColuna(itens[alvo.dataset.l].lado, Number(alvo.dataset.p), nivel);
    if (slot) onEscolher(slot);
  }
  // Setas andam de posição em posição, e + e − dão zoom, para quem usa só o teclado.
  function tecla(e) {
    if (['+', '=', '-'].includes(e.key)) { e.preventDefault(); mudarZoom(e.key === '-' ? 1 / PASSO_ZOOM : PASSO_ZOOM); return; }
    const lados = itens.filter((i) => i.tipo === 'lado');
    const passoX = { ArrowLeft: -1, ArrowRight: 1 }[e.key] ?? 0;
    const passoY = { ArrowUp: -1, ArrowDown: 1 }[e.key] ?? 0;
    if (!passoX && !passoY) return;
    e.preventDefault();
    if (onCorredor) {
      const codigos = faixas.map((f) => f.corredor.codigo);
      onCorredor(codigos[Math.min(codigos.length - 1, Math.max(0, codigos.indexOf(destaque[0]) + (passoY || passoX)))]);
      return;
    }
    const onde = Math.max(0, lados.indexOf(linhaEscolhida));
    const destino = lados[Math.min(lados.length - 1, Math.max(0, onde + passoY))].lado;
    const slot = slotDaColuna(destino, Math.min(destino.posicoes, Math.max(1, (escolhido?.posicao ?? 0) + passoX)), nivel);
    if (slot) onEscolher(slot, true);
  }

  // Com o mapa maior que a tela, o nome do corredor se repete para aparecer sempre.
  const nomes = largura > 0 && total > largura + 1 ? Array.from({ length: Math.ceil(total / largura) }, (_, n) => (n + 0.5) * largura).filter((x) => x < total) : [total / 2];
  const contorno = (chave, classe, p, y, sobra) => <rect key={chave} className={classe} x={esquerda(p) - sobra} y={y - sobra - 1} width={larguraCelula + sobra * 2} height={alturaCelula + sobra * 2 + 2} rx="3" />;
  return (
    <div className="mp__vista">
      <div className={`mp2${zoom > 1 ? ' mp2--zoom' : ''}`} ref={caixa} style={{ '--altura': `${alturaBase + 14}px` }}>
        {largura > 0 && (
          <svg width={Math.max(total, 1)} height={altura} role="application" tabIndex={0} aria-label={`Mapa dos corredores visto de cima. Use as setas para andar pelos ${onCorredor ? 'corredores' : 'lugares'}, e mais e menos para dar zoom.`} onClick={tocar} onKeyDown={tecla}>
            {onCorredor && faixas.map((f) => <rect key={f.corredor.codigo} data-c={f.corredor.codigo} className={`mp2__faixa${destaque.includes(f.corredor.codigo) ? ' mp2__faixa--atual' : ''}`} x="4" y={f.y * fatorY - 7} width={Math.max(0, total - 8)} height={f.altura * fatorY + 14} rx="10" />)}
            {itens.map((i, l) => (i.tipo === 'rua'
              ? <g key={l} data-c={i.corredor.codigo}>{nomes.map((x, n) => <text key={x} x={x} y={(i.y - 5) * fatorY + 5} textAnchor="middle" aria-hidden={n > 0}>{i.corredor.nome}</text>)}</g>
              : (
                <g key={l} data-c={i.corredor.codigo}>
                  {Array.from({ length: i.lado.posicoes }, (_, n) => {
                    const situacao = situacaoDaColuna(i.lado, n + 1, nivel);
                    return <rect key={n} data-l={l} data-p={n + 1} x={esquerda(n + 1)} y={i.y * fatorY} width={larguraCelula} height={alturaCelula} rx={passo > 12 ? 2 : 1.2} fill={SITUACOES[situacao].cor} opacity={filtro && filtro !== situacao ? 0.16 : 1} />;
                  })}
                  {passo >= PASSO_NUMERO && Array.from({ length: i.lado.posicoes }, (_, n) => <text key={n} className="mp2__numero" x={esquerda(n + 1) + larguraCelula / 2} y={i.y * fatorY + alturaCelula / 2 + 4} textAnchor="middle" aria-hidden="true" style={{ fill: SITUACOES[situacaoDaColuna(i.lado, n + 1, nivel)].texto }}>{String(n + 1).padStart(2, '0')}</text>)}
                </g>
              )))}
            {itens.map((i, l) => i.tipo === 'lado' && [...i.lado.celulas.values()].filter((s) => marcados.has(s.endereco)).map((s) => contorno(`${l}-${s.endereco}`, 'mp2__achado', s.posicao, i.y * fatorY, 1)))}
            {linhaEscolhida && contorno('escolhido', 'mp2__escolhido', escolhido.posicao, linhaEscolhida.y * fatorY, 2)}
          </svg>
        )}
      </div>
      {largura > 0 && zoom > zoomMin * 1.05 && <button type="button" className="mp__inteiro" onClick={() => setZoom(zoomMin)}>Ver tudo</button>}
    </div>
  );
}

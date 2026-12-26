// geo.js: geometria do editor de layout (função pura, sem DOM).
// Unidades: metros e graus. Eixo Y para cima (norte), X para a direita (leste).
// Prateleira: retângulo com origem (x, y) no canto inferior esquerdo local, girado de `rotacao` graus.
// Rua: segmento (x1,y1)-(x2,y2) com `largura`. Prateleira encostada guarda a rua, o lado e o deslocamento ao longo dela.

export const ATTACH_DISTANCE_M = 4;

const toRad = (deg) => (deg * Math.PI) / 180;

export function normalizeAngle(deg) {
  return ((deg % 360) + 360) % 360;
}

export function snap(value, step) {
  return step > 0 ? Math.round(value / step) * step : value;
}

// Gira o ponto local (lx, ly) pelo ângulo em graus e devolve a posição no mapa.
export function rotatePoint(lx, ly, deg) {
  const r = toRad(deg);
  return [lx * Math.cos(r) - ly * Math.sin(r), lx * Math.sin(r) + ly * Math.cos(r)];
}

export function shelfLength(shelf) {
  return shelf.posicoes * shelf.larguraPosicao;
}

export function shelfCorners(shelf) {
  const length = shelfLength(shelf);
  const depth = shelf.profundidade;
  const local = [[0, 0], [length, 0], [length, depth], [0, depth]];
  return local.map(([lx, ly]) => {
    const [dx, dy] = rotatePoint(lx, ly, shelf.rotacao);
    return [shelf.x + dx, shelf.y + dy];
  });
}

export function shelfCenter(shelf) {
  const [dx, dy] = rotatePoint(shelfLength(shelf) / 2, shelf.profundidade / 2, shelf.rotacao);
  return [shelf.x + dx, shelf.y + dy];
}

// Direção unitária da rua (de p1 para p2) e comprimento.
export function streetAxis(rua) {
  const dx = rua.x2 - rua.x1;
  const dy = rua.y2 - rua.y1;
  const len = Math.hypot(dx, dy);
  return { ux: dx / len, uy: dy / len, len };
}

// Ponto da rua na posição `s` metros a partir de p1.
function streetPoint(rua, axis, s) {
  return [rua.x1 + axis.ux * s, rua.y1 + axis.uy * s];
}

// Encontra a rua mais próxima do centro da prateleira, se o centro estiver perto e dentro do trecho.
export function nearestStreetFor(shelf, ruas) {
  const [cx, cy] = shelfCenter(shelf);
  let best = null;
  for (const rua of ruas) {
    const axis = streetAxis(rua);
    const s = (cx - rua.x1) * axis.ux + (cy - rua.y1) * axis.uy;
    if (s < 0 || s > axis.len) continue;
    const [px, py] = streetPoint(rua, axis, s);
    const dist = Math.hypot(cx - px, cy - py);
    if (dist > ATTACH_DISTANCE_M) continue;
    // Lado: produto escalar com a normal à esquerda do sentido da rua (-uy, ux).
    const side = -(cx - px) * axis.uy + (cy - py) * axis.ux;
    if (!best || dist < best.dist) best = { rua, dist, s, side };
  }
  return best;
}

// Posiciona a prateleira encostada na rua, com a face mais próxima no limite da rua,
// paralela ao eixo e do lado indicado. Lado esquerdo: o do sentido p1 -> p2.
export function placeAlongStreet(shelf, rua, lado, deslocamento) {
  const axis = streetAxis(rua);
  const length = shelfLength(shelf);
  const half = rua.largura / 2;
  const normal = [-axis.uy, axis.ux];
  if (lado === 'esquerda') {
    const [px, py] = streetPoint(rua, axis, deslocamento - length / 2);
    return { ...shelf, x: px + normal[0] * half, y: py + normal[1] * half,
      rotacao: normalizeAngle(Math.atan2(axis.uy, axis.ux) * 180 / Math.PI),
      ruaId: rua.id, lado, deslocamento };
  }
  const [px, py] = streetPoint(rua, axis, deslocamento + length / 2);
  return { ...shelf, x: px - normal[0] * half, y: py - normal[1] * half,
    rotacao: normalizeAngle(Math.atan2(axis.uy, axis.ux) * 180 / Math.PI + 180),
    ruaId: rua.id, lado, deslocamento };
}

// Recalcula a posição de uma prateleira encostada, depois que a rua mudou.
export function realignShelf(shelf, rua) {
  if (shelf.ruaId !== rua.id) return shelf;
  return placeAlongStreet(shelf, rua, shelf.lado, shelf.deslocamento);
}

// Encaixa a prateleira na rua mais próxima, se houver. Caso contrário, solta ela.
export function attachShelf(shelf, ruaOrRuas) {
  const ruas = Array.isArray(ruaOrRuas) ? ruaOrRuas : [ruaOrRuas];
  const near = nearestStreetFor(shelf, ruas);
  if (!near) {
    return { ...shelf, ruaId: null, lado: null, deslocamento: null };
  }
  const lado = near.side > 0 ? 'esquerda' : 'direita';
  return placeAlongStreet(shelf, near.rua, lado, near.s);
}

// Ponto (px, py) dentro da prateleira? Converte o ponto para o sistema local da prateleira.
export function pointInShelf(px, py, shelf) {
  const dx = px - shelf.x;
  const dy = py - shelf.y;
  const [lx, ly] = rotatePoint(dx, dy, -shelf.rotacao);
  return lx >= 0 && lx <= shelfLength(shelf) && ly >= 0 && ly <= shelf.profundidade;
}

// Distância do ponto ao eixo da rua (segmento p1-p2, limitado às extremidades).
export function distanceToStreet(px, py, rua) {
  const axis = streetAxis(rua);
  const s = Math.max(0, Math.min(axis.len, (px - rua.x1) * axis.ux + (py - rua.y1) * axis.uy));
  const [sx, sy] = streetPoint(rua, axis, s);
  return Math.hypot(px - sx, py - sy);
}

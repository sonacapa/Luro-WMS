// Geometria do editor: prateleiras, ruas e encaixe (módulo puro, sem DOM).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  attachShelf, distanceToStreet, normalizeAngle, pointInShelf, shelfCenter, shelfCorners, shelfLength, realignShelf, snap,
} from '../../public/layout-editor/js/geo.js';

const near = (actual, expected, tol = 1e-6) => {
  assert.ok(Math.abs(actual - expected) < tol, `esperado ${expected}, veio ${actual}`);
};
const nearPoint = ([ax, ay], [bx, by]) => { near(ax, bx); near(ay, by); };

const shelf = (overrides = {}) => ({
  id: 'P1', nome: 'A', x: 0, y: 0, rotacao: 0,
  posicoes: 3, niveis: 2, larguraPosicao: 2.7, profundidade: 1.2, alturaNivel: 1.8,
  ruaId: null, lado: null, deslocamento: null,
  ...overrides,
});

const street = (overrides = {}) => ({
  id: 'R1', nome: 'Rua 1', x1: 0, y1: 0, x2: 10, y2: 0, largura: 3, ...overrides,
});

test('ângulos ficam entre 0 e 360 graus', () => {
  assert.equal(normalizeAngle(-90), 270);
  assert.equal(normalizeAngle(450), 90);
  assert.equal(normalizeAngle(360), 0);
});

test('encaixe na grade: arredonda para o passo informado', () => {
  assert.equal(snap(1.26, 0.5), 1.5);
  assert.equal(snap(1.2, 0.5), 1);
  assert.equal(snap(1.26, 0), 1.26);
});

test('comprimento da prateleira é posições vezes largura da posição', () => {
  near(shelfLength(shelf()), 8.1);
});

test('cantos de prateleira sem rotação partem da origem', () => {
  const [c0, c1, c2, c3] = shelfCorners(shelf());
  nearPoint(c0, [0, 0]);
  nearPoint(c1, [8.1, 0]);
  nearPoint(c2, [8.1, 1.2]);
  nearPoint(c3, [0, 1.2]);
});

test('rotação de 90 graus gira a prateleira em torno da origem', () => {
  const [, c1] = shelfCorners(shelf({ rotacao: 90 }));
  nearPoint(c1, [0, 8.1]);
});

test('centro da prateleira fica no meio do retângulo', () => {
  nearPoint(shelfCenter(shelf()), [4.05, 0.6]);
});

test('prateleira perto de uma rua se encosta nela pelo lado esquerdo', () => {
  // Rua indo para leste; centro da prateleira acima da rua (lado esquerdo do sentido).
  const center = shelf({ x: 0.95, y: 1.5 });
  const attached = attachShelf(shelf({ x: 0.95, y: 1.5 }), street());

  assert.equal(attached.ruaId, 'R1');
  assert.equal(attached.lado, 'esquerda');
  assert.equal(attached.rotacao, 0);
  nearPoint(shelfCenter(attached), shelfCenter(center));
  nearPoint(shelfCorners(attached)[0], [0.95, 1.5]);
});

test('prateleira do outro lado da rua fica do lado direito e de frente para a rua', () => {
  const attached = attachShelf(shelf({ x: 0.95, y: -2.7 }), street());

  assert.equal(attached.lado, 'direita');
  assert.equal(attached.rotacao, 180);
  // A face mais próxima da rua fica a 1,5 m do eixo (metade da largura da rua), do lado de baixo.
  const ys = shelfCorners(attached).map(([, y]) => y);
  near(Math.max(...ys), -1.5);
});

test('prateleira longe da rua não se encosta', () => {
  const far = attachShelf(shelf({ x: 0, y: 20 }), street());
  assert.equal(far.ruaId, null);
  assert.equal(far.lado, null);
});

test('prateleira fora do trecho da rua não se encosta', () => {
  const beyondEnd = attachShelf(shelf({ x: 20, y: 1.5 }), street());
  assert.equal(beyondEnd.ruaId, null);
});

test('ao mover a rua, a prateleira encostada acompanha o novo traçado', () => {
  const attached = attachShelf(shelf({ x: 0.95, y: 1.5 }), street());
  const movedStreet = street({ y1: 10, y2: 10 });

  const realigned = realignShelf(attached, movedStreet);

  near(shelfCenter(realigned)[1], 10 + 1.5 + 0.6);
  assert.equal(realigned.lado, 'esquerda');
});

test('clique dentro da prateleira é reconhecido, também quando girada', () => {
  const rotated = shelf({ x: 0, y: 0, rotacao: 90 });
  assert.equal(pointInShelf(-0.6, 4, rotated), true);
  assert.equal(pointInShelf(4, 0.5, rotated), false);
});

test('clique perto do eixo da rua conta como acerto, longe não', () => {
  assert.ok(distanceToStreet(5, 0.2, street()) < 0.5);
  assert.ok(distanceToStreet(5, 4, street()) > 3);
  // Fora do trecho: a distância é até a extremidade.
  assert.ok(Math.abs(distanceToStreet(13, 0, street()) - 3) < 1e-9);
});

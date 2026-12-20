// Geometria do layout no painel (espelha as regras do banco, spec seção 9.4 e R-08).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isOnGrid, layoutBounds, positionLabels, racksOverlap, rackBox,
} from '../src/layout/geometry.js';

const rack = (overrides) => ({
  posX: 0, posY: 0, widthM: 6, depthM: 1.2, rotationDeg: 0, ...overrides,
});

test('rotação de 90 graus troca largura e profundidade', () => {
  assert.deepEqual(rackBox(rack({ posX: 1, posY: 2, rotationDeg: 90 })), [1, 2, 2.2, 8]);
  assert.deepEqual(rackBox(rack({ posX: 1, posY: 2, rotationDeg: 270 })), [1, 2, 2.2, 8]);
});

test('rotação de 180 graus não troca as dimensões', () => {
  assert.deepEqual(rackBox(rack({ rotationDeg: 180 })), [0, 0, 6, 1.2]);
});

test('racks que se cruzam se sobrepõem, racks encostados não', () => {
  assert.equal(racksOverlap(rack({ posX: 0 }), rack({ posX: 5 })), true);
  assert.equal(racksOverlap(rack({ posX: 0 }), rack({ posX: 6 })), false);
});

test('rack girado cruza outro quando a rotação é considerada', () => {
  const fixed = rack({ posX: 0, posY: 0 });
  const rotated = rack({ posX: 5.5, posY: -2, rotationDeg: 90 });
  assert.equal(racksOverlap(fixed, rotated), true);
});

test('grade de 0,5 m aceita múltiplos e recusa o resto', () => {
  assert.equal(isOnGrid(0), true);
  assert.equal(isOnGrid(2.5), true);
  assert.equal(isOnGrid(2.3), false);
});

test('endereços seguem o padrão do banco', () => {
  const labels = positionLabels({
    streetCode: 'RUA1', rackCode: 'R01', levelsCount: 2, positionsPerLevel: 2,
  });
  assert.equal(labels[0][0], 'RUA1-R01-N01-P01');
  assert.equal(labels[1][1], 'RUA1-R01-N02-P02');
});

test('enquadramento inclui todos os racks com margem', () => {
  const bounds = layoutBounds([rack({ posX: 0 }), rack({ posX: 10, posY: 5 })], 1);
  assert.deepEqual(bounds, { x: -1, y: -1, width: 18, height: 8.2 });
});

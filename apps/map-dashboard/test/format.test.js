// Formatação dos indicadores do TV (spec, seção 9.5).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatBusinessDate, formatDuration } from '../src/tv/format.js';

test('tempo em segundos vira hh:mm', () => {
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(1200), '00:20');
  assert.equal(formatDuration(3725), '01:02');
  assert.equal(formatDuration(37800), '10:30');
});

test('tempo negativo ou quebrado não quebra a tela', () => {
  assert.equal(formatDuration(-5), '00:00');
  assert.equal(formatDuration(59.6), '00:01');
});

test('data de negócio sai por extenso, sem depender do fuso', () => {
  assert.equal(formatBusinessDate('2026-12-20'), 'domingo, 20/12/2026');
});

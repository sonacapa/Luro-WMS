import assert from 'node:assert/strict';
import test from 'node:test';
import { montarPlanilha } from '../src/utils/planilha.js';
import { quandoCurto } from '../src/utils/quando.js';

const AGORA = new Date('2026-12-26T14:00:00Z');
test('data curta: hoje, ontem, este ano e outro ano, no horário de Brasília', () => {
  assert.equal(quandoCurto('2026-12-26T14:00:00Z', AGORA), 'Hoje, 11:00');
  assert.equal(quandoCurto('2026-12-26T02:00:00Z', AGORA), 'Ontem, 23:00');
  assert.equal(quandoCurto('2026-12-12T12:15:00Z', AGORA), '12/12, 09:15');
  assert.equal(quandoCurto('2025-12-12T12:15:00Z', AGORA), '12/12/2025, 09:15');
  assert.equal(quandoCurto(null, AGORA), 'Nunca');
});
test('planilha: aspas dobradas e texto que parece fórmula vira texto', () => {
  assert.equal(montarPlanilha([['a"b', '=1+1', null]]), '\uFEFF"a""b";"\'=1+1";""');
});

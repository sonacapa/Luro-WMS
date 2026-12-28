import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resumoPorLote, vagasDoCaminhao } from '../src/screens/coletor/caminhao.js';

const etiquetas = (lote, total, dentro, hora) => Array.from({ length: total }, (_, i) => ({ etiqueta: `${lote}${i}`, lote, coletada: i < dentro, coletadaEm: i < dentro ? `2026-12-27T${hora}:${String(i).padStart(2, '0')}:00Z` : null }));

test('o caminhão enche na ordem em que os lotes entram, com a última marcada', () => {
  const carga = [...etiquetas('B', 4, 1, '12'), ...etiquetas('A', 2, 2, '11'), ...etiquetas('C', 1, 0, '13')];
  assert.deepEqual(resumoPorLote(carga).map((l) => [l.lote, l.dentro, l.total, l.cor]), [['A', 2, 2, 0], ['B', 1, 4, 1], ['C', 0, 1, 2]]);
  const { vagas, porVaga } = vagasDoCaminhao(carga, 'B0');
  assert.equal(porVaga, 1);
  assert.deepEqual(vagas.map((v) => v.cor), [0, 0, 1, null, null, null, null]);
  assert.deepEqual(vagas.map((v) => v.agora).indexOf(true), 2);
});

test('carga grande: cada quadro vale mais de uma etiqueta e a última nunca some', () => {
  const { vagas, porVaga } = vagasDoCaminhao(etiquetas('A', 100, 50, '10'), 'A49');
  assert.equal(porVaga, 3);
  assert.equal(vagas.length, 34);
  assert.equal(vagas.filter((v) => v.cor !== null).length, 17);
  assert.equal(vagas.filter((v) => v.agora).length, 1);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { documentosPara, exigeDocumento, filtrar, textoDoPrazo } from '../src/utils/aduana.js';
import { SO_ADMIN, TIPOS_TRAVA } from '../src/utils/travas.js';

test('cada situação só oferece os documentos que servem', () => {
  assert.deepEqual(documentosPara('DESEMBARACADA').map(([v]) => v), ['DUIMP', 'DI', 'DSI', 'DUI']);
  assert.ok(documentosPara('TRANSITO_AUTORIZADO').some(([v]) => v === 'DTAS'));
  assert.ok(!documentosPara('TRANSITO_AUTORIZADO').some(([v]) => v === 'DI'));
  assert.equal(exigeDocumento('AGUARDANDO_DESPACHO'), false);
});
test('texto do prazo', () => {
  assert.deepEqual([{ dias: -1 }, { dias: 0 }, { dias: 1 }, { dias: 12 }, { falta: 'Informe a zona' }, null].map(textoDoPrazo), ['Venceu há 1 dia', 'Vence hoje', '1 dia', '12 dias', 'Informe a zona', null]);
});
test('filtros e busca', () => {
  const l = [{ lote: 'A1', vale: 'BLOQUEADA', situacao: 'DESEMBARACADA', regime: 'IMPORTACAO', numero: '26BR9' }, { lote: 'B2', vale: 'NAO_INFORMADA', situacao: null, regime: 'ENTREPOSTO', prazo: { dias: 3, nivel: 'urgente' } }];
  assert.deepEqual(['todas', 'bloqueadas', 'entreposto', 'prazo', 'sem', 'liberadas'].map((f) => filtrar(l, f).length), [2, 1, 1, 1, 1, 0]);
  assert.equal(filtrar(l, 'todas', '26br')[0].lote, 'A1');
});
test('as travas do terminal têm nome e são só do administrador', () => {
  for (const t of SO_ADMIN) assert.ok(TIPOS_TRAVA.some(([v]) => v === t));
});

// Modelo do layout: códigos das posições, lista de posições e importação/exportação.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  codeFromName, exportLayout, nextId, parseLayout, positionCode, shelfPositions, validateLayout,
} from '../../public/layout-editor/js/model.js';

const validLayout = () => ({
  versao: 1,
  ruas: [{ id: 'R1', nome: 'Rua 1', x1: 0, y1: 0, x2: 10, y2: 0, largura: 3 }],
  prateleiras: [{
    id: 'P1', nome: 'A', x: 0.95, y: 1.5, rotacao: 0, posicoes: 3, niveis: 2,
    larguraPosicao: 2.7, profundidade: 1.2, alturaNivel: 1.8,
    ruaId: 'R1', lado: 'esquerda', deslocamento: 5,
  }],
});

test('código da rua tira acento e espaço: "Rua 1" vira RUA1', () => {
  assert.equal(codeFromName('Rua 1'), 'RUA1');
  assert.equal(codeFromName('Corredor Açúcar'), 'CORREDORACUCAR');
});

test('endereço da posição segue o padrão RUA-PRATELEIRA-pp-Nll', () => {
  assert.equal(positionCode('Rua 1', 'A', 1, 1), 'RUA1-A-01-N01');
  assert.equal(positionCode('Rua 1', 'B', 12, 3), 'RUA1-B-12-N03');
});

test('prateleira sem rua usa SEM-RUA no endereço', () => {
  assert.equal(positionCode(null, 'C', 2, 1), 'SEMRUA-C-02-N01');
});

test('lista de posições tem uma linha por posição e nível', () => {
  const shelf = validLayout().prateleiras[0];
  const list = shelfPositions(shelf, validLayout().ruas[0]);
  assert.equal(list.length, 3 * 2);
  assert.equal(list[0].codigo, 'RUA1-A-01-N01');
  assert.equal(list.at(-1).codigo, 'RUA1-A-03-N02');
});

test('id novo não repete os existentes', () => {
  assert.equal(nextId('R', [{ id: 'R1' }, { id: 'R2' }]), 'R3');
  assert.equal(nextId('P', []), 'P1');
});

test('layout válido passa na validação', () => {
  assert.deepEqual(validateLayout(validLayout()), { ok: true, errors: [] });
});

test('prateleira com zero posições é recusada', () => {
  const data = validLayout();
  data.prateleiras[0].posicoes = 0;
  const result = validateLayout(data);
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /posições/);
});

test('prateleira presa a rua inexistente é recusada', () => {
  const data = validLayout();
  data.prateleiras[0].ruaId = 'R99';
  assert.equal(validateLayout(data).ok, false);
});

test('exportar e importar devolve o mesmo layout', () => {
  const data = validLayout();
  assert.deepEqual(parseLayout(exportLayout(data)), data);
});

test('arquivo que não é JSON é recusado com mensagem', () => {
  assert.throws(() => parseLayout('isto não é json'), /JSON/);
});

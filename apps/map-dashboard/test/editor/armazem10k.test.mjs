// Armazém de exemplo (apps/api/src/layout/exemplo.js): 8 prateleiras, 6 níveis, 104 posições.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shelfCorners } from '../../public/layout-editor/js/geo.js';
import { gerarArmazemExemplo, totalDePosicoes } from '../../../api/src/layout/exemplo.js';

const layout = gerarArmazemExemplo();

const caixa = (p) => {
  const cantos = shelfCorners(p);
  const xs = cantos.map(([x]) => x);
  const ys = cantos.map(([, y]) => y);
  return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
};

test('o armazém de exemplo tem 4.992 posições (8 prateleiras x 6 níveis x 104)', () => {
  assert.equal(totalDePosicoes(layout), 4992);
});

test('são 4 corredores e 8 prateleiras, duas por corredor', () => {
  assert.equal(layout.ruas.length, 4);
  assert.equal(layout.prateleiras.length, 8);
  for (const rua of layout.ruas) {
    assert.equal(layout.prateleiras.filter((p) => p.ruaId === rua.id).length, 2);
  }
});

test('nenhuma prateleira se sobrepõe a outra (encostar é permitido)', () => {
  const EPS = 1e-6;
  const caixas = layout.prateleiras.map(caixa);
  for (let i = 0; i < caixas.length; i += 1) {
    for (let j = i + 1; j < caixas.length; j += 1) {
      const a = caixas[i];
      const b = caixas[j];
      const cruza = b.x1 < a.x2 - EPS && a.x1 < b.x2 - EPS && b.y1 < a.y2 - EPS && a.y1 < b.y2 - EPS;
      assert.equal(cruza, false, `${layout.prateleiras[i].id} cruza ${layout.prateleiras[j].id}`);
    }
  }
});

test('prateleira da direita fica abaixo do corredor, e da esquerda acima', () => {
  const rua = layout.ruas[0];
  const a = layout.prateleiras.find((p) => p.ruaId === rua.id && p.nome === 'A');
  const b = layout.prateleiras.find((p) => p.ruaId === rua.id && p.nome === 'B');
  assert.equal(a.lado, 'direita');
  assert.equal(b.lado, 'esquerda');
  assert.ok(caixa(a).y2 <= rua.y1 - 1.7);
  assert.ok(caixa(b).y1 >= rua.y1 + 1.7);
});

test('nomes de prateleira são únicos: A a H', () => {
  assert.deepEqual(layout.prateleiras.map((p) => p.nome), ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
});

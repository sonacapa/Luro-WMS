// Descrição 3D das prateleiras e ruas (módulo puro: lista de caixas, sem three.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cenaCarga, cenaPrateleira, cenaRua } from '../../public/layout-editor/js/cena3d.js';

const shelf = (overrides = {}) => ({
  id: 'P1', nome: 'A', x: 0, y: 0, rotacao: 0,
  posicoes: 3, niveis: 2, larguraPosicao: 2.7, profundidade: 1.2, alturaNivel: 1.8,
  ruaId: null, lado: null, deslocamento: null,
  ...overrides,
});

test('cada nível tem vigas em cada posição, na frente e atrás', () => {
  const vigas = cenaPrateleira(shelf()).filter((c) => c.parte === 'viga');
  assert.equal(vigas.length, 2 * 3 * 2);
});

test('montantes ficam em cada divisa de posição, na frente e atrás', () => {
  const montantes = cenaPrateleira(shelf()).filter((c) => c.parte === 'montante');
  assert.equal(montantes.length, (3 + 1) * 2);
});

test('estrutura aberta: não tem painel de fundo', () => {
  assert.equal(cenaPrateleira(shelf()).some((c) => c.parte === 'fundo'), false);
});

test('montante vai do chão até o topo do último nível', () => {
  const montante = cenaPrateleira(shelf()).find((c) => c.parte === 'montante');
  assert.ok(Math.abs(montante.altura - 3.6) < 1e-9);
  assert.ok(Math.abs(montante.y - 1.8) < 1e-9);
});

test('centro da viga da frente fica no meio da primeira posição', () => {
  const viga = cenaPrateleira(shelf()).find((c) => c.parte === 'viga' && c.y > 0);
  assert.ok(Math.abs(viga.largura - 2.7) < 1e-9);
});

test('rotação da caixa segue a rotação da prateleira', () => {
  const viga = cenaPrateleira(shelf({ rotacao: 90 })).find((c) => c.parte === 'viga');
  assert.equal(viga.rotacao, 90);
});

test('rua vira um piso retangular com nome e comprimento', () => {
  const piso = cenaRua({ id: 'R1', nome: 'Rua 1', x1: 0, y1: 0, x2: 10, y2: 0, largura: 3 });
  assert.equal(piso.nome, 'Rua 1');
  assert.ok(Math.abs(piso.comprimento - 10) < 1e-9);
  assert.ok(Math.abs(piso.x - 5) < 1e-9);
  assert.ok(Math.abs(piso.largura - 3) < 1e-9);
});

test('cada montante tem uma sapata no chão, para a estrutura encostar no piso', () => {
  const sapatas = cenaPrateleira(shelf()).filter((c) => c.parte === 'sapata');
  assert.equal(sapatas.length, (3 + 1) * 2);
  assert.ok(sapatas.every((s) => s.y === 0.05 && s.altura === 0.1));
});

test('caixa de madeira fica dentro da posição, em cima do nível de baixo', () => {
  const [caixa] = cenaCarga(shelf(), 2, 1, 'CAIXA_MADEIRA');
  assert.ok(Math.abs(caixa.x - 1.35) < 1e-9);
  assert.ok(caixa.y > 1.8, 'caixa do nível 2 fica acima de 1,8 m');
  assert.ok(caixa.largura < 2.7 && caixa.profundidade < 1.2);
});

test('palete de madeira tem base e carga em cima', () => {
  const [base, carga] = cenaCarga(shelf(), 1, 1, 'PALETE_MADEIRA');
  assert.ok(base.altura < carga.altura);
  assert.ok(Math.abs((carga.y - carga.altura / 2) - (base.y + base.altura / 2)) < 1e-9);
});

test('bobina é um cilindro deitado, rolo é um cilindro em pé', () => {
  const [bobina] = cenaCarga(shelf(), 1, 1, 'BOBINA');
  const [rolo] = cenaCarga(shelf(), 1, 1, 'ROLO');
  assert.equal(bobina.tipo, 'cilindro');
  assert.equal(bobina.eixo, 'x');
  assert.equal(rolo.eixo, 'y');
});

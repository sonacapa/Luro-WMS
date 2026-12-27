import assert from 'node:assert/strict';
import test from 'node:test';
import { MEDIDAS, adicionarCorredor, adicionarVarios, contarMudancas, corredoresDoLayout, corredoresParaOMapa, minimoDoCorredor, mudarCorredor, problemas, proximasPrateleiras, proximoNome, removerCorredor, repetirCorredor } from '../src/layout/plano.js';
import { shelfCorners } from '../src/layout/geo.js';
import { validateLayout } from '../src/layout/model.js';
import { gerarArmazemExemplo } from '../../api/src/layout/exemplo.js';

const BASE = { alfandegado: true, lados: 2, vaos: 10, niveis: 4 };
const area = (p) => { const c = shelfCorners(p); const xs = c.map((q) => q[0]); const ys = c.map((q) => q[1]); return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; };
const sobrepoem = (a, b) => { const [ax0, ax1, ay0, ay1] = area(a); const [bx0, bx1, by0, by1] = area(b); return ax0 < bx1 - 0.01 && bx0 < ax1 - 0.01 && ay0 < by1 - 0.01 && by0 < ay1 - 0.01; };
const semSobrepor = (l) => l.prateleiras.every((p, i) => l.prateleiras.slice(i + 1).every((q) => !sobrepoem(p, q)));

test('do zero: três corredores com nomes em sequência, zona e 2 posições por vão', () => {
  const l = adicionarVarios(null, { ...BASE, quantos: 3 });
  assert.deepEqual(corredoresDoLayout(l).map((c) => [c.nome, c.nomes.join(''), c.vaos, c.posicoes, c.total, c.alfandegado]), [['Corredor 01', 'AB', 10, 20, 160, true], ['Corredor 02', 'CD', 10, 20, 160, true], ['Corredor 03', 'EF', 10, 20, 160, true]]);
  assert.equal(l.zonas.length, 1);
  assert.equal(validateLayout(l).ok, true);
  assert.ok(semSobrepor(l));
  assert.deepEqual(problemas(l), []);
});
test('ao lado do armazém que já existe, sem encostar em ninguém, e P01 na entrada dos dois lados', () => {
  const l = adicionarVarios(gerarArmazemExemplo(), { ...BASE, alfandegado: false, quantos: 2 });
  assert.deepEqual(corredoresDoLayout(l).slice(4).map((c) => [c.nome, c.nomes.join('')]), [['Corredor 05', 'IJ'], ['Corredor 06', 'KL']]);
  assert.equal(l.zonas.length, 2);
  assert.ok(semSobrepor(l));
  const [i, j] = l.prateleiras.slice(8);
  assert.deepEqual([i.x, i.rotacao], [j.x, j.rotacao]);
});
test('repetir usa as mesmas medidas; excluir leva as prateleiras junto', () => {
  const base = gerarArmazemExemplo();
  const l = repetirCorredor(base, 'R1');
  const novo = corredoresDoLayout(l).at(-1);
  assert.deepEqual([novo.vaos, novo.niveis, novo.alfandegado, novo.prateleiras[0].larguraPosicao], [52, 6, true, 2.7]);
  const sem = removerCorredor(l, novo.id);
  assert.equal(contarMudancas(base, l), 1);
  assert.equal(contarMudancas(base, sem), 0);
});
test('mudar vãos e níveis vale para os dois lados e continua sem sobrepor', () => {
  const l = mudarCorredor(gerarArmazemExemplo(), 'R2', { vaos: 5, niveis: 3, alfandegado: false, nome: 'Rua do fundo' });
  const c = corredoresDoLayout(l)[1];
  assert.deepEqual([c.nome, c.alfandegado, c.vaos, c.niveis, c.total], ['Rua do fundo', false, 5, 3, 60]);
  assert.ok(semSobrepor(l));
});
test('nomes: segue o último número; prateleira passa de Z para AA e pula as que o banco já tem', () => {
  assert.equal(proximoNome({ ruas: [{ nome: 'Rua 9' }] }), 'Rua 10');
  const cheio = { prateleiras: [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((nome) => ({ nome })) };
  assert.deepEqual(proximasPrateleiras(cheio, 2, ['AA']), ['AB', 'AC']);
});
test('problemas: nome repetido e corredor sem zona', () => {
  let l = adicionarCorredor(null, { ...BASE, nome: 'Corredor 1' });
  l = adicionarCorredor(l, { ...BASE, nome: 'corredor 1', nomes: ['A', 'Z'] });
  l.ruas[1].zona = undefined;
  assert.deepEqual(problemas(l), ['O nome corredor 1 está repetido em corredor.', 'O nome A está repetido em prateleira.', 'Diga se o corredor 1 é alfandegado.']);
});
test('vários corredores seguem o nome escrito', () => {
  const nomes = (nome) => adicionarVarios(null, { ...BASE, nome, quantos: 3 }).ruas.map((r) => r.nome);
  assert.deepEqual(nomes('Câmara 1'), ['Câmara 1', 'Câmara 2', 'Câmara 3']);
  assert.deepEqual(nomes('Câmara fria'), ['Câmara fria', 'Câmara fria 2', 'Câmara fria 3']);
  assert.deepEqual(nomes('Rua 09'), ['Rua 09', 'Rua 10', 'Rua 11']);
  assert.equal(nomes('10000000000000000').length, 3, 'código bipado por engano não trava');
});
test('repetir segue o nome do corredor repetido', () => {
  const l = adicionarVarios(gerarArmazemExemplo(), { ...BASE, nome: 'Câmara 1', quantos: 1 });
  assert.equal(repetirCorredor(l, l.ruas.at(-1).id).ruas.at(-1).nome, 'Câmara 2');
  assert.equal(repetirCorredor(l, 'R1').ruas.at(-1).nome, 'Corredor 05');
});
test('arquivo estragado não derruba o editor', () => {
  const bom = adicionarCorredor(null, BASE);
  const sem = structuredClone(bom); delete sem.prateleiras[0].alturaNivel;
  for (const ruim of [sem, { ...bom, zonas: 'x' }, { ...bom, prateleiras: [null] }]) assert.equal(validateLayout(ruim).ok, false);
});
test('corredor com carga diminui só até a última posição ocupada', () => {
  const slots = [{ rua: 'C1', posicao: 7, nivel: 2, lpn: 'L' }, { rua: 'C1', posicao: 20, nivel: 6, lpn: null }, { rua: 'C2', posicao: 30, nivel: 5, lpn: 'M' }];
  assert.deepEqual(minimoDoCorredor('C1', slots), { vaos: 4, niveis: 2 });
  assert.deepEqual(minimoDoCorredor('C9', slots), { vaos: 1, niveis: 1 });
});
test('no mapa: posição com carga mantém a carga, e a nova aparece livre', () => {
  const l = adicionarCorredor(null, { ...BASE, vaos: 1, niveis: 1, medidas: MEDIDAS });
  const [c] = corredoresParaOMapa(l, [{ rua: 'CORREDOR01', rack: 'A', nivel: 1, posicao: 2, lpn: 'L1', endereco: 'x' }]);
  assert.deepEqual(c.lados.map((x) => [...x.celulas.values()].map((s) => s.lpn)), [[null, 'L1'], [null, null]]);
});

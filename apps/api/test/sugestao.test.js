// Sugestão de posição: o lote fica junto, nunca em cima de carga, e dois coletores não recebem o mesmo lugar.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { distancia, escolher as escolherTudo, planejar } from '../src/coletor/sugestao.js';

const escolher = (x) => escolherTudo(x).lugar;

// Duas ruas com dois lados, `posicoes` vãos e 4 níveis.
function armazem(posicoes = 20) {
  const slots = [];
  for (const [r, rua] of ['RUA1', 'RUA2'].entries()) for (const lado of ['A', 'B']) for (let p = 1; p <= posicoes; p += 1) for (let n = 1; n <= 4; n += 1) {
    const lugar = `${rua}-${lado}-N0${n}-P${String(p).padStart(2, '0')}`;
    slots.push({ lugar, endereco: lugar, rua, rack: `${rua}${lado}`, nivel: n, metro: (p - 1) * 2.7, ruaX: 0, ruaY: r * 6, alfandegada: rua === 'RUA1' });
  }
  return slots;
}
const lote = (codigo, n, alfandegada = false) => Array.from({ length: n }, (_, i) => ({ etiqueta: `${codigo}-${String(i).padStart(2, '0')}`, lote: codigo, alfandegada }));
const espalhamento = (posicoes) => Math.max(...posicoes.flatMap((a) => posicoes.map((b) => distancia(a, b))));

describe('sugestão de posição', () => {
  test('lote de 10 etiquetas fica todo junto e em posições diferentes', () => {
    const plano = planejar({ livres: armazem(), esperando: lote('L1', 10), guardadas: new Map() });
    assert.equal(new Set(plano.values()).size, 10);
    assert.equal(new Set([...plano.values()].map((s) => s.rua)).size, 1);
    assert.ok(espalhamento([...plano.values()]) <= 12, String(espalhamento([...plano.values()])));
  });

  test('com vagas espalhadas, o lote vai para onde há um conjunto de vagas juntas', () => {
    const todas = armazem(40);
    const juntas = todas.filter((s) => s.rack === 'RUA2B' && s.metro >= 54 && s.metro < 64);
    const soltas = todas.filter((s, i) => i % 9 === 0 && !juntas.includes(s));
    const plano = planejar({ livres: [...soltas, ...juntas], esperando: lote('L1', 10), guardadas: new Map() });
    assert.ok([...plano.values()].every((s) => juntas.includes(s)));
  });

  test('lote maior que qualquer quadra ainda recebe lugar para todas as etiquetas', () => {
    const plano = planejar({ livres: armazem(3), esperando: lote('L1', 30), guardadas: new Map() });
    assert.equal(new Set(plano.values()).size, 30);
  });

  test('lote novo procura um trecho onde cabe inteiro, e não a primeira vaga solta', () => {
    const todas = armazem();
    const livres = todas.filter((s) => s.lugar === 'RUA1-A-N01-P01' || (s.rua === 'RUA1' && s.metro >= 27 && s.metro <= 33));
    const primeira = planejar({ livres, esperando: lote('L1', 10), guardadas: new Map() }).get('L1-00');
    assert.ok(primeira.metro >= 27);
  });

  test('guardando uma por uma, em qualquer ordem, o lote continua junto', () => {
    let livres = armazem();
    let esperando = lote('L1', 10);
    const usadas = [];
    for (const i of [4, 9, 0, 7, 2, 1, 8, 3, 6, 5]) {
      const carga = { etiqueta: `L1-0${i}`, lote: 'L1' };
      const s = escolher({ livres, esperando, guardadas: new Map(usadas.length ? [['L1', usadas]] : []), carga });
      assert.ok(livres.includes(s));
      usadas.push(s); livres = livres.filter((x) => x !== s); esperando = esperando.filter((e) => e.etiqueta !== carga.etiqueta);
    }
    assert.ok(espalhamento(usadas) <= 14, String(espalhamento(usadas)));
  });

  test('etiqueta esquecida vai para perto das que já foram guardadas', () => {
    const todas = armazem();
    const guardadas = todas.filter((s) => s.rack === 'RUA2B' && s.metro > 26 && s.metro < 28);
    const s = escolher({ livres: todas.filter((x) => !guardadas.includes(x)), esperando: lote('L1', 1), guardadas: new Map([['L1', guardadas]]), carga: { etiqueta: 'L1-00', lote: 'L1' } });
    assert.equal(s.rack, 'RUA2B');
    assert.ok(Math.abs(s.metro - 27) <= 2.8);
  });

  test('duas pessoas com etiquetas diferentes recebem posições diferentes, também entre lotes', () => {
    const esperando = [...lote('L1', 5), ...lote('L2', 5), { etiqueta: 'SOLTA', lote: null, alfandegada: false }];
    const base = { livres: armazem(), esperando, guardadas: new Map() };
    const lugares = esperando.map((e) => escolher({ ...base, carga: e }).lugar);
    assert.equal(new Set(lugares).size, esperando.length);
  });

  test('transferir leva para onde está a maior parte do lote, sem contar o lugar de onde ela sai', () => {
    const todas = armazem();
    const longe = todas.find((s) => s.lugar === 'RUA1-A-N01-P01');
    const maioria = todas.filter((s) => s.rack === 'RUA2A' && s.metro > 40 && s.metro < 44);
    const guardadas = new Map([['L1', [longe, ...maioria]]]);
    const s = escolher({ livres: todas.filter((x) => x !== longe && !maioria.includes(x)), esperando: [], guardadas, carga: { etiqueta: 'X', lote: 'L1', posicao: longe } });
    assert.equal(s.rua, 'RUA2');
    assert.ok(s.metro > 35);
  });

  test('vaga encostada no lote, no mesmo nível, vem antes de subir para o meio dele', () => {
    const p = (posicao, nivel) => ({ lugar: `C1-A-N0${nivel}-P${String(posicao).padStart(2, '0')}`, endereco: `A-${posicao}-${nivel}`, rua: 'C1', rack: 'A', nivel, metro: (posicao - 1) * 2.7, ruaX: 0, ruaY: 0, alfandegada: true });
    const saida = p(2, 1);
    const guardadas = new Map([['L1', [saida, p(3, 1), p(4, 1), ...Array.from({ length: 12 }, (_, i) => p(8 + i, 1)), p(100, 1)]]]);
    const livres = [p(1, 1), p(5, 1), p(6, 1), p(7, 1), p(15, 3), p(10, 3), p(16, 5), p(101, 1)];
    const carga = { etiqueta: 'X', lote: 'L1', posicao: saida };
    const ordem = [];
    for (let i = 0; i < 4; i += 1) ordem.push(escolher({ livres, esperando: [], guardadas, carga, fora: ordem }).endereco);
    assert.deepEqual(ordem, ['A-7-1', 'A-5-1', 'A-6-1', 'A-1-1']);
  });

  test('transferir não perde a vaga ao lado do lote para um lote que ainda nem foi guardado', () => {
    const todas = armazem();
    const guardadas = todas.filter((s) => s.rack === 'RUA1A' && s.nivel === 1 && s.metro < 8);
    const vagas = todas.filter((s) => s.rack === 'RUA1A' && s.nivel === 1 && s.metro >= 8 && s.metro < 16);
    const carga = { etiqueta: 'X', lote: 'L1', posicao: guardadas[0] };
    const s = escolher({ livres: [...vagas, ...todas.filter((x) => x.rack === 'RUA2B' && x.nivel === 4)], esperando: lote('NOVO', 3), guardadas: new Map([['L1', guardadas]]), carga });
    assert.equal(s, vagas[0]);
  });

  test('pedir outra sugestão não repete a recusada nem tira o lugar de outra etiqueta', () => {
    const base = { livres: armazem(), esperando: lote('L1', 10), guardadas: new Map() };
    const plano = planejar(base);
    const carga = { etiqueta: 'L1-03', lote: 'L1' };
    const recusada = escolher({ ...base, carga });
    const outra = escolher({ ...base, carga, fora: [recusada.endereco] });
    assert.notEqual(outra.lugar, recusada.lugar);
    assert.ok(![...plano.values()].includes(outra));
    assert.ok(distancia(outra, recusada) <= 12);
  });

  test('carga alfandegada só recebe posição de área alfandegada; sem vaga, não inventa', () => {
    const livres = armazem().filter((s) => s.rua === 'RUA2');
    assert.equal(escolher({ livres, esperando: lote('D', 2, true), guardadas: new Map(), carga: { etiqueta: 'D-00', lote: 'D', alfandegada: true } }), null);
    assert.equal(escolher({ livres: [], esperando: [], guardadas: new Map(), carga: { etiqueta: 'Z', lote: null } }), null);
  });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { lugarEmLinha, mesmoLote, soEstas, montarCorredores, nomeDaRua, procurar, inicioDoGrupo, resumoDoMapa, resumoDoPlano, situacaoDaColuna, situacaoDe, slotDaColuna } from '../src/utils/mapa.js';

const slot = (rua, rack, nivel, posicao, extra = {}) => ({ zona: 'Z', rua, rack, nivel, posicao, endereco: `${rua}-${rack}-N0${nivel}-P0${posicao}`, codigoCurto: `${rack}-0${posicao}0${nivel}`, lpn: null, regime: null, agendamento: null, bloqueada: false, lote: null, placa: null, ...extra });
const DADOS = [
  slot('CORREDOR02', 'C', 1, 1), slot('CORREDOR01', 'B', 1, 1, { lpn: 'L000000001', regime: 'NACIONAL', lote: '271' }), slot('CORREDOR01', 'A', 1, 1, { lpn: 'L000000010', regime: 'DTA', lote: '2710' }),
  slot('CORREDOR01', 'A', 1, 2, { lpn: 'L3', regime: 'DTA', agendamento: 'V1', placa: 'EXA1A01' }), slot('CORREDOR01', 'A', 2, 1, { lpn: 'L4', agendamento: 'V1', bloqueada: true }), slot('CORREDOR01', 'A', 1, 3, { lpn: 'L5', regime: 'DTA' }),
];

test('situação: retida vence agendada, que vence DTA', () => {
  assert.deepEqual(DADOS.map(situacaoDe), ['livre', 'ocupada', 'dta', 'agendada', 'retida', 'dta']);
});
test('corredores e lados em ordem, com o tamanho de cada lado', () => {
  const c = montarCorredores(DADOS);
  assert.deepEqual(c.map((x) => [x.nome, x.lados.map((l) => `${l.codigo}${l.niveis}x${l.posicoes}`)]), [['Corredor 01', ['A2x3', 'B1x1']], ['Corredor 02', ['C1x1']]]);
});
test('coluna mostra o que mais importa e abre o nível que explica a cor', () => {
  const [a] = montarCorredores(DADOS)[0].lados;
  assert.equal(situacaoDaColuna(a, 1), 'retida');
  assert.equal(situacaoDaColuna(a, 1, 1), 'dta');
  assert.equal(slotDaColuna(a, 1).nivel, 2);
});
test('nomes e endereços em palavras', () => {
  assert.equal(nomeDaRua('RUA2'), 'Rua 2');
  assert.equal(lugarEmLinha('CORREDOR01-B-N04-P87'), 'Corredor 01, B, nível 4, P87');
  assert.equal(lugarEmLinha('PATIO'), 'PATIO');
});
test('procura: código exato vem antes de quem só começa igual', () => {
  assert.deepEqual(procurar(DADOS, '271').map((s) => s.lpn), ['L000000001']);
  assert.deepEqual(procurar(DADOS, 'exa-1a01').map((s) => s.lpn), ['L3']);
  assert.equal(procurar(DADOS, 'L').length, 0);
});
test('ocupação', () => assert.deepEqual(resumoDoMapa(DADOS), { total: 6, ocupadas: 5, porcento: 83 }));

test('avariada aparece antes de retida', () => {
  assert.equal(situacaoDe({ lpn: 'L1', bloqueada: true, avariada: true }), 'avariada');
});
test('acha as outras posições do mesmo lote, inclusive em posição com mais de uma etiqueta', () => {
  const s = [{ endereco: 'B1', lpn: 'L1', lote: 'X' }, { endereco: 'B3', lpn: 'L2', lote: 'Y', cargas: [{ lote: 'Y' }, { lote: 'X' }] }, { endereco: 'B4', lpn: 'L3', lote: 'Z' }, { endereco: 'B5', lpn: null, lote: null }, { endereco: 'B6', lpn: 'L6', lote: null }];
  assert.deepEqual(mesmoLote(s, s[0]).map((x) => x.endereco), ['B3']);
  assert.deepEqual(mesmoLote(s, s[4]), []);
  assert.deepEqual(mesmoLote(s, null), []);
});

test('só o lote: as outras posições ficam vazias no desenho, sem mexer nas originais', () => {
  const s = (posicao, lpn) => ({ endereco: `B${posicao}`, posicao, nivel: 1, lpn, avariada: true, bloqueada: true });
  const c = [{ codigo: 'C', lados: [{ codigo: 'A', celulas: new Map([['a', s(1, 'L1')], ['b', s(2, 'L2')]]) }] }];
  const [um, dois] = [...soEstas(c, [{ endereco: 'B1' }])[0].lados[0].celulas.values()];
  assert.equal(um.lpn, 'L1');
  assert.equal(situacaoDe(dois), 'livre');
  assert.equal(dois.foraDoLote, true);
  assert.equal(c[0].lados[0].celulas.get('b').lpn, 'L2');
});

test('plano do lote em poucas palavras, por quadra, e quantas ficaram sem lugar', () => {
  assert.deepEqual(resumoDoPlano(['CORREDOR02-D-N01-P61', 'CORREDOR02-D-N03-P59', 'CORREDOR02-D-N02-P100']), { quadras: ['Corredor 02, D, P59 a P100, níveis 1 a 3'], semLugar: 0 });
  assert.deepEqual(resumoDoPlano(['RUA1-A-N01-P01', 'RUA1-B-N01-P01'], 3), { quadras: ['Rua 1, A, P01, nível 1', 'Rua 1, B, P01, nível 1'], semLugar: 1 });
});

test('o desenho da prateleira começa onde o grupo do lote começa', () => {
  assert.equal(inicioDoGrupo('C2-D-N01-P13', ['C2-D-N03-P12', 'C2-D-N02-P13', 'C2-C-N01-P11']), 12);
  assert.equal(inicioDoGrupo('C2-D-N01-P13', ['C2-D-N03-P40']), null);
  assert.equal(inicioDoGrupo('HEAP', []), null);
});

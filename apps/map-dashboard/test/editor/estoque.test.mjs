// Ligação entre a planta do editor e a ocupação do banco (módulo puro).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  corDoRegime, indexarOcupacao, cargaDaPosicao, resumoOcupacao,
} from '../../public/layout-editor/js/estoque.js';

const rua = { id: 'R1', nome: 'Corredor 01' };
const shelf = { id: 'P1', nome: 'A', ruaId: 'R1', niveis: 2, posicoes: 3 };

const slots = [
  { rua: 'CORREDOR01', rack: 'A', nivel: 1, posicao: 2, endereco: 'CORREDOR01-A-N01-P02', lpn: 'LPN-1', regime: 'DTA', status: 'DISPONIVEL' },
  { rua: 'CORREDOR01', rack: 'A', nivel: 2, posicao: 2, endereco: 'CORREDOR01-A-N02-P02', lpn: null, regime: null, status: null },
  { rua: 'CORREDOR01', rack: 'A', nivel: 1, posicao: 3, endereco: 'CORREDOR01-A-N01-P03', lpn: 'LPN-2', regime: 'NACIONAL', status: 'DISPONIVEL' },
];

test('cores diferentes para carga alfandegada e nacional', () => {
  assert.notEqual(corDoRegime('DTA'), corDoRegime('NACIONAL'));
});

test('posição sem carga tem cor de vazio', () => {
  assert.equal(corDoRegime(null), null);
});

test('carga da posição é encontrada pelo nome da rua e da prateleira', () => {
  const indice = indexarOcupacao(slots);
  const carga = cargaDaPosicao(shelf, rua, 1, 2, indice);
  assert.equal(carga.lpn, 'LPN-1');
  assert.equal(carga.regime, 'DTA');
});

test('posição vazia devolve null em vez de carga', () => {
  const indice = indexarOcupacao(slots);
  assert.equal(cargaDaPosicao(shelf, rua, 2, 2, indice), null);
});

test('posição fora do banco devolve null', () => {
  const indice = indexarOcupacao(slots);
  assert.equal(cargaDaPosicao(shelf, rua, 1, 9, indice), null);
});

test('resumo conta posições ocupadas e livres', () => {
  const resumo = resumoOcupacao(slots);
  assert.equal(resumo.ocupadas, 2);
  assert.equal(resumo.total, 3);
});

import { agruparLotes, buscarCargas, resumoOcupacaoCompleto } from '../../public/layout-editor/js/estoque.js';

const cargas = [
  { endereco: 'R1-A-01-N01', lpn: 'LPN-1', lote: '271042', volumes: 12 },
  { endereco: 'R1-A-01-N02', lpn: 'LPN-2', lote: '271042', volumes: 8 },
  { endereco: 'R1-A-02-N01', lpn: 'LPN-3', lote: '271043', volumes: 3 },
  { endereco: 'R1-B-01-N01', lpn: 'LPN-4', lote: null, volumes: null },
];

test('agrupa as cargas por lote, somando volumes e contando posições', () => {
  const grupos = agruparLotes(cargas);
  const lote = grupos.find((g) => g.lote === '271042');
  assert.equal(lote.volumes, 20);
  assert.equal(lote.posicoes, 2);
  assert.deepEqual(lote.enderecos, ['R1-A-01-N01', 'R1-A-01-N02']);
});

test('carga sem lote aparece como "sem lote"', () => {
  assert.ok(agruparLotes(cargas).some((g) => g.lote === null));
});

test('busca acha por número do lote ou por endereço, sem diferenciar maiúsculas', () => {
  assert.equal(buscarCargas(cargas, '271042').length, 2);
  assert.equal(buscarCargas(cargas, 'r1-b').length, 1);
});

test('busca não acha por LPN', () => {
  assert.equal(buscarCargas(cargas, 'lpn-3').length, 0);
});

test('busca vazia não devolve nada', () => {
  assert.deepEqual(buscarCargas(cargas, '   '), []);
});

test('resumo de ocupação traz ocupadas, livres e percentual cheio', () => {
  const resumo = resumoOcupacaoCompleto(cargas.map((c) => ({ lpn: c.lpn })).concat([{ lpn: null }, { lpn: null }]));
  assert.equal(resumo.total, 6);
  assert.equal(resumo.ocupadas, 4);
  assert.equal(resumo.livres, 2);
  assert.equal(resumo.percentual, 67);
});

import { corDaCargaNoFiltro, corDoFiltro, esmaecerCor } from '../../public/layout-editor/js/estoque.js';

const nacionalCarga = { lpn: 'N', regime: 'NACIONAL', agendamento: null, statusAgendamento: null, bloqueada: false };

test('com filtro ativo, carga que bate mantém a cor da embalagem', () => {
  const dtaCarga = { lpn: 'L', regime: 'DTA', agendamento: null, statusAgendamento: null, bloqueada: false };
  assert.equal(corDaCargaNoFiltro('#c08a4b', dtaCarga, 'dta'), '#c08a4b');
});

test('carga que não bate fica mais clara, mas continua na cor da embalagem', () => {
  const nacionalCarga = { lpn: 'N', regime: 'NACIONAL', agendamento: null, statusAgendamento: null, bloqueada: false };
  const esmaecida = corDaCargaNoFiltro('#c08a4b', nacionalCarga, 'agendada');
  assert.notEqual(esmaecida, '#c08a4b');
  assert.equal(esmaecida.length, 7);
});

test('sem filtro, a cor é a da embalagem', () => {
  const nacionalCarga = { lpn: 'N', regime: 'NACIONAL', agendamento: null, statusAgendamento: null, bloqueada: false };
  assert.equal(corDaCargaNoFiltro('#8f9baa', nacionalCarga, 'todas'), '#8f9baa');
});

test('esmaecer mistura com branco e não muda o formato', () => {
  assert.equal(esmaecerCor('#000000', 0.5), '#808080');
  assert.equal(esmaecerCor('#ffffff', 0.7), '#ffffff');
});

import { rotuloPosicao } from '../../public/layout-editor/js/estoque.js';

test('código curto da posição: prateleira, posição com 2 dígitos e nível com 2 dígitos (P-2002)', () => {
  assert.equal(rotuloPosicao('P', 20, 2), 'P-2002');
  assert.equal(rotuloPosicao('A', 1, 1), 'A-0101');
});

test('posição acima de 99 continua sem ambiguidade (o nível são sempre os 2 últimos dígitos)', () => {
  assert.equal(rotuloPosicao('B', 100, 2), 'B-10002');
  assert.equal(rotuloPosicao('B', 10, 2), 'B-1002');
});

import { gerarCsv, escaparCampo } from '../../public/layout-editor/js/relatorio.js';

test('CSV usa ponto e vírgula, cabeçalho em português e BOM para o Excel', () => {
  const csv = gerarCsv([{ codigoCurto: 'A-2002', endereco: 'RUA1-A-N02-P20', lote: '271042', volumes: 20, lpn: 'LPN-1', bloqueada: false }]);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  const linhas = csv.slice(1).trim().split('\r\n');
  assert.equal(linhas[0].split(';')[0], 'Posição');
  assert.equal(linhas[1].split(';')[0], 'A-2002');
  assert.equal(linhas[0].split(';')[2], 'Etiqueta (LPN)');
  assert.equal(linhas[1].split(';')[2], 'LPN-1');
  assert.equal(linhas[1].split(';')[3], '271042');
});

test('campo com ponto e vírgula ou aspas é protegido', () => {
  assert.equal(escaparCampo('a;b'), '"a;b"');
  assert.equal(escaparCampo('diz "oi"'), '"diz ""oi"""');
  assert.equal(escaparCampo(null), '');
});

test('carga bloqueada aparece como sim no relatório', () => {
  const csv = gerarCsv([{ codigoCurto: 'B-0101', bloqueada: true }]);
  assert.ok(csv.trim().split('\r\n')[1].endsWith('sim'));
});

test('data do agendamento sai no relatório no formato brasileiro, não em ISO', () => {
  const csv = gerarCsv([{ codigoCurto: 'A-0101', agendaEm: '2026-12-20T20:51:47.582Z' }]);
  const coluna = csv.trim().split('\r\n')[1].split(';')[9];
  assert.match(coluna, /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
});

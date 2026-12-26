// Filtro do mapa: quais posições entram em cada categoria (módulo puro).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { casaFiltro, corDaSituacao, situacaoDaCarga } from '../../public/layout-editor/js/estoque.js';

const agendada = { lpn: 'L1', regime: 'NACIONAL', agendamento: 'AGD-1', statusAgendamento: 'AGENDADO', bloqueada: false };
const retida = { lpn: 'L2', regime: 'NACIONAL', agendamento: 'AGD-2', statusAgendamento: 'RETIDO_BLOQUEIO', bloqueada: false };
const bloqueada = { lpn: 'L3', regime: 'DTA', agendamento: null, statusAgendamento: null, bloqueada: true };
const dta = { lpn: 'L4', regime: 'DTA', agendamento: null, statusAgendamento: null, bloqueada: false };
const nacional = { lpn: 'L5', regime: 'NACIONAL', agendamento: null, statusAgendamento: null, bloqueada: false };

test('filtro "todas" casa qualquer posição com carga', () => {
  assert.equal(casaFiltro(nacional, 'todas'), true);
  assert.equal(casaFiltro(null, 'todas'), false);
});

test('filtro "agendada" casa só carga com agendamento', () => {
  assert.equal(casaFiltro(agendada, 'agendada'), true);
  assert.equal(casaFiltro(dta, 'agendada'), false);
});

test('filtro "retida" casa bloqueio ativo ou agendamento retido', () => {
  assert.equal(casaFiltro(retida, 'retida'), true);
  assert.equal(casaFiltro(bloqueada, 'retida'), true);
  assert.equal(casaFiltro(agendada, 'retida'), false);
});

test('filtros de regime separam DTA de nacional', () => {
  assert.equal(casaFiltro(dta, 'dta'), true);
  assert.equal(casaFiltro(nacional, 'dta'), false);
  assert.equal(casaFiltro(nacional, 'nacional'), true);
});

test('filtro "livre" casa só posição sem carga', () => {
  assert.equal(casaFiltro(null, 'livre'), true);
  assert.equal(casaFiltro(dta, 'livre'), false);
});

test('situação da carga: retida vence agendada, que vence DTA, com uma cor para cada', () => {
  const cargas = [retida, bloqueada, agendada, dta, nacional];
  assert.deepEqual(cargas.map(situacaoDaCarga), ['retida', 'retida', 'agendada', 'dta', 'ocupada']);
  assert.equal(new Set(cargas.map(corDaSituacao)).size, 4);
});

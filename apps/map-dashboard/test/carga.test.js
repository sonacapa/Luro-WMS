import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pareceEtiqueta, recusaDaCarga } from '../src/utils/carga.js';

const guardada = { status: 'DISPONIVEL', endereco: 'A-0101', travas: 0, aguarda: false, impedimento: null };
const solta = { ...guardada, status: 'DESOVA_PENDENTE', endereco: null };

test('armazenar aceita só carga sem posição; transferir aceita só carga guardada', () => {
  assert.equal(recusaDaCarga('ARMAZENAR', solta), null);
  assert.match(recusaDaCarga('ARMAZENAR', guardada), /já está em A-0101/);
  assert.equal(recusaDaCarga('TRANSFERIR', guardada), null);
  assert.match(recusaDaCarga('TRANSFERIR', solta), /Use Armazenar/);
});
test('etiqueta não conferida, carregada ou impedida não segue', () => {
  assert.match(recusaDaCarga('ARMAZENAR', { ...solta, aguarda: true }), /não foi conferida/);
  assert.match(recusaDaCarga('TRANSFERIR', { ...guardada, status: 'CARREGADA' }), /Carregada/);
  assert.equal(recusaDaCarga('TRANSFERIR', { ...guardada, travas: 1, impedimento: 'LPN bloqueado.' }), 'LPN bloqueado.');
});
test('avaria completa pode mudar de lugar, mas não pode ser separada', () => {
  assert.equal(recusaDaCarga('TRANSFERIR', { ...guardada, travas: 1 }), null);
  assert.match(recusaDaCarga('SEPARAR', { ...guardada, travas: 1, travaDeSaida: true }), /travada/);
  assert.equal(recusaDaCarga('SEPARAR', { ...guardada, travas: 1, travaDeSaida: false }), null, 'avariada pode ser separada');
});
test('reconhece etiqueta bipada no lugar da posição', () => {
  assert.equal(pareceEtiqueta('L000004479'), true);
  assert.equal(pareceEtiqueta('A-0102'), false);
});

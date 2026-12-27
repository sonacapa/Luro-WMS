import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ASSUNTOS } from '../../api/src/relatorios/assuntos.js';
import { NOMES, REGRAS, cabecalhos, mostrar } from '../src/utils/relatorio.js';

test('todo tipo e toda lista de nomes do servidor existem na tela', () => {
  for (const a of Object.values(ASSUNTOS)) for (const c of Object.values(a.colunas)) {
    assert.ok(REGRAS[c.tipo], c.nome);
    if (c.tipo === 'opcao') assert.ok(NOMES[c.nomes], c.nome);
  }
});
test('mostra cada tipo como a pessoa lê', () => {
  assert.equal(mostrar('DISPONIVEL', 'opcao', 'carga'), 'Disponível');
  assert.equal(mostrar('2026-12', 'quando'), '12/2026');
  assert.equal(mostrar('2026-12-27', 'dia'), '27/12/2026');
  assert.equal(mostrar('2026-12-28T01:30:00.000Z', 'quando'), '27/12/2026, 22:30');
  assert.equal(mostrar('2026-12', 'texto'), '2026-12');
  assert.deepEqual([mostrar(1234.5, 'numero'), mostrar(1234.5, 'numero', undefined, true), mostrar(0, 'numero'), mostrar(false, 'sim'), mostrar(null, 'sim')], ['1.234,5', '1234,5', '0', 'Não', '']);
  assert.equal(cabecalhos(['soma:v'], { colunas: [{ id: 'v', nome: 'Volumes' }] })[0].nome, 'Soma de volumes');
});

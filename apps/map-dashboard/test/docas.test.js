// Quadro das docas, menu por perfil, lista de separação e partes do vídeo: regras puras.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GRUPOS, abasDe, barraDo, gruposDo, podeAbrir } from '../src/navegacao.js';
import { blocosDoDia, docasLivres, faixaDeHoras, linhasDeDoca } from '../src/utils/docas.js';
import { PARTES, parteAtual, relogio } from '../src/utils/video.js';

const carga = (extra) => ({ agendamento: 'A', placa: 'ABC1D23', doca: 'D1', status: 'AGENDADO', agendadoPara: '2026-12-26T12:30:00Z', coletadas: 0, etiquetas: 3, ...extra });
const DIA = '2026-12-26';

test('bloco usa o horário de Brasília e o dia certo perto da meia-noite', () => {
  const [b] = blocosDoDia([carga()], [], DIA);
  assert.equal(b.inicio, 9.5);
  assert.equal(blocosDoDia([carga({ agendadoPara: '2026-12-27T01:00:00Z' })], [], DIA)[0].inicio, 22);
  assert.equal(blocosDoDia([carga({ agendadoPara: '2026-12-27T04:00:00Z' })], [], DIA).length, 0);
});

test('quem não compareceu sai do quadro e a desova entra com o contêiner', () => {
  const desova = { id: 'd', conteiner: 'TSTU1', doca: 'D2', previsto: '2026-12-26T13:00:00Z', status: 'LACRE_DIVERGENTE', lotes: 1 };
  const blocos = blocosDoDia([carga({ status: 'NO_SHOW' })], [desova], DIA);
  assert.deepEqual(blocos.map((b) => [b.titulo, b.tom, b.texto]), [['TSTU1', 'erro', 'Lacre não confere, 1 BL']]);
});

test('blocos que se cruzam vão para trilhas diferentes; o seguinte reaproveita a trilha livre', () => {
  const as = (h, id) => carga({ agendamento: id, agendadoPara: `2026-12-26T${h}:00Z` });
  const [linha] = linhasDeDoca(blocosDoDia([as('12:00', '1'), as('12:30', '2'), as('13:00', '3')], [], DIA), ['D1']);
  assert.deepEqual(linha.itens.map((i) => i.trilha), [0, 1, 0]);
  assert.equal(linha.trilhas, 2);
});

test('docas em ordem natural, vazias aparecem e "Sem doca" fica no fim', () => {
  const linhas = linhasDeDoca(blocosDoDia([carga({ doca: null })], [], DIA), ['DOCA-10', 'DOCA-2']);
  assert.deepEqual(linhas.map((l) => l.doca), ['DOCA-2', 'DOCA-10', 'Sem doca']);
});

test('faixa de horas cresce para caber o que está fora do expediente', () => {
  assert.deepEqual([faixaDeHoras([]).inicio, faixaDeHoras([]).fim], [8, 18]);
  const f = faixaDeHoras([{ inicio: 5.5, horas: 1 }, { inicio: 23, horas: 2 }]);
  assert.deepEqual([f.inicio, f.fim], [5, 24]);
});

test('doca com veículo dentro não é oferecida', () => {
  assert.deepEqual(docasLivres([carga({ status: 'EM_DOCA' }), carga({ status: 'AGENDADO', doca: 'D2' })], ['D1', 'D2']), ['D2']);
});

test('cada perfil abre só o que é dele, e a barra do celular tem no máximo 4 atalhos', () => {
  assert.equal(podeAbrir('COLETOR', 'agendamentos'), false);
  assert.equal(podeAbrir('DOCUMENTACAO', 'documentacao'), true);
  assert.equal(podeAbrir('GESTOR', 'dossie'), false);
  assert.equal(podeAbrir('GESTOR', 'apresentacao'), true);
  assert.equal(podeAbrir('GESTOR_TV', 'home'), false);
  assert.equal(podeAbrir('ADMIN', 'nao-existe'), false);
  for (const papel of ['ADMIN', 'GESTOR', 'COORDENADOR', 'OPERADOR', 'COLETOR', 'DOCUMENTACAO', 'AUDITOR']) {
    assert.ok(barraDo(papel).length >= 2 && barraDo(papel).length <= 4, papel);
    assert.ok(gruposDo(papel).every(([, itens]) => itens.length > 0), papel);
  }
});

test('juntar telas no menu não esconde nem repete nenhuma', () => {
  for (const papel of ['ADMIN', 'GESTOR', 'COORDENADOR', 'OPERADOR', 'COLETOR', 'DOCUMENTACAO', 'AUDITOR']) {
    const pode = GRUPOS.flatMap(([, x]) => x).map(([t]) => t).filter((t) => podeAbrir(papel, t));
    const noMenu = gruposDo(papel).flatMap(([, x]) => x);
    assert.deepEqual(noMenu.flatMap(([, , , telas]) => telas).sort(), pode.sort(), papel);
    assert.ok(noMenu.every(([tela]) => podeAbrir(papel, tela)), papel);
  }
  assert.equal(gruposDo('ADMIN').flatMap(([, x]) => x).length, 12);
  assert.deepEqual(abasDe('GESTOR', 'tv').map(([t]) => t), ['apresentacao', 'tv']);
  assert.deepEqual(abasDe('ADMIN', 'layout'), []);
});

test('partes do vídeo em ordem e a parte atual acompanha o tempo', () => {
  assert.deepEqual(PARTES.map(([s]) => s), PARTES.map(([s]) => s).sort((a, b) => a - b));
  assert.deepEqual([parteAtual(0), parteAtual(13.9), parteAtual(14), parteAtual(999)], [0, 1, 2, PARTES.length - 1]);
  assert.equal(relogio(85), '1:25');
});

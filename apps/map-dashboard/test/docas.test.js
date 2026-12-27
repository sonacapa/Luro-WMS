// Quadro das docas, menu por perfil, lista de separação e partes do vídeo: regras puras.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GRUPOS, abasDe, barraDo, gruposDo, podeAbrir } from '../src/navegacao.js';
import { blocosDoDia, faixaDeHoras, liberavel, linhasDeDoca, nomeDaDoca, docasDeCarregamento, docasDeDesova, porEtapa, separarNomes, textoDaDoca } from '../src/utils/docas.js';
import { PARTES, parteAtual, relogio } from '../src/utils/video.js';

const DIA = '2026-12-26';
const desova = (extra) => ({ id: 'd', conteiner: 'TSTU1', doca: 'D1', previsto: '2026-12-26T12:30:00Z', status: 'AGUARDANDO_LACRE', lotes: 1, ...extra });

test('bloco usa o horário de Brasília e o dia certo perto da meia-noite', () => {
  assert.equal(blocosDoDia([desova()], DIA)[0].inicio, 9.5);
  assert.equal(blocosDoDia([desova({ previsto: '2026-12-27T01:00:00Z' })], DIA)[0].inicio, 22);
  assert.equal(blocosDoDia([desova({ previsto: '2026-12-27T04:00:00Z' }), desova({ previsto: null })], DIA).length, 0);
  assert.deepEqual(blocosDoDia([desova({ status: 'LACRE_DIVERGENTE' })], DIA).map((b) => [b.titulo, b.tom, b.texto]), [['TSTU1', 'erro', 'Lacre não confere, 1 BL']]);
});

test('blocos que se cruzam vão para trilhas diferentes; o seguinte reaproveita a trilha livre', () => {
  const as = (h, id) => desova({ id, previsto: `2026-12-26T${h}:00Z` });
  const [linha] = linhasDeDoca(blocosDoDia([as('12:00', '1'), as('12:30', '2'), as('14:00', '3')], DIA), ['D1']);
  assert.deepEqual(linha.itens.map((i) => i.trilha), [0, 1, 0]);
  assert.equal(linha.trilhas, 2);
});

test('docas em ordem natural, vazias aparecem e "Sem doca" fica no fim', () => {
  const linhas = linhasDeDoca(blocosDoDia([desova({ doca: null })], DIA), ['DOCA-10', 'DOCA-2']);
  assert.deepEqual(linhas.map((l) => l.doca), ['DOCA-2', 'DOCA-10', 'Sem doca']);
});

test('etapas: hoje mostra o que ficou aberto de antes, outro dia só o que é dele, e cada veículo aparece uma vez', () => {
  const a = (agendamento, status, dia, extra) => ({ agendamento, status, agendadoPara: `${dia}T15:00:00Z`, ...extra });
  const lista = [a('velho', 'AGENDADO', '2026-12-20'), a('hoje', 'AGENDADO', DIA), a('amanha', 'AGENDADO', '2026-12-27'), a('adiantado', 'NO_PATIO', '2026-12-27'), a('retido', 'RETIDO_BLOQUEIO', '2026-12-20'),
    a('saiu', 'FINALIZADO', '2026-12-20', { fim: `${DIA}T18:00:00Z` }), a('faltou', 'NO_SHOW', '2026-12-20')];
  const nomes = (dia) => porEtapa(lista, dia, DIA).map((e) => e.itens.map((x) => x.agendamento));
  assert.deepEqual(nomes(DIA), [['velho', 'hoje'], ['adiantado'], ['retido'], ['saiu']]);
  assert.deepEqual(nomes('2026-12-27'), [['amanha'], ['adiantado'], [], []]);
  assert.deepEqual(nomes('2026-12-20'), [['velho'], [], ['retido'], ['faltou']]);
});

test('doca: com veículo não é oferecida, com contêiner avisa, e antes da liberação ainda não existe', () => {
  assert.equal(liberavel({ agendamento: 'A' }), false);
  assert.equal(textoDaDoca({ agendamento: 'A', placa: 'ABC1D23', status: 'EM_DOCA' }), 'ABC1D23, liberado');
  assert.ok(liberavel({ desova: 'TSTU1' }) && textoDaDoca({ desova: 'TSTU1' }) === 'Desova do TSTU1');
  assert.deepEqual([nomeDaDoca(null, 'NO_PATIO'), nomeDaDoca(null, 'EM_DOCA'), nomeDaDoca('D1', 'EM_DOCA')], ['Doca definida na liberação', 'Sem doca', 'D1']);
});

test('cada aba usa só as docas dela, e a mista vai nas duas', () => {
  const docas = [{ doca: 'A', uso: 'CARREGAMENTO' }, { doca: 'B', uso: 'DESOVA' }, { doca: 'C', uso: 'MISTA' }];
  assert.deepEqual([docasDeCarregamento(docas), docasDeDesova(docas)].map((l) => l.map((d) => d.doca)), [['A', 'C'], ['B', 'C']]);
  assert.deepEqual(separarNomes(' doca-1, DOCA-1;Box  2,, '), ['DOCA-1', 'BOX 2']);
});

test('faixa de horas cresce para caber o que está fora do expediente', () => {
  assert.deepEqual([faixaDeHoras([]).inicio, faixaDeHoras([]).fim], [8, 18]);
  const f = faixaDeHoras([{ inicio: 5.5, horas: 1 }, { inicio: 23, horas: 2 }]);
  assert.deepEqual([f.inicio, f.fim], [5, 24]);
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

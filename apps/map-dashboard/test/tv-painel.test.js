import assert from 'node:assert/strict';
import { test } from 'node:test';
import { duracaoCurta, linhasDeCarregamento, linhasDeDesova, resumir, roteiro } from '../src/tv/painel.js';

const AGORA = new Date('2026-12-24T23:56:00Z'); // 20:56 em São Paulo
const carga = (agendamento, status, hora, extra = {}) => ({ agendamento, status, agendadoPara: `2026-12-24T${hora}:00Z`, placa: agendamento, doca: null, transportadora: null, inicio: null, volumes: 10, volumesCarregados: 0, ...extra });

test('veículo que passou do horário sem começar entra em atenção, com o tempo de atraso', () => {
  const [l] = linhasDeCarregamento([carga('A', 'EM_DOCA', '22:16')], AGORA);
  assert.deepEqual([l.grupo, l.atraso, l.horario], ['atencao', 100, '19:16 · há 1h40']);
});
test('quem já está carregando não conta como atrasado', () => {
  const [l] = linhasDeCarregamento([carga('A', 'CARREGANDO', '22:16', { inicio: '2026-12-24T22:30:00Z' })], AGORA);
  assert.deepEqual([l.grupo, l.atraso], ['operacao', 0]);
});
test('grupos somam o total e a ordem é problema, atraso, operação, fila e concluído', () => {
  const linhas = linhasDeCarregamento([
    carga('FIM', 'FINALIZADO', '20:00'), carga('FILA', 'AGENDADO', '23:59'), carga('ATRASO', 'AGENDADO', '22:00'),
    carga('OPERA', 'CARREGANDO', '21:00', { inicio: '2026-12-24T21:00:00Z' }), carga('RETIDO', 'RETIDO_BLOQUEIO', '23:00'),
  ], AGORA);
  assert.deepEqual(linhas.map((l) => l.id), ['RETIDO', 'ATRASO', 'OPERA', 'FILA', 'FIM']);
  const r = resumir(linhas);
  assert.deepEqual(r.grupos, { concluido: 1, operacao: 1, fila: 1, atencao: 2 });
  assert.deepEqual([r.total, r.atrasados, r.problemas, r.proximo], [5, 1, 1, '20:59']);
});
test('veículo perto do horário avisa quanto falta', () => {
  const [l] = linhasDeCarregamento([carga('A', 'AGENDADO', '23:59')], AGORA);
  assert.deepEqual([l.grupo, l.perto, l.horario], ['fila', true, '20:59 · em 3 min']);
});
test('desova sem horário nunca atrasa; de outro dia mostra a data', () => {
  const d = (id, previsto) => ({ id, status: 'AGUARDANDO_LACRE', previsto, conteiner: id, doca: null, masterBl: 'M', contado: 0, declarado: 5, faltas: 0, sobras: 0, avarias: 1 });
  const linhas = linhasDeDesova([d('S', null), d('V', '2026-12-22T17:00:00Z')], AGORA);
  assert.deepEqual(linhas.map((l) => [l.id, l.grupo, l.horario]), [['V', 'atencao', '22/12 · há 2 dias'], ['S', 'fila', 'Sem horário']]);
  assert.equal(linhas[0].divergencias, 1);
});
test('duração curta em minutos, horas e dias', () => {
  assert.deepEqual([duracaoCurta(25), duracaoCurta(120), duracaoCurta(1500)], ['25 min', '2h', '1 dia']);
});
test('roteiro passa por todas as páginas e pula painel vazio', () => {
  assert.deepEqual(roteiro({ carregamentos: 6, desovas: 2 }, 5), [{ aba: 'carregamentos', pagina: 0 }, { aba: 'carregamentos', pagina: 1 }, { aba: 'desovas', pagina: 0 }]);
  assert.deepEqual(roteiro({ carregamentos: 0, desovas: 2 }, 5), [{ aba: 'desovas', pagina: 0 }]);
  assert.deepEqual(roteiro({ carregamentos: 0, desovas: 0 }, 5), [{ aba: 'carregamentos', pagina: 0 }]);
});

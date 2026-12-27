// Regras do Modo TV: em que grupo cada carregamento ou desova entra, o que está atrasado e em que ordem aparece. Funções puras.

// Minutos depois do horário marcado para contar como atraso. A API usa o mesmo número (apps/api/src/agendamentos/atraso.js).
export const TOLERANCIA_MIN = 20;
const AVISO_MIN = 30;
const MIN_MS = 60_000;
const HORA_MIN = 60;
const DIA_MIN = 1440;

const SITUACAO = {
  AGENDADO: 'Agendado', NO_PATIO: 'No terminal', EM_DOCA: 'Liberado', CARREGANDO: 'Carregando', CONFERIDO: 'Concluído', FINALIZADO: 'Finalizado',
  RETIDO_BLOQUEIO: 'Retido', NO_SHOW: 'Não compareceu',
  AGUARDANDO_LACRE: 'Aguardando lacre', EM_ANDAMENTO: 'Em andamento', LACRE_DIVERGENTE: 'Lacre divergente', FECHADA: 'Fechada hoje',
};
// Ordem da lista: problema, atraso, em operação, fila e, por último, o que já terminou.
const PESO = { RETIDO_BLOQUEIO: 0, LACRE_DIVERGENTE: 0, NO_SHOW: 1, CARREGANDO: 3, EM_ANDAMENTO: 3, EM_DOCA: 4, NO_PATIO: 5, AGENDADO: 6, AGUARDANDO_LACRE: 6 };
const CONCLUIDO = ['CONFERIDO', 'FINALIZADO', 'FECHADA'];
const PROBLEMA = ['NO_SHOW', 'RETIDO_BLOQUEIO', 'LACRE_DIVERGENTE'];
const NAO_COMECOU = ['AGENDADO', 'NO_PATIO', 'EM_DOCA', 'AGUARDANDO_LACRE'];
const EM_OPERACAO = ['CARREGANDO', 'EM_DOCA', 'EM_ANDAMENTO'];

export function duracaoCurta(minutos) {
  if (minutos < HORA_MIN) return `${minutos} min`;
  if (minutos >= DIA_MIN) { const dias = Math.floor(minutos / DIA_MIN); return `${dias} ${dias === 1 ? 'dia' : 'dias'}`; }
  const resto = minutos % HORA_MIN;
  return `${Math.floor(minutos / HORA_MIN)}h${resto > 0 ? String(resto).padStart(2, '0') : ''}`;
}

const parteDe = (data, opcoes) => new Date(data).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', ...opcoes });
const horaDe = (d) => parteDe(d, { hour: '2-digit', minute: '2-digit' });
const diaDe = (d) => parteDe(d, { day: '2-digit', month: '2-digit' });

function classificar(item, marcado, iniciado, agora) {
  const { status } = item;
  const passou = marcado ? Math.floor((agora - new Date(marcado)) / MIN_MS) : null;
  const atraso = passou !== null && !iniciado && NAO_COMECOU.includes(status) && passou >= TOLERANCIA_MIN ? passou : 0;
  const grupo = CONCLUIDO.includes(status) ? 'concluido' : PROBLEMA.includes(status) || atraso > 0 ? 'atencao' : EM_OPERACAO.includes(status) ? 'operacao' : 'fila';
  const perto = grupo === 'fila' && passou !== null && status !== 'NO_PATIO' && -passou <= AVISO_MIN;
  const hora = !marcado ? 'Sem horário' : diaDe(marcado) === diaDe(agora) ? horaDe(marcado) : atraso >= DIA_MIN ? diaDe(marcado) : `${diaDe(marcado)} ${horaDe(marcado)}`;
  const complemento = atraso > 0 ? ` · há ${duracaoCurta(atraso)}` : perto ? ` · em ${duracaoCurta(Math.max(0, -passou))}` : '';
  return { status, grupo, atraso, perto, marcado, hora, horario: hora + complemento, situacao: SITUACAO[status] ?? status, peso: CONCLUIDO.includes(status) ? 9 : PROBLEMA.includes(status) ? PESO[status] : atraso > 0 ? 2 : PESO[status] ?? 8 };
}

const ordenar = (linhas) => [...linhas].sort((a, b) => a.peso - b.peso || b.atraso - a.atraso || String(a.marcado ?? '~').localeCompare(String(b.marcado ?? '~')));
const contar = (linhas) => linhas.reduce((c, l) => ({ ...c, [l.grupo]: c[l.grupo] + 1 }), { concluido: 0, operacao: 0, fila: 0, atencao: 0 });

export function linhasDeCarregamento(loads, agora) {
  return ordenar(loads.map((l) => ({
    ...classificar(l, l.agendadoPara, Boolean(l.inicio), agora),
    id: l.agendamento, forte: l.placa, doca: l.doca, texto: l.transportadora, feito: Math.round(l.volumesCarregados), total: Math.round(l.volumes), divergencias: 0,
  })));
}
export function linhasDeDesova(desovas, agora) {
  return ordenar(desovas.map((d) => ({
    ...classificar(d, d.previsto, false, agora),
    ...(d.semDocumento ? { situacao: 'Sem documentação' } : {}),
    id: d.id, forte: d.conteiner, doca: d.doca, texto: d.masterBl, feito: d.contado, total: d.declarado, divergencias: d.faltas + d.sobras + d.avarias,
  })));
}

export function resumir(linhas) {
  const atrasados = linhas.filter((l) => l.atraso > 0).length;
  const grupos = contar(linhas);
  return { grupos, total: linhas.length, atrasados, problemas: grupos.atencao - atrasados, proximo: linhas.find((l) => l.grupo === 'fila' && l.marcado)?.hora ?? null };
}

// Páginas que a TV percorre sozinha: todas as de um painel, depois as do outro. Painel sem linhas é pulado.
export function roteiro(linhasPorAba, porPagina) {
  const passos = Object.entries(linhasPorAba).flatMap(([aba, n]) => Array.from({ length: Math.ceil(n / Math.max(1, porPagina)) }, (_, pagina) => ({ aba, pagina })));
  return passos.length > 0 ? passos : [{ aba: Object.keys(linhasPorAba)[0], pagina: 0 }];
}

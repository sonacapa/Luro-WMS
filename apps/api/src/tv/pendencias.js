// "Resolver agora" da tela inicial: cada item que pede atenção, com o motivo e a tela que resolve.
// A regra é a mesma do número "Pedem atenção" (inicio.js): problema, ou 1 minuto depois do horário sem começar.
import { getTodayDevanning, getTodayLoads } from './kpis.js';

const MIN_MS = 60_000;
const HORA_MIN = 60;
const NAO_COMECOU = ['AGENDADO', 'NO_PATIO', 'EM_DOCA'];
const LUGAR = { AGENDADO: 'O veículo ainda não chegou.', NO_PATIO: 'O veículo está no terminal, esperando doca.', EM_DOCA: 'O veículo está na doca e o carregamento não começou.' };

function ha(desde, agora) {
  const min = Math.max(1, Math.floor((agora - new Date(desde)) / MIN_MS));
  if (min < HORA_MIN) return `${min} min`;
  const dias = Math.floor(min / (HORA_MIN * 24));
  if (dias > 0) return dias === 1 ? '1 dia' : `${dias} dias`;
  const resto = min % HORA_MIN;
  return `${Math.floor(min / HORA_MIN)} h${resto ? ` ${resto} min` : ''}`;
}
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

export function pendenciaDoCarregamento(l, agora) {
  const base = { id: l.agendamento, tela: 'agendamentos' };
  const doca = l.doca ?? 'sem doca';
  if (l.status === 'RETIDO_BLOQUEIO') return { ...base, ordem: 0, tipo: 'Bloqueado', titulo: `${l.placa} retido, ${doca}`, texto: 'Há etiqueta com trava ativa. Baixe a trava para o veículo sair.', tela: 'travas', acao: 'Ver travas' };
  if (l.status === 'NO_SHOW') return { ...base, ordem: 3, tipo: 'Não veio', titulo: `${l.placa} não compareceu`, texto: 'A carga está livre para outro agendamento.', acao: 'Ver agenda' };
  const passou = NAO_COMECOU.includes(l.status) && !l.inicio && agora - new Date(l.agendadoPara) >= MIN_MS;
  if (!passou) return null;
  return { ...base, ordem: 1, tipo: 'Atrasado', titulo: `${l.placa} atrasado há ${ha(l.agendadoPara, agora)}, ${doca}`, texto: LUGAR[l.status], acao: l.status === 'NO_PATIO' ? 'Escolher doca' : 'Ver agenda' };
}

export function pendenciaDaDesova(d, agora) {
  const base = { id: d.id, tela: 'desovas', acao: 'Abrir desova' };
  const doca = d.doca ?? 'Sem doca';
  if (d.status === 'LACRE_DIVERGENTE') return { ...base, ordem: 0, tipo: 'Bloqueado', titulo: `Lacre não confere no contêiner ${d.conteiner}`, texto: `${doca}. O conferente está parado, aguardando a coordenação.`, acao: 'Analisar lacre' };
  if (d.status !== 'AGUARDANDO_LACRE' || !d.previsto || agora - new Date(d.previsto) < MIN_MS) return null;
  const carga = `${plural(d.lotes, 'BL', 'BLs')}, ${plural(d.declarado, 'volume', 'volumes')}.`;
  if (d.semDocumento) return { ...base, ordem: 2, tipo: 'Documento', titulo: `${d.conteiner} previsto há ${ha(d.previsto, agora)}, sem liberação`, texto: `${carga} Aguardando a documentação.`, tela: 'documentacao', acao: 'Abrir contêiner' };
  return { ...base, ordem: 1, tipo: 'Atrasado', titulo: `Desova do ${d.conteiner} atrasada há ${ha(d.previsto, agora)}`, texto: `${doca}. ${carga}`, acao: 'Abrir desova' };
}

export async function pendenciasDoInicio(agora = new Date()) {
  const [cargas, { desovas }] = await Promise.all([getTodayLoads(), getTodayDevanning()]);
  return [...cargas.map((l) => pendenciaDoCarregamento(l, agora)), ...desovas.map((d) => pendenciaDaDesova(d, agora))]
    .filter(Boolean).sort((a, b) => a.ordem - b.ordem).map(({ ordem, ...p }) => p);
}

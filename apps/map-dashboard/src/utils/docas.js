// Quadro das docas: em que doca e horário cada veículo ou contêiner fica no dia. Funções puras.
export const HORA_MS = 3_600_000;
const FUSO = 'America/Sao_Paulo';
// O sistema guarda só o início marcado. A largura do bloco é uma previsão, não um compromisso.
const DURACAO_CARGA_H = 1;
const DURACAO_DESOVA_H = 2;
const PRIMEIRA_HORA = 8;
const ULTIMA_HORA = 18;
export const SEM_DOCA = 'Sem doca';

export const STATUS_AGENDA = {
  AGENDADO: 'Agendado', NO_PATIO: 'No terminal', EM_DOCA: 'Em doca', CARREGANDO: 'Carregando',
  CONFERIDO: 'Conferido', RETIDO_BLOQUEIO: 'Retido', FINALIZADO: 'Finalizado', NO_SHOW: 'Não compareceu',
};
const TOM = { AGENDADO: 'neutro', NO_PATIO: 'aviso', EM_DOCA: 'andamento', CARREGANDO: 'andamento', CONFERIDO: 'ok', FINALIZADO: 'ok', RETIDO_BLOQUEIO: 'erro', NO_SHOW: 'neutro' };
const DESOVA = { AGUARDANDO_LACRE: ['Desova', 'neutro'], EM_ANDAMENTO: ['Em desova', 'andamento'], LACRE_DIVERGENTE: ['Lacre não confere', 'erro'], FECHADA: ['Desova fechada', 'ok'] };
const NA_DOCA = ['EM_DOCA', 'CARREGANDO', 'CONFERIDO', 'RETIDO_BLOQUEIO'];

export const tomDoStatus = (status) => TOM[status] ?? 'neutro';
export const diaDe = (data) => new Date(data).toLocaleDateString('en-CA', { timeZone: FUSO });
// Hora do dia em Brasília, com fração: 9h30 vira 9.5.
export function horaDe(data) {
  const [h, m] = new Date(data).toLocaleTimeString('en-GB', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' }).split(':').map(Number);
  return h + m / 60;
}

export function blocosDoDia(agendamentos, desovas, dia) {
  const cargas = agendamentos.filter((a) => a.status !== 'NO_SHOW' && diaDe(a.agendadoPara) === dia).map((a) => ({
    id: a.agendamento, tipo: 'carga', doca: a.doca ?? SEM_DOCA, titulo: a.placa, inicio: horaDe(a.agendadoPara), horas: DURACAO_CARGA_H,
    texto: `${STATUS_AGENDA[a.status] ?? a.status}, ${a.coletadas}/${a.etiquetas}`, tom: tomDoStatus(a.status),
  }));
  const conteineres = desovas.filter((d) => d.previsto && diaDe(d.previsto) === dia).map((d) => ({
    id: d.id, tipo: 'desova', doca: d.doca ?? SEM_DOCA, titulo: d.conteiner, inicio: horaDe(d.previsto), horas: DURACAO_DESOVA_H,
    texto: `${DESOVA[d.status]?.[0] ?? 'Desova'}, ${d.lotes} ${d.lotes === 1 ? 'BL' : 'BLs'}`, tom: DESOVA[d.status]?.[1] ?? 'neutro',
  }));
  return [...cargas, ...conteineres].sort((a, b) => a.inicio - b.inicio);
}

// Horas mostradas: das 8 às 18, ou mais se houver algo fora disso.
export function faixaDeHoras(blocos) {
  const inicio = Math.min(PRIMEIRA_HORA, ...blocos.map((b) => Math.floor(b.inicio)));
  const fim = Math.min(24, Math.max(ULTIMA_HORA, ...blocos.map((b) => Math.ceil(b.inicio + b.horas))));
  return { inicio, fim, horas: Array.from({ length: fim - inicio }, (_, i) => inicio + i) };
}

// Uma linha por doca. Blocos que se cruzam vão para trilhas diferentes, para nenhum esconder o outro.
export function linhasDeDoca(blocos, docas) {
  const nomes = [...new Set([...docas, ...blocos.map((b) => b.doca)])].filter((d) => d !== SEM_DOCA).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  if (blocos.some((b) => b.doca === SEM_DOCA)) nomes.push(SEM_DOCA);
  return nomes.map((doca) => {
    const fimDaTrilha = [];
    const itens = blocos.filter((b) => b.doca === doca).map((b) => {
      let trilha = fimDaTrilha.findIndex((fim) => fim <= b.inicio);
      if (trilha === -1) trilha = fimDaTrilha.length;
      fimDaTrilha[trilha] = b.inicio + b.horas;
      return { ...b, trilha };
    });
    return { doca, itens, trilhas: Math.max(1, fimDaTrilha.length) };
  });
}

export function docasLivres(agendamentos, docas) {
  const ocupadas = new Set(agendamentos.filter((a) => NA_DOCA.includes(a.status)).map((a) => a.doca));
  return docas.filter((d) => !ocupadas.has(d));
}

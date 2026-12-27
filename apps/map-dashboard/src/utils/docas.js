// Etapas dos carregamentos, docas de agora e quadro das desovas do dia. Funções puras.
export const HORA_MS = 3_600_000;
const FUSO = 'America/Sao_Paulo';
// O sistema guarda só o início marcado. A largura do bloco é uma previsão, não um compromisso.
const DURACAO_DESOVA_H = 2;
const PRIMEIRA_HORA = 8;
const ULTIMA_HORA = 18;
export const SEM_DOCA = 'Sem doca';

export const STATUS_AGENDA = {
  AGENDADO: 'Agendado', NO_PATIO: 'No terminal', EM_DOCA: 'Liberado', CARREGANDO: 'Carregando',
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

// Contêineres do dia no quadro das desovas.
export function blocosDoDia(desovas, dia) {
  return desovas.filter((d) => d.previsto && diaDe(d.previsto) === dia).map((d) => ({
    id: d.id, doca: d.doca ?? SEM_DOCA, titulo: d.conteiner, inicio: horaDe(d.previsto), horas: DURACAO_DESOVA_H,
    texto: `${DESOVA[d.status]?.[0] ?? 'Desova'}, ${d.lotes} ${d.lotes === 1 ? 'BL' : 'BLs'}`, tom: DESOVA[d.status]?.[1] ?? 'neutro',
  })).sort((a, b) => a.inicio - b.inicio);
}

// Etapas do carregamento, na ordem em que o veículo anda. Hoje inclui o que ficou aberto de dias anteriores, para nada sumir.
const ETAPAS = [
  ['Agendados', 'Ninguém esperado.', ['AGENDADO']],
  ['No terminal, para liberar', 'Ninguém esperando.', ['NO_PATIO']],
  ['Liberados', 'Nenhum veículo carregando.', NA_DOCA],
  ['Encerrados', 'Nada encerrado neste dia.', ['FINALIZADO', 'NO_SHOW']],
];
export function porEtapa(agendamentos, dia, hoje) {
  return ETAPAS.map(([nome, vazio, status]) => {
    const encerrada = status.includes('FINALIZADO');
    return { nome, vazio, itens: agendamentos.filter((a) => {
      if (!status.includes(a.status)) return false;
      const d = diaDe(a.status === 'FINALIZADO' && a.fim ? a.fim : a.agendadoPara);
      return d === dia || (dia === hoje && !encerrada && (d < hoje || a.status !== 'AGENDADO'));
    }) };
  });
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

export const USOS_DOCA = { CARREGAMENTO: 'Carregamento', DESOVA: 'Desova', MISTA: 'Mista (carregamento e desova)' };
export const docasDeCarregamento = (docas) => docas.filter((d) => d.uso !== 'DESOVA');
export const docasDeDesova = (docas) => docas.filter((d) => d.uso !== 'CARREGAMENTO');
// "DOCA-01, doca-02" vira dois nomes, sem repetir.
export const separarNomes = (texto) => [...new Set(texto.split(/[,;\n]/).map((n) => n.replace(/\s+/g, ' ').trim().toUpperCase()).filter(Boolean))];

// Dá para escolher na liberação. Com contêiner em desova também: a tela avisa e a pessoa decide.
export const liberavel = (d) => !d.agendamento;
export function textoDaDoca(d) {
  if (d.agendamento) return `${d.placa}, ${(STATUS_AGENDA[d.status] ?? d.status).toLowerCase()}`;
  if (d.desova) return `Desova do ${d.desova}`;
  return d.desovaPerto ? `Livre, desova do ${d.desovaPerto} em breve` : 'Livre';
}
export const tomDaDoca = (d) => (d.agendamento ? tomDoStatus(d.status) : d.desova ? 'aviso' : 'neutro');
// Antes da liberação a doca ainda não existe; depois, pode não haver.
export const nomeDaDoca = (doca, status) => doca ?? (['AGENDADO', 'NO_PATIO'].includes(status) ? 'Doca definida na liberação' : 'Sem doca');

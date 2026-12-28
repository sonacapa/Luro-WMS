// Nomes e formatos dos relatórios. O servidor manda códigos e números; a tela e a planilha mostram o texto.
import { CANAIS, DOCUMENTOS, SITUACOES, ZONAS } from './aduana.js';
import { ACOES } from './acoes.js';
import { STATUS_CARGA } from './carga.js';
import { NOME_REGIME } from './mapa.js';
import { TIPOS_TRAVA } from './travas.js';

export const REGISTROS = '_registros';
export const NOMES = {
  carga: STATUS_CARGA, regime: NOME_REGIME, acao: ACOES,
  aduana: Object.fromEntries(SITUACOES), documento: Object.fromEntries(DOCUMENTOS), canal: Object.fromEntries(CANAIS), zona: Object.fromEntries(ZONAS), trava: Object.fromEntries(TIPOS_TRAVA),
  embalagem: { CAIXA: 'Caixa', PALETE: 'Palete', CAIXA_MADEIRA: 'Caixa de madeira', PALETE_MADEIRA: 'Palete de madeira', TAMBOR: 'Tambor', SACO: 'Saco', FARDO: 'Fardo', ENGRADADO: 'Engradado', BOBINA: 'Bobina', ROLO: 'Rolo', VOLUME: 'Volume', OUTRA: 'Outra' },
  desova: { ABERTA: 'Aberta', EM_ANDAMENTO: 'Em andamento', DIVERGENCIA: 'Com divergência', CONCLUIDA: 'Fechada', CANCELADA: 'Cancelada' },
  lacre: { INTEGRO: 'Confere', DIVERGENTE: 'Divergente', ROMPIDO: 'Já rompido', AUSENTE: 'Ausente' },
  ocorrencia: { FALTA: 'Falta', SOBRA: 'Sobra', AVARIA: 'Avaria', DIVERGENCIA: 'Divergência' },
  avaria: { AMASSADA: 'Amassada', MOLHADA: 'Molhada', RASGADA: 'Rasgada ou rompida', CONTAMINADA: 'Contaminada', OUTRA: 'Outra' },
  naoAchei: { POSICAO_VAZIA: 'Posição vazia', OUTRA_CARGA: 'Outra carga no lugar' },
  onde: { DESOVA: 'Na desova', ARMAZEM: 'No armazém' },
  agendamento: { AGENDADO: 'Agendado', NO_PATIO: 'No terminal', EM_DOCA: 'Liberado', CARREGANDO: 'Carregando', CONFERIDO: 'Concluído', FINALIZADO: 'Finalizado', RETIDO_BLOQUEIO: 'Retido', NO_SHOW: 'Não compareceu', CANCELADO: 'Cancelado' },
  movimento: { DESOVA_ENDERECAMENTO: 'Endereçamento na desova', PUTAWAY: 'Endereçamento', TRANSFERENCIA: 'Transferência', PICK: 'Separação', CARGA: 'Carregamento', AJUSTE: 'Ajuste' },
};
export const REGRAS = {
  texto: [['contem', 'Contém'], ['igual', 'É igual a'], ['vazio', 'Está vazio'], ['preenchido', 'Está preenchido']],
  opcao: [['igual', 'É'], ['diferente', 'Não é'], ['vazio', 'Está vazio'], ['preenchido', 'Está preenchido']],
  numero: [['maior', 'A partir de'], ['menor', 'Até'], ['igual', 'É igual a'], ['vazio', 'Está vazio']],
  sim: [['igual', 'É']], quando: [['preenchido', 'Está preenchido'], ['vazio', 'Está vazio']], dia: [['preenchido', 'Está preenchido'], ['vazio', 'Está vazio']],
};
export const semValor = (regra) => ['vazio', 'preenchido'].includes(regra);
export const ehData = (c) => ['quando', 'dia'].includes(c.tipo);

const diaBr = (v) => v.split('-').reverse().join('/');
// `cru`: número sem ponto de milhar, para o Excel somar.
export function mostrar(valor, tipo, nomes, cru = false) {
  if (valor === null || valor === undefined || valor === '') return '';
  if (tipo === 'opcao') return NOMES[nomes]?.[valor] ?? valor;
  if (tipo === 'sim') return valor ? 'Sim' : 'Não';
  if (tipo === 'numero') return cru ? String(valor).replace('.', ',') : Number(valor).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
  // No resumo a data chega já como dia ou mês.
  if (tipo === 'dia' || /^\d{4}-\d{2}(-\d{2})?$/.test(valor)) return ehTexto(tipo) ? valor : diaBr(valor);
  return tipo === 'quando' ? new Date(valor).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }) : valor;
}
const ehTexto = (tipo) => tipo === 'texto';

// Cabeçalho de cada coluna que voltou do servidor: { id, nome, tipo, nomes }.
export function cabecalhos(ids, assunto) {
  return ids.map((id) => {
    if (id === REGISTROS) return { id, nome: 'Quantidade', tipo: 'numero' };
    if (id.startsWith('soma:')) return { id, nome: `Soma de ${assunto.colunas.find((c) => c.id === id.slice(5)).nome.toLowerCase()}`, tipo: 'numero' };
    return assunto.colunas.find((c) => c.id === id);
  });
}

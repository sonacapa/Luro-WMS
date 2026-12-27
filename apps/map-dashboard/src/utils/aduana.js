// Nomes da situação aduaneira. DTAS e DUI ficam como aparecem no sistema do terminal (Microled).
export const SITUACOES = [
  ['AGUARDANDO_DESPACHO', 'Aguardando despacho'], ['EM_DESPACHO', 'Em despacho'], ['EXIGENCIA', 'Com exigência'],
  ['ENTREPOSTADA', 'Entreposto'], ['DESEMBARACADA', 'Desembaraçada'], ['TRANSITO_AUTORIZADO', 'Trânsito autorizado'],
];
export const DECLARACOES = [['DUIMP', 'DUIMP'], ['DI', 'DI'], ['DSI', 'DSI'], ['DUI', 'DUI']];
export const TRANSITOS = [['DTA', 'DTA'], ['DTAS', 'DTAS'], ['DTC', 'DTC'], ['DTT', 'DTT'], ['MIC_DTA', 'MIC-DTA'], ['TIF_DTA', 'TIF-DTA']];
export const DOCUMENTOS = [...DECLARACOES, ...TRANSITOS];
export const CANAIS = [['VERDE', 'Verde'], ['AMARELO', 'Amarelo'], ['VERMELHO', 'Vermelho'], ['CINZA', 'Cinza']];
export const ZONAS = [['PRIMARIA', 'Zona primária'], ['SECUNDARIA', 'Zona secundária']];

// O que vale agora: o sistema calcula. [nome, cor do selo]
export const VALE = {
  BLOQUEADA: ['Bloqueada', 'erro'], NAO_INFORMADA: ['Não informada', 'neutro'], AGUARDANDO_DESPACHO: ['Aguardando despacho', 'aviso'], EM_DESPACHO: ['Em despacho', 'andamento'],
  EXIGENCIA: ['Com exigência', 'erro'], ENTREPOSTADA: ['Entreposto', 'aviso'], LIBERADA: ['Liberada', 'ok'], AGENDADA: ['Agendada', 'andamento'],
};
export const nomeDe = (lista, valor) => lista.find(([v]) => v === valor)?.[1] ?? null;
export const documentoDe = (l) => (l.documento ? `${nomeDe(DOCUMENTOS, l.documento)} ${l.numero}` : null);
export const diaCurto = (iso) => (iso ? iso.split('-').reverse().join('/') : null);

// Quais documentos servem para cada situação.
export function documentosPara(situacao) {
  if (['EM_DESPACHO', 'EXIGENCIA', 'DESEMBARACADA'].includes(situacao)) return DECLARACOES;
  return situacao === 'TRANSITO_AUTORIZADO' ? TRANSITOS : DOCUMENTOS;
}
export const exigeDocumento = (situacao) => ['EM_DESPACHO', 'EXIGENCIA', 'DESEMBARACADA', 'TRANSITO_AUTORIZADO'].includes(situacao);

export function textoDoPrazo(p) {
  if (!p) return null;
  if (p.falta) return p.falta;
  if (p.dias < 0) return p.dias === -1 ? 'Venceu há 1 dia' : `Venceu há ${-p.dias} dias`;
  if (p.dias === 0) return 'Vence hoje';
  return p.dias === 1 ? '1 dia' : `${p.dias} dias`;
}
export const TOM_PRAZO = { vencido: 'erro', urgente: 'erro', aviso: 'aviso' };

const FILTRO = {
  todas: () => true, bloqueadas: (l) => l.vale === 'BLOQUEADA', liberadas: (l) => ['LIBERADA', 'AGENDADA'].includes(l.vale), entreposto: (l) => l.regime === 'ENTREPOSTO' || l.situacao === 'ENTREPOSTADA',
  prazo: (l) => Boolean(l.prazo?.nivel) && l.prazo.nivel !== 'normal', sem: (l) => !l.situacao,
};
export const FILTROS = [['todas', 'Todas'], ['prazo', 'Prazo perto'], ['bloqueadas', 'Bloqueadas'], ['liberadas', 'Liberadas'], ['entreposto', 'Entreposto'], ['sem', 'Sem informação']];
export function filtrar(lista, filtro, busca = '') {
  const b = busca.trim().toLowerCase();
  return lista.filter((l) => FILTRO[filtro](l) && (!b || [l.lote, l.houseBl, l.conteiner, l.consignatario, l.numero, l.dtaManifesto].some((c) => c?.toLowerCase().includes(b))));
}

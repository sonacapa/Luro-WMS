// Tipos de trava e quem pode baixar cada um.
export const TIPOS_TRAVA = [
  ['BLOQ_RFB', 'Receita Federal'], ['BLOQ_ANVISA', 'ANVISA'], ['BLOQ_MAPA', 'MAPA'], ['BLOQ_DTA', 'DTA'],
  ['BLOQ_AVARIA', 'Avaria'], ['BLOQ_LACRE', 'Lacre'], ['BLOQ_COMERCIAL', 'Comercial'],
  ['BLOQ_PAGAMENTO', 'Falta de pagamento'], ['BLOQ_FRETE', 'Frete pendente'], ['BLOQ_ICMS', 'ICMS'], ['BLOQ_AFRMM', 'AFRMM'], ['BLOQ_FMA', 'Abandono (FMA)'],
];
export const SO_COORDENACAO = ['BLOQ_RFB', 'BLOQ_ANVISA', 'BLOQ_MAPA', 'BLOQ_AVARIA', 'BLOQ_LACRE'];
// Do lote inteiro. Só o administrador tira.
export const SO_ADMIN = ['BLOQ_PAGAMENTO', 'BLOQ_FRETE', 'BLOQ_ICMS', 'BLOQ_AFRMM', 'BLOQ_FMA'];
// Órgão impede por lei; avaria pede cuidado; comercial é acerto com o cliente.
export const TOM_TRAVA = { BLOQ_AVARIA: 'aviso', BLOQ_LACRE: 'aviso', BLOQ_COMERCIAL: 'neutro', BLOQ_PAGAMENTO: 'aviso', BLOQ_FRETE: 'aviso', BLOQ_ICMS: 'aviso', BLOQ_AFRMM: 'aviso' };

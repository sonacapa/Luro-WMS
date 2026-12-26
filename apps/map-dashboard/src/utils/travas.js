// Tipos de trava e quem pode baixar cada um.
export const TIPOS_TRAVA = [
  ['BLOQ_RFB', 'Receita Federal'], ['BLOQ_ANVISA', 'ANVISA'], ['BLOQ_MAPA', 'MAPA'], ['BLOQ_DTA', 'DTA'],
  ['BLOQ_AVARIA', 'Avaria'], ['BLOQ_LACRE', 'Lacre'], ['BLOQ_COMERCIAL', 'Comercial'],
];
export const SO_COORDENACAO = ['BLOQ_RFB', 'BLOQ_ANVISA', 'BLOQ_MAPA', 'BLOQ_AVARIA', 'BLOQ_LACRE'];
// Órgão impede por lei; avaria pede cuidado; comercial é acerto com o cliente.
export const TOM_TRAVA = { BLOQ_AVARIA: 'aviso', BLOQ_LACRE: 'aviso', BLOQ_COMERCIAL: 'neutro' };

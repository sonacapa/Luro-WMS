// Partes do vídeo de apresentação: segundo em que começa e assunto. Mudou o vídeo, mude aqui.
export const PARTES = [
  [0, 'Abertura'], [5, 'O caminho da carga'], [14, 'Documentação'], [22, 'Lacre'], [31, 'Etiqueta e conferência'], [40, 'Armazém em 3D'],
  [51, 'Docas'], [60, 'Carregamento'], [69, 'Rastreio'], [77, 'Computador, tablet, celular e TV'], [85, 'O que já faz e o que vem'],
];
export const parteAtual = (segundos) => PARTES.findLastIndex(([inicio]) => segundos >= inicio);
export const relogio = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

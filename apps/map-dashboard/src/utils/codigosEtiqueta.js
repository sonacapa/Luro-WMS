// Desenho dos códigos da etiqueta EAC-01 (ADR 0010): Code 128 e QR Code com o mesmo conteúdo.
import qrcode from 'qrcode-generator';

// Larguras (barra, espaço, barra, ...) dos símbolos 0 a 105 do Code 128, seguidos do símbolo de fim.
const SIMBOLOS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213', '221312', '231212',
  '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131',
  '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321', '232121', '111323', '131123', '131321',
  '112313', '132113', '132311', '211313', '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121',
  '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114',
  '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111', '111242', '121142', '121241', '114212',
  '124112', '124211', '411212', '421112', '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113',
  '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];
const INICIO_B = 104;
const FIM = 106;
const MODULO_VERIFICADOR = 103;
const PRIMEIRO_CARACTERE = 32;
const ULTIMO_CARACTERE = 126;
const CORRECAO_QR = 'M';

// Larguras em módulos, começando por barra e alternando com espaço. Conjunto B: letras, números e sinais ASCII.
export function largurasCode128(texto) {
  const valores = [...texto].map((ch) => {
    const codigo = ch.charCodeAt(0);
    if (codigo < PRIMEIRO_CARACTERE || codigo > ULTIMO_CARACTERE) throw new Error(`Caractere não aceito no código de barras: ${ch}`);
    return codigo - PRIMEIRO_CARACTERE;
  });
  if (valores.length === 0) throw new Error('Código de barras sem conteúdo');
  const verificador = valores.reduce((soma, v, i) => soma + v * (i + 1), INICIO_B) % MODULO_VERIFICADOR;
  return [INICIO_B, ...valores, verificador, FIM].flatMap((v) => [...SIMBOLOS[v]].map(Number));
}

// Matriz do QR Code: true = módulo preto.
export function matrizQr(texto) {
  const qr = qrcode(0, CORRECAO_QR);
  qr.addData(texto);
  qr.make();
  const lado = qr.getModuleCount();
  return Array.from({ length: lado }, (_, y) => Array.from({ length: lado }, (__, x) => qr.isDark(y, x)));
}

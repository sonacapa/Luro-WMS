// Etiqueta EAC-01: o que o sistema imprime precisa ser lido pelo mesmo decodificador da câmera (ZXing).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import zxing from '@zxing/library';
import { largurasCode128, matrizQr } from '../src/utils/codigosEtiqueta.js';

const { BarcodeFormat, BinaryBitmap, DecodeHintType, HybridBinarizer, MultiFormatReader, RGBLuminanceSource } = zxing;
const ETIQUETAS = ['L000000013', 'L000000777', 'L999999999', 'L800001234'];
const ESCALA = 4;
const MARGEM = 10;
// O ZXing às vezes não acha um QR perfeitamente alinhado aos pixels, nem os gerados por ele mesmo. Na câmera isso não ocorre:
// a imagem sempre vem um pouco torta. Por isso o QR é testado com leve inclinação.
const INCLINACAO_QR_GRAUS = 4;

// Pinta uma matriz de módulos em tons de cinza, com margem branca, e devolve o que o leitor encontrou.
function lerMatriz(matriz, formato, graus = 0) {
  const largura = (matriz[0].length + MARGEM * 2) * ESCALA;
  const altura = (matriz.length + MARGEM * 2) * ESCALA;
  const cos = Math.cos((graus * Math.PI) / 180);
  const sen = Math.sin((graus * Math.PI) / 180);
  const pixels = new Uint8ClampedArray(largura * altura).fill(255);
  for (let y = 0; y < altura; y += 1) {
    for (let x = 0; x < largura; x += 1) {
      const dx = x + 0.5 - largura / 2;
      const dy = y + 0.5 - altura / 2;
      const coluna = Math.floor((dx * cos + dy * sen + largura / 2) / ESCALA) - MARGEM;
      const linha = Math.floor((dy * cos - dx * sen + altura / 2) / ESCALA) - MARGEM;
      if (matriz[linha]?.[coluna]) pixels[y * largura + x] = 0;
    }
  }
  const leitor = new MultiFormatReader();
  leitor.setHints(new Map([[DecodeHintType.POSSIBLE_FORMATS, [formato]], [DecodeHintType.TRY_HARDER, true]]));
  return leitor.decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(pixels, largura, altura)))).getText();
}

test('Code 128 da etiqueta é lido de volta igual', () => {
  for (const etiqueta of ETIQUETAS) {
    const linha = largurasCode128(etiqueta).flatMap((largura, i) => Array(largura).fill(i % 2 === 0));
    assert.equal(lerMatriz(Array(30).fill(linha), BarcodeFormat.CODE_128), etiqueta);
  }
});

test('QR Code da etiqueta é lido de volta igual', () => {
  for (const etiqueta of ETIQUETAS) assert.equal(lerMatriz(matrizQr(etiqueta), BarcodeFormat.QR_CODE, INCLINACAO_QR_GRAUS), etiqueta);
});

test('Code 128 recusa caractere fora do conjunto e conteúdo vazio', () => {
  assert.throws(() => largurasCode128('LOTE É'), /não aceito/);
  assert.throws(() => largurasCode128(''), /sem conteúdo/);
});

// Decodificador de código de barras pela câmera. Carregado sob demanda (import dinâmico), só quando a câmera é aberta.
// Formatos: Code 128 e QR Code (etiqueta EAC-01, ADR 0010) e Code 39 (etiquetas impressas antes dela).
import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';

const FORMATOS_ETIQUETA = [BarcodeFormat.CODE_128, BarcodeFormat.QR_CODE, BarcodeFormat.CODE_39];
// Intervalos em milissegundos: lê com frequência sem esgotar o processador do tablet.
const PAUSA_ENTRE_TENTATIVAS_MS = 120;
const PAUSA_APOS_LEITURA_MS = 400;

export function criarLeitorCamera() {
  const dicas = new Map([
    [DecodeHintType.POSSIBLE_FORMATS, FORMATOS_ETIQUETA],
    [DecodeHintType.TRY_HARDER, true],
  ]);
  return new BrowserMultiFormatReader(dicas, {
    delayBetweenScanAttempts: PAUSA_ENTRE_TENTATIVAS_MS,
    delayBetweenScanSuccess: PAUSA_APOS_LEITURA_MS,
  });
}

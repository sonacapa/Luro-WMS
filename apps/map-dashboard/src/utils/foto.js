// Fotos da câmera: reduzidas no aparelho antes de enviar, com uma miniatura para as listas.
export const NITIDA = { lado: 1280, qualidade: 0.7 }; // lacre, avaria e identificação: precisa ler número e ver detalhe
export const LEVE = { lado: 1024, qualidade: 0.6 }; // sequência da desova, carga e vistoria: muitas por contêiner
const MINIATURA = { lado: 160, qualidade: 0.6 };
const TIPOS_LEVES = /^(DESOVA|CARGA|PONTO_\d)$/;

export const tamanhoDoTipo = (tipo) => (TIPOS_LEVES.test(tipo) ? LEVE : NITIDA);

export async function reduzirFoto(arquivo, { lado, qualidade } = NITIDA) {
  const bitmap = await createImageBitmap(arquivo);
  const escala = Math.min(1, lado / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Foto inválida'))), 'image/jpeg', qualidade);
  });
}
// Logo: PNG, para não perder o fundo transparente. O tamanho basta para o cabeçalho impresso.
export async function reduzirLogo(arquivo) {
  const bitmap = await createImageBitmap(arquivo);
  const escala = Math.min(1, 600 / bitmap.width, 240 / bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * escala));
  canvas.height = Math.max(1, Math.round(bitmap.height * escala));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => { canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Imagem inválida'))), 'image/png'); });
}
export const criarMiniatura = (jpeg) => reduzirFoto(jpeg, MINIATURA);

export function emBase64(blob) {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).split(',')[1]);
    leitor.onerror = () => reject(new Error('Foto inválida'));
    leitor.readAsDataURL(blob);
  });
}

// O que o coletor mostra e confere de uma carga antes de a pessoa andar até a posição. A regra final é sempre do servidor.
export const STATUS_CARGA = {
  DESOVA_PENDENTE: 'Na doca da desova', EM_DESOVA: 'Em desova', DISPONIVEL: 'Disponível', RESERVADA_CARGA: 'Reservada para carregamento',
  EM_SEPARACAO: 'Em separação', CARREGADA: 'Carregada', EXPEDIDA: 'Expedida', CANCELADA: 'Cancelada',
};
const PODE = { ARMAZENAR: ['DESOVA_PENDENTE', 'DISPONIVEL'], TRANSFERIR: ['DISPONIVEL', 'RESERVADA_CARGA'], SEPARAR: ['DISPONIVEL', 'RESERVADA_CARGA'] };

// Motivo para não seguir com a operação, ou null quando pode.
export function recusaDaCarga(operacao, c) {
  if (c.aguarda && c.status === 'DESOVA_PENDENTE') return 'Esta etiqueta ainda não foi conferida na Desova.';
  if (operacao === 'ARMAZENAR' && c.endereco) return `Esta carga já está em ${c.endereco}. Para mudar de lugar, use Transferir.`;
  if (operacao === 'TRANSFERIR' && !c.endereco) return 'Esta carga ainda não tem posição. Use Armazenar.';
  if (!PODE[operacao].includes(c.status)) return `Carga com status "${STATUS_CARGA[c.status] ?? c.status}" não pode ser movida agora.`;
  if (operacao === 'SEPARAR' && c.travaDeSaida) return 'Esta carga está travada e não pode ser separada.';
  return c.impedimento ?? null;
}

const ETIQUETA = /^L[0-9]{9}$/;
export const pareceEtiqueta = (codigo) => ETIQUETA.test(codigo);

export const contarVolumes = (n) => (n ? `${Number(n).toLocaleString('pt-BR')} ${Number(n) === 1 ? 'volume' : 'volumes'}` : 'Volumes não informados');
// Soma do lote inteiro, com o que já saiu.
export const totalDoLote = (t) => (t?.etiquetas ? `${contarVolumes(t.volumes)} em ${t.etiquetas} ${t.etiquetas === 1 ? 'etiqueta' : 'etiquetas'}` : null);

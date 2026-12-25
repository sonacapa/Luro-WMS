// Configuração leve da câmera (sem o decodificador): fica no pacote principal e não custa carregamento extra.
// Câmera traseira quando existir (tablets têm as duas). Se não houver, o navegador escolhe a que tiver.
export const CONSTRAINTS_CAMERA = { video: { facingMode: { ideal: 'environment' } }, audio: false };

// Mensagem para o operador. Erros de permissão e de contexto inseguro (sem HTTPS) são os mais comuns em tablet.
export function mensagemDeCamera(error) {
  const nome = error?.name ?? '';
  if (nome === 'NotAllowedError' || nome === 'PermissionDeniedError') {
    return 'A câmera foi bloqueada. Libere o acesso à câmera para este site nas configurações do navegador.';
  }
  if (nome === 'NotFoundError' || nome === 'OverconstrainedError') {
    return 'Não encontrei câmera neste aparelho. Use o leitor de código de barras.';
  }
  if (!window.isSecureContext) {
    return 'A câmera só funciona com endereço HTTPS. Abra o sistema pelo endereço seguro.';
  }
  return 'Não foi possível abrir a câmera. Use o leitor de código de barras.';
}

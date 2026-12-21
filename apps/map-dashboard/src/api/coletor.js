// Chamadas do coletor. Cada bipagem envia uma Idempotency-Key nova (UUID), para o reenvio ser seguro.
import { request } from './client.js';

const novaChave = () => globalThis.crypto.randomUUID();

const escrita = (token, caminho, corpo) =>
  request(caminho, { method: 'POST', token, body: corpo, headers: { 'Idempotency-Key': novaChave() } });

export const inicioColetor = (token) => request('/collector/inicio', { token });
export const sugestaoPosicao = (token) => request('/collector/sugestao', { token });
export const buscarColetor = (token, termo) =>
  request(`/collector/busca?q=${encodeURIComponent(termo)}`, { token });
export const carregarCaminhao = (token, { doca, lpn, endereco }) =>
  escrita(token, '/collector/carregamento', { doca, lpn, endereco });
export const enderecarLpn = (token, { lpn, destino }) =>
  escrita(token, '/collector/enderecamento', { lpn, destino });
export const transferirLpn = (token, { lpn, origem, destino }) =>
  escrita(token, '/collector/transferencia', { lpn, origem, destino });

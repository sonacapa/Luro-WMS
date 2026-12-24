// Avaria encontrada no armazém: a foto vai junto com o registro, para nunca existir avaria sem foto.
import { request } from './client.js';
import { criarMiniatura, emBase64 } from '../utils/foto.js';

export const consultarParaAvaria = (token, etiqueta) => request(`/collector/avaria/${encodeURIComponent(etiqueta)}`, { token });
export async function registrarAvariaNoArmazem(token, dados, foto, chave) {
  return request('/collector/avaria', { method: 'POST', token, body: { ...dados, foto: await emBase64(foto), miniatura: await emBase64(await criarMiniatura(foto)) }, headers: { 'Idempotency-Key': chave } });
}
export const listarAvarias = (token, etiqueta) => request(`/units/${encodeURIComponent(etiqueta)}/avarias`, { token });
export async function lerFotoAvaria(token, caminho, pequena = false) {
  const r = await fetch(`/api/v1${caminho}${pequena ? '?tamanho=miniatura' : ''}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error('Foto não disponível');
  return r.blob();
}

// Avaria encontrada no armazém: a foto vai junto com o registro, para nunca existir avaria sem foto.
import { request } from './client.js';

function emBase64(blob) {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).split(',')[1]);
    leitor.onerror = () => reject(new Error('Foto inválida'));
    leitor.readAsDataURL(blob);
  });
}
export const consultarParaAvaria = (token, etiqueta) => request(`/collector/avaria/${encodeURIComponent(etiqueta)}`, { token });
export async function registrarAvariaNoArmazem(token, dados, foto, chave) {
  return request('/collector/avaria', { method: 'POST', token, body: { ...dados, foto: await emBase64(foto) }, headers: { 'Idempotency-Key': chave } });
}
export const listarAvarias = (token, etiqueta) => request(`/units/${encodeURIComponent(etiqueta)}/avarias`, { token });
export async function lerFotoAvaria(token, caminho) {
  const r = await fetch(`/api/v1${caminho}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error('Foto não disponível');
  return r.blob();
}

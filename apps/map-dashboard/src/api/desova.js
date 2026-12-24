// Desova: painel (criar, listar, detalhe, liberar lacre, fechar) e coletor (lacre, etiquetas, divergências).
import { ApiError, request } from './client.js';
import { criarMiniatura, emBase64 } from '../utils/foto.js';

const chave = () => ({ 'Idempotency-Key': globalThis.crypto.randomUUID() });

export const listarDesovas = (token, filtro = 'todas') => request(`/devanning${filtro && filtro !== 'todas' ? `?filtro=${filtro}` : ''}`, { token });
// Finalizado há mais de 48 horas não vem na lista: só pelo número completo.
export const buscarFinalizados = (token, conteiner) => request(`/devanning?${new URLSearchParams({ filtro: 'fechadas', conteiner })}`, { token });
export const reverterDesova = (token, id) => request(`/devanning/${id}/revert`, { method: 'POST', token, body: {} });
export const criarDesova = (token, dados) => request('/devanning', { method: 'POST', token, body: dados });
export const detalheDesova = (token, id) => request(`/devanning/${id}`, { token });
export const liberarLacre = (token, id, dados) => request(`/devanning/${id}/release-seal`, { method: 'POST', token, body: dados });
export const fecharDesova = (token, id, dados) => request(`/devanning/${id}/close`, { method: 'POST', token, body: dados });

export const conferirLacre = (token, id, dados) => request(`/collector/desovas/${id}/lacre`, { method: 'POST', token, body: dados, headers: chave() });
export const gerarEtiqueta = (token, id, dados) => request(`/collector/desovas/${id}/etiquetas`, { method: 'POST', token, body: dados, headers: chave() });
export const cancelarEtiqueta = (token, id, lpn) => request(`/collector/desovas/${id}/etiquetas/${encodeURIComponent(lpn)}/cancelar`, { method: 'POST', token, body: {} });
export const registrarDivergencia = (token, id, dados) => request(`/collector/desovas/${id}/divergencias`, { method: 'POST', token, body: dados, headers: chave() });
export const gerarEtiquetasDosLotes = (token, id, lotes) => request(`/collector/desovas/${id}/etiquetas/lote`, { method: 'POST', token, body: { lotes }, headers: chave() });
export const romperLacre = (token, id) => request(`/collector/desovas/${id}/romper-lacre`, { method: 'POST', token, body: {}, headers: chave() });
export const conferirEtiqueta = (token, id, dados) => request(`/collector/desovas/${id}/conferencia`, { method: 'POST', token, body: dados, headers: chave() });
export const cancelarDivergencia = (token, id, divergenciaId) => request(`/collector/desovas/${id}/divergencias/${divergenciaId}/cancelar`, { method: 'POST', token, body: {} });
export const confirmarDocumento = (token, id, dados) => request(`/devanning/${id}/documento`, { method: 'POST', token, body: dados });
export const retirarLiberacao = (token, id, motivo) => request(`/devanning/${id}/documento/retirar`, { method: 'POST', token, body: { motivo } });
export const medirAvaria = (token, id, avariaId, medidas) => request(`/collector/desovas/${id}/divergencias/${avariaId}/medicao`, { method: 'POST', token, body: medidas });
export const listarPendencias = (token) => request('/devanning/pendencias', { token });
export const regularizarPendencia = (token, id, resposta) => request(`/devanning/pendencias/${id}/regularizar`, { method: 'POST', token, body: { resposta } });
export const registrarPonto = (token, id, dados) => request(`/collector/desovas/${id}/vistoria`, { method: 'POST', token, body: dados });

async function requisitarFoto(caminho, opcoes) {
  let resposta;
  try { resposta = await fetch(`/api/v1${caminho}`, opcoes); } catch {
    throw new ApiError({ status: 0, code: 'SEM_CONEXAO', message: 'Sem conexão com o servidor. Verifique a rede e tente de novo.' });
  }
  if (resposta.ok) return resposta;
  const erro = await resposta.json().catch(() => null);
  throw new ApiError({ status: resposta.status, code: erro?.code ?? 'ERRO_DESCONHECIDO', message: erro?.title ?? 'Não foi possível concluir a operação com a foto.' });
}
export async function enviarFoto(token, id, { tipo, loteId, etiqueta, nota }, jpeg) {
  const miniatura = await criarMiniatura(jpeg);
  const busca = new URLSearchParams({ tipo, ...(loteId ? { lote: loteId } : {}), ...(etiqueta ? { etiqueta } : {}), ...(nota?.trim() ? { nota: nota.trim() } : {}) });
  const r = await requisitarFoto(`/collector/desovas/${id}/fotos?${busca}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ imagem: await emBase64(jpeg), miniatura: await emBase64(miniatura) }) });
  return { ...(await r.json()), miniatura };
}
export async function lerFoto(token, id, fotoId, pequena = false) {
  return (await requisitarFoto(`/devanning/${id}/fotos/${fotoId}${pequena ? '?tamanho=miniatura' : ''}`, { headers: { Authorization: `Bearer ${token}` } })).blob();
}

// Indicadores do TV: somente leitura.
import { ApiError } from './client.js';

const API_BASE = '/api/v1';

export async function fetchTodayKpis(token) {
  let response;
  try {
    response = await fetch(`${API_BASE}/tv/kpis/today`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new ApiError({
      status: 0,
      code: 'SEM_CONEXAO',
      message: 'Sem conexão com o servidor. Mostrando o último valor recebido.',
    });
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError({
      status: response.status,
      code: payload?.code ?? 'ERRO_DESCONHECIDO',
      message: payload?.title ?? 'Não foi possível atualizar os indicadores.',
    });
  }
  return payload;
}

// Carregamentos de hoje (detalhe dos cartões do TV).
export async function fetchTodayLoads(token) {
  const response = await fetch(`${API_BASE}/tv/carregamentos/today`, { headers: { Authorization: `Bearer ${token}` } });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError({ status: response.status, code: payload?.code ?? 'ERRO_DESCONHECIDO', message: payload?.title ?? 'Não foi possível carregar os carregamentos.' });
  }
  return payload;
}

// Desovas de hoje (aba Desovas do modo TV).
export async function fetchTodayDevanning(token) {
  const response = await fetch(`${API_BASE}/tv/desovas/today`, { headers: { Authorization: `Bearer ${token}` } });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError({ status: response.status, code: payload?.code ?? 'ERRO_DESCONHECIDO', message: payload?.title ?? 'Não foi possível carregar as desovas.' });
  }
  return payload;
}

// Docas do terminal: cadastro e quem está em cada uma agora.
import { useEffect, useState } from 'react';
import { request } from './client.js';

export const listarDocas = (token) => request('/docks', { token }).then((r) => r.docas);
export const criarDocas = (token, dados) => request('/docks', { method: 'POST', token, body: dados });
export const editarDoca = (token, id, dados) => request(`/docks/${id}`, { method: 'PATCH', token, body: dados });
export const excluirDoca = (token, id) => request(`/docks/${id}`, { method: 'DELETE', token });

// Docas que recebem contêiner. Sem conexão a lista fica vazia e o campo segue opcional.
export function useDocasDeDesova(token) {
  const [docas, setDocas] = useState([]);
  useEffect(() => { listarDocas(token).then((l) => setDocas(l.filter((d) => d.uso !== 'CARREGAMENTO').map((d) => d.doca))).catch(() => {}); }, [token]);
  return docas;
}

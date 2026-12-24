// Voltar do coletor: cada tela aberta dentro de uma opção registra como fechar a si mesma. O botão do topo e o do aparelho usam a mesma pilha.
import { useEffect, useRef } from 'react';

const pilha = [];

export function useVoltar(ativo, voltar) {
  const atual = useRef(voltar);
  useEffect(() => { atual.current = voltar; });
  useEffect(() => {
    if (!ativo) return undefined;
    const nivel = () => atual.current();
    pilha.push(nivel);
    return () => { pilha.splice(pilha.indexOf(nivel), 1); };
  }, [ativo]);
}

// Fecha só o nível mais interno. Devolve false quando não há nenhum aberto.
export function voltarUmNivel() {
  const nivel = pilha.at(-1);
  if (!nivel) return false;
  nivel();
  return true;
}

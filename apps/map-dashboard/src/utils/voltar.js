// Voltar do sistema. Cada nível aberto dentro de uma tela registra como fechar a si mesmo; o botão do topo e o do aparelho usam a mesma pilha.
import { useEffect, useRef } from 'react';

const pilha = [];

// `profundidade` 0 é o primeiro nível da tela (ex.: contêiner aberto); 1 é o que abre dentro dele. Fecha sempre o mais interno.
export function useVoltar(ativo, voltar, profundidade = 1) {
  const atual = useRef(voltar);
  useEffect(() => { atual.current = voltar; });
  useEffect(() => {
    if (!ativo) return undefined;
    const nivel = { profundidade, fechar: () => atual.current() };
    pilha.push(nivel);
    return () => { pilha.splice(pilha.indexOf(nivel), 1); };
  }, [ativo, profundidade]);
}

// Fecha só o nível mais interno. Devolve false quando não há nenhum aberto.
export function voltarUmNivel() {
  if (pilha.length === 0) return false;
  pilha.reduce((fundo, n) => (n.profundidade >= fundo.profundidade ? n : fundo)).fechar();
  return true;
}

// Botão voltar do aparelho: uma entrada extra no histórico impede que ele feche o sistema fora do início.
export function useVoltarDoAparelho(ativo, sairDaTela) {
  const sair = useRef(sairDaTela);
  useEffect(() => { sair.current = sairDaTela; });
  useEffect(() => {
    if (!ativo) return undefined;
    const marcar = () => { if (!window.history.state?.luro) window.history.pushState({ luro: true }, ''); };
    function aoVoltar() {
      // Com um aviso aberto o botão não faz nada: a pessoa responde ao aviso primeiro.
      if (!document.querySelector('dialog[open]') && !voltarUmNivel()) sair.current();
      marcar();
    }
    marcar();
    window.addEventListener('popstate', aoVoltar);
    return () => window.removeEventListener('popstate', aoVoltar);
  }, [ativo]);
}

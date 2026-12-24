// O bipe sempre cai no campo de leitura, mesmo depois de tocar num botão da tela. Não rouba tecla de outro campo nem do cartão de aviso.
import { useEffect } from 'react';

export function useLeitor(campo) {
  useEffect(() => {
    function aoDigitar(e) {
      if (e.key.length !== 1 || e.key === ' ' || e.ctrlKey || e.altKey || e.metaKey) return;
      if (!campo.current || document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
      campo.current.focus();
    }
    window.addEventListener('keydown', aoDigitar, true);
    return () => window.removeEventListener('keydown', aoDigitar, true);
  }, [campo]);
}

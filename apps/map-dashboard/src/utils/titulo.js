// Nome da tela na aba do navegador, sempre com a marca.
import { useEffect } from 'react';

export function useTituloDaAba(tela) {
  useEffect(() => { document.title = tela ? `${tela} · LuRo WMS` : 'LuRo WMS'; }, [tela]);
}

// Avisos e confirmações do sistema: sempre um cartão no centro da tela.
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import '../styles/dialogo.css';

// O leitor de código de barras digita rápido e termina com Enter. Esse Enter não pode apertar o botão do cartão.
const INTERVALO_DO_LEITOR_MS = 300;

// Sem `onCancelar` é só um aviso, com um botão. Com ele, a pessoa escolhe entre confirmar e cancelar.
export function CartaoCentral({ tom = 'pergunta', titulo, texto, rotulo = 'Confirmar', onConfirmar, onCancelar }) {
  const dialogo = useRef(null);
  const principal = useRef(null);
  const ultimaTecla = useRef(0);
  const id = useId();
  function segurarLeitor(e) {
    if (e.key === 'Tab' || e.key === 'Escape') return;
    if (e.key !== 'Enter') { ultimaTecla.current = Date.now(); return; }
    if (Date.now() - ultimaTecla.current < INTERVALO_DO_LEITOR_MS) e.preventDefault();
  }
  // useLayoutEffect: fecha antes de sair da página, e o navegador devolve o foco ao campo em que a pessoa estava.
  useLayoutEffect(() => {
    const el = dialogo.current;
    el.showModal();
    principal.current?.focus();
    return () => el.close();
  }, []);
  // Na pergunta o foco fica em Cancelar: o Enter do leitor de código de barras não pode confirmar sozinho.
  return (
    <dialog ref={dialogo} className={`dlg dlg--${tom}`} role="alertdialog" aria-labelledby={`${id}t`} aria-describedby={`${id}d`} onKeyDownCapture={segurarLeitor}
      onCancel={(e) => { e.preventDefault(); (onCancelar ?? onConfirmar)(); }}>
      <h2 id={`${id}t`}>{titulo}</h2>
      <p id={`${id}d`}>{texto}</p>
      <div className="dlg__botoes">
        {onCancelar && <button ref={principal} type="button" className="dlg__cancelar" onClick={onCancelar}>Cancelar</button>}
        <button ref={onCancelar ? null : principal} type="button" className="dlg__confirmar" onClick={onConfirmar}>{rotulo}</button>
      </div>
    </dialog>
  );
}

export function AvisoCentral({ texto, tom = 'erro', onFechar }) {
  if (!texto) return null;
  return <CartaoCentral key={texto} tom={tom} titulo={tom === 'erro' ? 'Atenção' : 'Registrado'} texto={texto} onConfirmar={onFechar} />;
}

let perguntar = null;
// Substitui o confirm do navegador: `if (!(await confirmar('...'))) return;`
export function confirmar(texto, titulo = 'Confirmar?', rotulo = 'Confirmar') {
  return new Promise((resolver) => { if (perguntar) perguntar({ texto, titulo, rotulo, resolver }); else resolver(false); });
}

// Fica uma vez só, na raiz do painel.
export function Confirmacoes() {
  const [fila, setFila] = useState([]);
  useEffect(() => {
    perguntar = (p) => setFila((f) => [...f, p]);
    return () => { perguntar = null; };
  }, []);
  const atual = fila[0];
  if (!atual) return null;
  const responder = (sim) => { atual.resolver(sim); setFila((f) => f.slice(1)); };
  return <CartaoCentral key={atual.texto} titulo={atual.titulo} rotulo={atual.rotulo} texto={atual.texto} onConfirmar={() => responder(true)} onCancelar={() => responder(false)} />;
}

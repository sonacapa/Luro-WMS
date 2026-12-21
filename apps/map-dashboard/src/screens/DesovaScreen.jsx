// Módulo Desova: fila de containers, lacre, coleta por etiqueta, avaria e inspeção de 7 pontos.
import { useState } from 'react';
import { Resultado } from './ColetorScreen.jsx';
import { VisaoDesova } from './ColetorDesova.jsx';

export function DesovaScreen({ session, onBack }) {
  const [resultado, setResultado] = useState(null);
  const [erroGeral, setErroGeral] = useState('');
  return (
    <div className="col-app">
      <header className="col-topo">
        <div>
          <strong>Desova</strong>
          <small>{session.user.fullName} · {session.user.role}</small>
        </div>
        <button type="button" className="col-sair" onClick={onBack}>Voltar</button>
      </header>
      {erroGeral && <p className="col-aviso" role="alert">{erroGeral}</p>}
      <VisaoDesova token={session.token} onResultado={setResultado} onErro={setErroGeral} />
      <Resultado resultado={resultado} onFechar={() => setResultado(null)} />
    </div>
  );
}

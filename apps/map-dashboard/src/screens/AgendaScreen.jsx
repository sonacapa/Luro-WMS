// Agendamentos: liberação dos contêineres para desova e carregamentos, em abas. Cada perfil vê só as suas.
import { useState } from 'react';
import { AgendamentosScreen } from './AgendamentosScreen.jsx';
import { DocumentacaoScreen } from './DocumentacaoScreen.jsx';
import '../styles/desova.css';

const TELAS = { desova: ['Desova', DocumentacaoScreen], carregamento: ['Carregamento', AgendamentosScreen] };

export function AgendaScreen({ abas, ...props }) {
  const [aba, setAba] = useState(abas[0]);
  const Tela = TELAS[aba][1];
  return (
    <>
      {abas.length > 1 && (
        <nav className="dsv-abas" aria-label="Tipo de agendamento">
          {abas.map((a) => <button key={a} type="button" aria-current={aba === a ? 'page' : undefined} onClick={() => setAba(a)}>{TELAS[a][0]}</button>)}
        </nav>
      )}
      <Tela {...props} />
    </>
  );
}

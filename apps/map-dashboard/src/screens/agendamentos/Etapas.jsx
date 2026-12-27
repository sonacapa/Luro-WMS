// Carregamentos do dia por etapa, na ordem em que o veículo anda, e as docas agora.
import { useState } from 'react';
import { STATUS_AGENDA, diaDe, porEtapa, textoDaDoca, tomDaDoca, tomDoStatus } from '../../utils/docas.js';
import { horaDe } from '../../utils/quando.js';

const MAX_NA_ETAPA = 12;
const curto = (iso) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });

function Etapa({ nome, vazio, itens, dia, escolhido, onEscolher }) {
  const [todos, setTodos] = useState(false);
  return (
    <section className="et__coluna" aria-label={nome}>
      <h2>{nome} <span>{itens.length}</span></h2>
      {itens.length === 0 && <p className="dsv-nota">{vazio}</p>}
      {(todos ? itens : itens.slice(0, MAX_NA_ETAPA)).map((a) => (
        <button key={a.agendamento} type="button" className="et__cartao" aria-pressed={escolhido === a.agendamento} onClick={() => onEscolher(a.agendamento)}>
          <span><strong>{a.placa}</strong><em>{diaDe(a.agendadoPara) === dia ? horaDe(a.agendadoPara) : `${curto(a.agendadoPara)}, ${horaDe(a.agendadoPara)}`}</em></span>
          <small>{a.transportadora ?? 'Sem transportadora'}</small>
          <span><i className={`selo selo--${tomDoStatus(a.status)}`}>{STATUS_AGENDA[a.status] ?? a.status}</i><small>{[a.doca, `${a.coletadas}/${a.etiquetas}`].filter(Boolean).join(', ')}</small></span>
        </button>
      ))}
      {itens.length > MAX_NA_ETAPA && !todos && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => setTodos(true)}>Ver os {itens.length}</button>}
    </section>
  );
}

export function Etapas({ lista, dia, hoje, escolhido, onEscolher }) {
  return <div className="et">{porEtapa(lista, dia, hoje).map((e) => <Etapa key={e.nome} {...e} dia={dia} escolhido={escolhido} onEscolher={onEscolher} />)}</div>;
}

// Quem está em cada doca neste momento. Terminal sem docas não mostra nada.
export function DocasAgora({ situacao }) {
  if (!situacao.temDocas || situacao.docas.length === 0) return null;
  return (
    <section className="et__docas" aria-labelledby="et-d">
      <h2 id="et-d">Docas agora</h2>
      <ul>{situacao.docas.map((d) => <li key={d.doca} className={`selo--${tomDaDoca(d)}`}><b>{d.doca}</b><small>{textoDaDoca(d)}</small></li>)}</ul>
    </section>
  );
}

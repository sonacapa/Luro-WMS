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

// Quem está em cada doca de carregamento neste momento. A cor fica só no ponto, para o olho achar o que está livre.
export function DocasAgora({ docas }) {
  if (docas.length === 0) return null;
  const livres = docas.filter((d) => !d.agendamento && !d.desova).length;
  return (
    <section className="et__docas" aria-labelledby="et-d">
      <h2 id="et-d">Docas de carregamento <span>{livres} {livres === 1 ? 'livre' : 'livres'} de {docas.length}</span></h2>
      <ul>{docas.map((d) => <li key={d.doca} className={`et__doca--${tomDaDoca(d)}`} title={textoDaDoca(d)}><b>{d.doca}</b><small>{d.agendamento ? d.placa : d.desova ? 'Em desova' : 'Livre'}</small></li>)}</ul>
    </section>
  );
}

// Todos os carregamentos, um por linha. Tocar abre a gaveta.
export function Lista({ lista, onEscolher }) {
  return (
    <section className="usr-card usr-card--tabela">
      <table className="usr-tabela et__tabela">
        <thead><tr><th>Placa</th><th>Situação</th><th>Agendado para</th><th>Transportadora</th><th>Doca</th><th className="usr-num">No veículo</th><th><span className="et__oculto">Abrir</span></th></tr></thead>
        <tbody>
          {lista.map((a) => (
            <tr key={a.agendamento}>
              <td data-rotulo="Placa"><b>{a.placa}</b></td>
              <td data-rotulo="Situação"><span className={`selo selo--${tomDoStatus(a.status)}`}>{STATUS_AGENDA[a.status] ?? a.status}</span></td>
              <td data-rotulo="Agendado para">{curto(a.agendadoPara)}, {horaDe(a.agendadoPara)}</td>
              <td data-rotulo="Transportadora">{a.transportadora ?? 'Não informada'}</td>
              <td data-rotulo="Doca">{a.doca ?? ''}</td>
              <td data-rotulo="No veículo" className="usr-num">{a.coletadas}/{a.etiquetas}</td>
              <td data-rotulo="Ações"><button type="button" className="usr-btn usr-btn--linha" aria-label={`Abrir ${a.placa}, ${a.agendamento}`} onClick={() => onEscolher(a.agendamento)}>Abrir</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

// Liberar o veículo que está no terminal. A doca é definida aqui: o sistema escolhe, a pessoa escolhe, ou sai sem doca.
import { useState } from 'react';
import { Filtro } from '../../components/Pecas.jsx';
import { liberavel, textoDaDoca } from '../../utils/docas.js';

const MODOS = [['AUTOMATICA', 'Automática'], ['ESCOLHIDA', 'Escolher'], ['SEM_DOCA', 'Sem doca']];

export function Liberar({ a, docas, onLiberar }) {
  const trocar = a.status === 'EM_DOCA';
  const [aberto, setAberto] = useState(!trocar);
  const [modo, setModo] = useState(trocar ? 'ESCOLHIDA' : 'AUTOMATICA');
  const [escolhida, setEscolhida] = useState('');
  // As livres de verdade primeiro; a que tem contêiner fica no fim, com o aviso.
  const opcoes = docas.filter((d) => liberavel(d) && d.doca !== a.doca).sort((x, y) => Boolean(x.desova) - Boolean(y.desova));
  const doca = opcoes.some((d) => d.doca === escolhida) ? escolhida : opcoes[0]?.doca ?? '';
  // Terminal sem doca de carregamento: não há o que escolher.
  if (docas.length === 0) return trocar ? null : <div className="veic__principal"><button type="button" className="usr-btn usr-btn--primario" onClick={() => onLiberar({ modo: 'SEM_DOCA' })}>Liberar para carregar</button></div>;
  if (!aberto) return <div className="veic__principal"><button type="button" className="usr-btn usr-btn--secundario" onClick={() => setAberto(true)}>Trocar doca</button></div>;
  return (
    <section className="veic__liberar" aria-label={trocar ? 'Trocar doca' : 'Liberar veículo'}>
      <h3>{trocar ? 'Trocar doca' : 'Em qual doca?'}</h3>
      <Filtro rotulo={`Doca para ${a.placa}`} opcoes={trocar ? MODOS.slice(1) : MODOS} valor={modo} onEscolher={setModo} />
      {modo === 'AUTOMATICA' && <p>O sistema usa a primeira doca de carregamento livre.</p>}
      {modo === 'SEM_DOCA' && <p>Libera para carregar sem ocupar doca.</p>}
      {modo === 'ESCOLHIDA' && (opcoes.length === 0 ? <p>Nenhuma outra doca livre agora.</p>
        : <select className="usr-input" aria-label="Doca" value={doca} onChange={(e) => setEscolhida(e.target.value)}>{opcoes.map((d) => <option key={d.doca} value={d.doca}>{d.doca}: {textoDaDoca(d)}</option>)}</select>)}
      <div className="veic__principal">
        <button type="button" className="usr-btn usr-btn--primario" disabled={modo === 'ESCOLHIDA' && !doca} onClick={() => onLiberar(modo === 'ESCOLHIDA' ? { modo, doca } : { modo })}>{trocar ? 'Trocar doca' : 'Liberar veículo'}</button>
        {trocar && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => setAberto(false)}>Desistir</button>}
      </div>
    </section>
  );
}

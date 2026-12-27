// Liberar o veículo que está no terminal. A doca é definida aqui: o sistema escolhe, a pessoa escolhe, ou sai sem doca.
import { useState } from 'react';
import { Filtro } from '../../components/Pecas.jsx';
import { liberavel, textoDaDoca } from '../../utils/docas.js';

const MODOS = [['AUTOMATICA', 'Automática'], ['ESCOLHIDA', 'Escolher doca'], ['SEM_DOCA', 'Sem doca']];

export function Liberar({ a, situacao, onLiberar }) {
  const trocar = a.status === 'EM_DOCA';
  const { temDocas, docas } = situacao;
  const [aberto, setAberto] = useState(!trocar);
  const [modo, setModo] = useState(trocar ? 'ESCOLHIDA' : 'AUTOMATICA');
  const [escolhida, setEscolhida] = useState('');
  // As livres de verdade primeiro; a que tem contêiner fica no fim, com o aviso.
  const opcoes = docas.filter((d) => liberavel(d) && d.doca !== a.doca).sort((x, y) => Boolean(x.desova) - Boolean(y.desova));
  const doca = opcoes.some((d) => d.doca === escolhida) ? escolhida : opcoes[0]?.doca ?? '';
  // Terminal sem docas: não há o que escolher.
  if (!temDocas) return trocar ? null : <button type="button" className="usr-btn usr-btn--primario" onClick={() => onLiberar({ modo: 'SEM_DOCA' })}>Liberar para carregar</button>;
  if (!aberto) return <button type="button" className="usr-btn usr-btn--secundario" onClick={() => setAberto(true)}>Trocar doca</button>;
  return (
    <div className="ag-liberar">
      <Filtro rotulo={`Doca para ${a.placa}`} opcoes={trocar ? MODOS.slice(1) : MODOS} valor={modo} onEscolher={setModo} />
      {modo === 'AUTOMATICA' && <p className="dsv-nota">O sistema escolhe a primeira doca livre, sem veículo e sem contêiner em desova.</p>}
      {modo === 'SEM_DOCA' && <p className="dsv-nota">O veículo é liberado para carregar sem ocupar doca.</p>}
      {modo === 'ESCOLHIDA' && (opcoes.length === 0 ? <p className="dsv-nota">Nenhuma outra doca livre agora.</p> : (
        <label className="usr-field">Doca<select className="usr-input" value={doca} onChange={(e) => setEscolhida(e.target.value)}>{opcoes.map((d) => <option key={d.doca} value={d.doca}>{d.doca}: {textoDaDoca(d)}</option>)}</select></label>
      ))}
      <div className="usr-acoes">
        <button type="button" className="usr-btn usr-btn--primario" disabled={modo === 'ESCOLHIDA' && !doca} onClick={() => onLiberar(modo === 'ESCOLHIDA' ? { modo, doca } : { modo })}>{trocar ? 'Trocar doca' : 'Liberar veículo'}</button>
        {trocar && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => setAberto(false)}>Desistir</button>}
      </div>
    </div>
  );
}

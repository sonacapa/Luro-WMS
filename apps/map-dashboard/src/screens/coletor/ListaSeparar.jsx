// O que falta separar, por veículo e na ordem de saída. O próximo endereço fica em destaque.
const MAX_PROXIMAS = 6;
const HORA = { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' };
const DIA = { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' };
function quando(iso) {
  const [d, hoje] = [new Date(iso), new Date()];
  const dia = d.toLocaleDateString('pt-BR', DIA);
  return dia === hoje.toLocaleDateString('pt-BR', DIA) ? d.toLocaleTimeString('pt-BR', HORA) : `${dia}, ${d.toLocaleTimeString('pt-BR', HORA)}`;
}

export function agruparPorVeiculo(itens) {
  const veiculos = new Map();
  for (const { agendamento, placa, doca, agendadoPara, ...etiqueta } of itens) {
    if (!veiculos.has(agendamento)) veiculos.set(agendamento, { agendamento, placa, doca, agendadoPara, etiquetas: [] });
    veiculos.get(agendamento).etiquetas.push(etiqueta);
  }
  return [...veiculos.values()];
}

const lugar = (e) => e.endereco ?? 'Sem posição';

export function ListaSeparar({ veiculos, veiculo, onEscolher }) {
  if (veiculos === null) return <p className="col-conteudo col-ajuda" role="status">Buscando o que falta separar…</p>;
  if (veiculos.length === 0) return <div className="col-conteudo col-conteudo--lista"><p className="col-vazio">Nada para separar agora. A carga aparece aqui quando a coordenação agenda a saída.</p></div>;
  const livres = veiculo?.etiquetas.filter((e) => !e.travada) ?? [];
  const travadas = veiculo ? veiculo.etiquetas.length - livres.length : 0;
  const [proxima, ...depois] = livres;
  return (
    <section className="col-conteudo col-conteudo--lista" aria-label="O que falta separar">
      <label className="col-campo"><span>Veículo</span>
        <select className="col-input" value={veiculo?.agendamento ?? ''} onChange={(e) => onEscolher(e.target.value || null)}>
          <option value="">Escolha o veículo ({veiculos.length})</option>
          {veiculos.map((v) => <option key={v.agendamento} value={v.agendamento}>{v.placa}, {quando(v.agendadoPara)}, {v.etiquetas.length === 1 ? 'falta 1' : `faltam ${v.etiquetas.length}`}</option>)}
        </select>
      </label>
      {proxima && (
        <div className="col-destino" aria-live="polite">
          <small>Vá para</small>
          <strong>{lugar(proxima)}</strong>
          <p>Pegue a etiqueta <b>{proxima.etiqueta}</b></p>
          <small>{[proxima.volumes && `${proxima.volumes} volume${proxima.volumes === 1 ? '' : 's'}`, proxima.lote && `lote ${proxima.lote}`].filter(Boolean).join(', ')}</small>
        </div>
      )}
      {travadas > 0 && <p className="col-alerta">{travadas === 1 ? '1 etiqueta deste veículo tem trava e não pode sair.' : `${travadas} etiquetas deste veículo têm trava e não podem sair.`} Avise a coordenação.</p>}
      {depois.length > 0 && (
        <details className="col-sugestoes">
          <summary>Depois desta, faltam {depois.length}</summary>
          <ul className="col-proximas">
            {depois.slice(0, MAX_PROXIMAS).map((e) => <li key={e.etiqueta}><b>{lugar(e)}</b><span>{e.etiqueta}</span></li>)}
          </ul>
          {depois.length > MAX_PROXIMAS && <p className="col-ajuda">E mais {depois.length - MAX_PROXIMAS}.</p>}
        </details>
      )}
    </section>
  );
}

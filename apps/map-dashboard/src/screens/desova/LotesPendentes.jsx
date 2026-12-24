// Lotes pendentes de regularização: pedidos ao despachante ou de packing list/BL, inclusive de contêiner já fechado.
import { useEffect, useState } from 'react';
import { listarPendencias, regularizarPendencia } from '../../api/desova.js';
import { Campo, Miniatura, quando } from './comum.jsx';
import { NOME_PEDIDO } from './FichaMarcante.jsx';

const MS_POR_DIA = 86400000;
function espera(iso) {
  const dias = Math.floor((Date.now() - new Date(iso).getTime()) / MS_POR_DIA);
  return dias === 0 ? 'Aberto hoje' : `Aberto há ${dias} dia${dias > 1 ? 's' : ''}`;
}

function Pendencia({ token, p, coordenacao, onAbrir, onRegularizar }) {
  const [resposta, setResposta] = useState(null);
  return (
    <article className="usr-card dsv-bl">
      <div className="dsv-item__linha"><strong className="dsv-codigo">Lote {p.lote}</strong><span className="usr-badge usr-badge--pendente">{espera(p.pedidoEm)}</span></div>
      <p className="dsv-bl__sub"><b>Solicitado: {NOME_PEDIDO[p.tipo]}</b><br />{p.observacao}</p>
      <p className="dsv-bl__sub">BL {p.houseBl} · {p.consignatario}<br />Contêiner {p.conteiner} · etiqueta {p.etiqueta}<br /><small>Por {p.pedidoPor}, {quando(p.pedidoEm)}</small></p>
      {p.fotos.length > 0 && <div className="dsv-foto">{p.fotos.map((f) => <Miniatura key={f.id} token={token} desovaId={p.desovaId} foto={f} />)}</div>}
      {resposta === null ? (
        <div className="usr-acoes dsv-botoes">
          <button type="button" className="usr-btn usr-btn--secundario" onClick={() => onAbrir(p.desovaId)}>Ver contêiner</button>
          {coordenacao && <button type="button" className="usr-btn usr-btn--primario" onClick={() => setResposta('')}>Regularizar</button>}
        </div>
      ) : (
        <form className="dsv-form" onSubmit={(e) => { e.preventDefault(); onRegularizar(p.id, resposta); }}>
          <Campo rotulo="Como foi regularizado (documento recebido ou quem identificou)" required autoFocus value={resposta} onChange={(e) => setResposta(e.target.value)} />
          <div className="usr-acoes dsv-botoes">
            <button type="button" className="usr-btn usr-btn--secundario" onClick={() => setResposta(null)}>Cancelar</button>
            <button type="submit" className="usr-btn usr-btn--primario">Liberar lote</button>
          </div>
        </form>
      )}
    </article>
  );
}

export function LotesPendentes({ token, coordenacao, onAbrir, onErro, onOk }) {
  const [lista, setLista] = useState(null);
  const [versao, setVersao] = useState(0);
  useEffect(() => {
    let ativo = true;
    listarPendencias(token).then((l) => ativo && setLista(l)).catch((e) => { if (ativo) { setLista([]); onErro(e); } });
    return () => { ativo = false; };
  }, [token, versao, onErro]);
  async function regularizar(id, resposta) {
    try { onOk((await regularizarPendencia(token, id, resposta)).mensagem); setVersao((v) => v + 1); } catch (e) { onErro(e); }
  }
  if (lista === null) return <p className="usr-aviso">Carregando…</p>;
  if (lista.length === 0) return <p className="usr-aviso">Nenhum lote pendente de regularização.</p>;
  return lista.map((p) => <Pendencia key={p.id} token={token} p={p} coordenacao={coordenacao} onAbrir={onAbrir} onRegularizar={regularizar} />);
}

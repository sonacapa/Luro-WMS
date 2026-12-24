// Fotos contínuas da desova: do contêiner cheio até vazio, uma a cada retirada, com o que saiu e quantos volumes já foram conferidos.
import { useState } from 'react';
import { Campo, FotoCampo, Miniatura, quando } from './comum.jsx';

const ULTIMAS = 3;
const ETAPA = { CHEIO: 'Contêiner cheio', PARCIAL: 'Durante a desova', VAZIO: 'Contêiner vazio' };

// Foto do vazio só vale se for depois da última etiqueta conferida.
export function temFotoVazio(desova) {
  const ultima = Math.max(0, ...desova.etiquetas.filter((e) => e.conferidaEm && e.status !== 'CANCELADA').map((e) => new Date(e.conferidaEm).getTime()));
  return desova.fotos.some((f) => f.tipo === 'DESOVA' && f.etapa === 'VAZIO' && new Date(f.tiradaEm).getTime() >= ultima);
}

// Foto que falta agora, ou null: depois de cada retirada e, no fim, a do contêiner vazio.
export function fotoQueFalta(desova) {
  if (desova.status === 'FECHADA') return null;
  if (desova.lotes.every((l) => l.conferido)) return temFotoVazio(desova) ? null : 'Fotografe o contêiner vazio para terminar.';
  const contado = desova.lotes.reduce((a, l) => a + l.contado, 0);
  const desdeUltima = contado - (desova.fotos.filter((f) => f.tipo === 'DESOVA').at(-1)?.volumesFora ?? 0);
  return desdeUltima > 0 ? `${desdeUltima} volume(s) conferido(s) desde a última foto. Fotografe o contêiner agora.` : null;
}

export function FotosDesova({ token, desova, onFoto, onErro }) {
  const [nota, setNota] = useState('');
  const [todas, setTodas] = useState(false);
  const fotos = desova.fotos.filter((f) => f.tipo === 'DESOVA');
  const tudoFora = desova.lotes.every((l) => l.conferido);
  const fechada = desova.status === 'FECHADA';
  const falta = fotoQueFalta(desova);
  const visiveis = todas ? fotos : fotos.slice(-ULTIMAS);
  return (
    <section className="usr-card dsv-form">
      <h2>Fotos do contêiner ({fotos.length})</h2>
      {falta ? <p className="usr-aviso usr-aviso--erro">{falta}</p> : !fechada && <p className="dsv-nota">{tudoFora ? 'Sequência completa, do contêiner cheio ao vazio.' : 'Tire uma foto a cada retirada, até o contêiner ficar vazio.'}</p>}
      {!fechada && !tudoFora && <Campo rotulo="O que saiu desde a última foto" placeholder="Ex.: 4 paletes" maxLength={200} value={nota} onChange={(e) => setNota(e.target.value)} />}
      {!fechada && <FotoCampo token={token} desova={desova} tipo="DESOVA" nota={nota} semLista rotulo={tudoFora ? 'contêiner vazio' : 'contêiner'} onFeito={(f) => { setNota(''); onFoto(f); }} onErro={onErro} />}
      <ol className="dsv-lista">
        {visiveis.map((f) => (
          <li key={f.id}>
            <span><b>{fotos.indexOf(f) + 1}. {ETAPA[f.etapa] ?? 'Desova'}</b><small>{f.nota ? `Saiu: ${f.nota} · ` : ''}{f.volumesFora ?? 0} vol. conferidos · {f.tiradaPor}, {quando(f.tiradaEm)}</small></span>
            <Miniatura token={token} desovaId={desova.id} foto={f} />
          </li>
        ))}
      </ol>
      {fotos.length > ULTIMAS && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => setTodas(!todas)}>{todas ? 'Ver só as últimas' : `Ver todas as ${fotos.length} fotos`}</button>}
    </section>
  );
}

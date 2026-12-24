// Lista simples dos BLs na conferência: uma linha por BL. Tocar abre os detalhes.

// O que ainda falta no BL depois de contar os volumes. Vazio e conferido = BL terminado.
export function faltaNoBl(desova, lote) {
  const temFoto = (teste) => desova.fotos.some(teste);
  const avarias = desova.divergencias.filter((d) => d.houseBl === lote.houseBl && d.tipo === 'AVARIA' && d.etiqueta);
  const incompleta = avarias.some((d) => [d.peso, d.comprimento, d.largura, d.altura].some((v) => v === null) || !temFoto((f) => f.tipo === 'AVARIA' && f.etiqueta === d.etiqueta));
  return [
    lote.conferidas > 0 && !temFoto((f) => f.tipo === 'CARGA' && f.loteId === lote.id) && 'Falta foto da carga',
    incompleta && 'Avaria incompleta',
  ].filter(Boolean);
}
export const blTerminado = (desova, lote) => lote.conferido && faltaNoBl(desova, lote).length === 0;

function situacao(desova, lote) {
  if (!lote.conferido) return lote.diferenca > 0 ? `Passou ${lote.diferenca}` : `Faltam ${-lote.diferenca}`;
  return faltaNoBl(desova, lote)[0] ?? (lote.pendencias.length > 0 ? 'Lote pendente' : 'Conferido');
}

export function SeloBl({ desova, lote }) {
  const ok = blTerminado(desova, lote) && lote.pendencias.length === 0;
  return <span className={`usr-badge ${ok ? 'usr-badge--ativo' : 'usr-badge--pendente'}`}>{situacao(desova, lote)}</span>;
}

export function ListaBls({ desova, lotes, vazio, onAbrir }) {
  if (lotes.length === 0) return <p className="usr-aviso">{vazio}</p>;
  return (
    <ul className="dsv-linhas">
      {lotes.map((l) => (
        <li key={l.id}>
          <button type="button" onClick={() => onAbrir(l.id)}>
            <span><strong className="dsv-codigo">{l.houseBl}</strong><small>Lote {l.lote}</small></span>
            <span className="dsv-linhas__fim"><b>{l.contado}/{l.declarado}</b><SeloBl desova={desova} lote={l} /></span>
          </button>
        </li>
      ))}
    </ul>
  );
}

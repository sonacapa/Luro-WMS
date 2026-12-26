// Quadro das docas do dia: linha do tempo no computador e lista por doca no celular. Tocar num bloco mostra o detalhe.
import { useEffect, useRef } from 'react';
import { diaDe, faixaDeHoras, horaDe, linhasDeDoca } from '../../utils/docas.js';

const hora = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

export function QuadroDocas({ blocos, docas, dia, agora, escolhido, onEscolher }) {
  const { inicio, fim, horas } = faixaDeHoras(blocos);
  const linhas = linhasDeDoca(blocos, docas);
  const parte = (h) => `${((h - inicio) / (fim - inicio)) * 100}%`;
  const agoraH = diaDe(agora) === dia ? horaDe(agora) : null;
  const mostraAgora = agoraH !== null && agoraH >= inicio && agoraH <= fim;
  // Em tela estreita o quadro rola de lado: abre já na hora atual.
  const rolagem = useRef(null);
  useEffect(() => {
    const el = rolagem.current;
    if (el && mostraAgora) el.scrollLeft = Math.max(0, ((agoraH - inicio) / (fim - inicio)) * el.scrollWidth - el.clientWidth / 2);
  }, [dia]);
  if (linhas.length === 0) return <p className="usr-aviso">Nada marcado para este dia.</p>;
  return (
    <div className="qd" ref={rolagem}>
      <div className="qd__dentro" style={{ '--horas': horas.length }}>
        <div className="qd__horas" aria-hidden="true">{horas.map((h) => <span key={h}>{h}:00</span>)}</div>
        {linhas.map((l) => (
          <section key={l.doca} className="qd__linha" aria-label={l.doca} style={{ '--trilhas': l.trilhas }}>
            <h3>{l.doca}</h3>
            <div className="qd__pista">
              {mostraAgora && <i className="qd__agora" style={{ left: parte(agoraH) }} aria-hidden="true" />}
              {l.itens.map((b) => (
                <button key={b.id} type="button" className={`qd__bloco selo--${b.tom}`} aria-pressed={escolhido === b.id} title={`${b.titulo}, ${hora(b.inicio)}. ${b.texto}`}
                  style={{ '--x': parte(b.inicio), '--w': `${(Math.min(b.horas, fim - b.inicio) / (fim - inicio)) * 100}%`, '--trilha': b.trilha }} onClick={() => onEscolher(b)}>
                  <strong>{b.titulo}</strong><span><em>{hora(b.inicio)}, </em>{b.texto}</span>
                </button>
              ))}
              {l.itens.length === 0 && <span className="qd__livre">Sem agendamento</span>}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

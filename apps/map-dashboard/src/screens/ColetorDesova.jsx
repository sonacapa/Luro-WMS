// Desova no coletor: escolher o contêiner, conferir o lacre, contar por lote gerando etiquetas e registrar divergências.
import { useCallback, useEffect, useState } from 'react';
import {
  cancelarEtiqueta, conferirLacre, desovasAbertas, detalheDesova, gerarEtiqueta, registrarDivergencia,
} from '../api/desova.js';
import { EtiquetaVolume } from '../components/CodigoBarras.jsx';
import { mensagemDe } from './ColetorCarregamento.jsx';

function Lacre({ token, desova, onResultado, onFeito }) {
  const [lacre, setLacre] = useState('');
  const [rompido, setRompido] = useState(false);
  async function conferir() {
    try {
      const r = await conferirLacre(token, desova.id, { lacre, rompido });
      onResultado({ ok: r.resultado === 'ALLOW', texto: r.mensagem });
      onFeito();
    } catch (error) { onResultado({ ok: false, texto: mensagemDe(error) }); }
  }
  return (
    <div className="col-acoes">
      <p className="col-ajuda">Bipe ou digite o lacre que está na porta do contêiner antes de abrir.</p>
      <input className="col-input" value={lacre} onChange={(e) => setLacre(e.target.value.toUpperCase())} placeholder="Lacre encontrado" autoFocus />
      <label className="col-ajuda"><input type="checkbox" checked={rompido} onChange={(e) => setRompido(e.target.checked)} /> Lacre rompido ou violado</label>
      <button type="button" className="col-botao" onClick={conferir}>Conferir lacre</button>
    </div>
  );
}

function Contagem({ token, desova, detalhe, onResultado, onFeito }) {
  const [loteId, setLoteId] = useState(detalhe.lotes[0]?.id ?? null);
  const [volumes, setVolumes] = useState('1');
  const [ultima, setUltima] = useState(null);
  const [div, setDiv] = useState({ tipo: 'FALTA', quantidade: '1', observacao: '', etiqueta: '' });
  const lote = detalhe.lotes.find((l) => l.id === loteId);

  async function gerar() {
    try {
      const r = await gerarEtiqueta(token, desova.id, { loteId, volumes: Number(volumes) });
      if (r.resultado === 'ALLOW') {
        setUltima({ ...r, volumes: Number(volumes), conteiner: desova.conteiner });
        setVolumes('1');
        onFeito();
      } else onResultado({ ok: false, texto: r.mensagem });
    } catch (error) { onResultado({ ok: false, texto: mensagemDe(error) }); }
  }
  async function cancelarUltima() {
    try { await cancelarEtiqueta(token, desova.id, ultima.etiqueta); setUltima(null); onResultado({ ok: true, texto: 'Etiqueta cancelada.' }); onFeito(); } catch (error) { onResultado({ ok: false, texto: mensagemDe(error) }); }
  }
  async function divergencia() {
    try {
      const r = await registrarDivergencia(token, desova.id, { ...div, loteId, quantidade: Number(div.quantidade) });
      onResultado({ ok: r.resultado === 'ALLOW', texto: r.mensagem });
      if (r.resultado === 'ALLOW') { setDiv({ tipo: 'FALTA', quantidade: '1', observacao: '', etiqueta: '' }); onFeito(); }
    } catch (error) { onResultado({ ok: false, texto: mensagemDe(error) }); }
  }

  return (
    <>
      <div className="col-campo">
        <span>Lote (BL house)</span>
        <div className="col-chips">
          {detalhe.lotes.map((l) => (
            <button key={l.id} type="button" className={`col-chip${l.id === loteId ? ' col-chip--ativa' : ''}`} onClick={() => setLoteId(l.id)}>
              {l.houseBl} <small>{l.contado}/{l.declarado} · {l.regime}</small>
            </button>
          ))}
        </div>
      </div>
      {lote && (
        <>
          <p className="col-ajuda">{lote.consignatario} · contado <b>{lote.contado}</b> de <b>{lote.declarado}</b> volumes</p>
          <label className="col-campo"><span>Volumes nesta etiqueta</span>
            <input className="col-input" type="number" min="1" value={volumes} onChange={(e) => setVolumes(e.target.value)} />
          </label>
          <button type="button" className="col-botao" onClick={gerar}>Gerar etiqueta</button>
        </>
      )}
      {ultima && (
        <div className="col-acoes">
          <EtiquetaVolume etiqueta={ultima} />
          <div className="col-acoes-linha">
            <button type="button" className="col-botao" onClick={() => window.print()}>Imprimir</button>
            <button type="button" className="col-botao col-botao--secundario" onClick={cancelarUltima}>Cancelar esta etiqueta</button>
          </div>
        </div>
      )}
      <h2 className="col-subtitulo">Divergência no lote</h2>
      <div className="col-acoes">
        <select className="col-input" value={div.tipo} onChange={(e) => setDiv((d) => ({ ...d, tipo: e.target.value }))}>
          <option value="FALTA">Falta</option><option value="SOBRA">Sobra</option><option value="AVARIA">Avaria</option>
        </select>
        <input className="col-input" type="number" min="1" value={div.quantidade} onChange={(e) => setDiv((d) => ({ ...d, quantidade: e.target.value }))} placeholder="Quantidade de volumes" />
        <input className="col-input" value={div.observacao} onChange={(e) => setDiv((d) => ({ ...d, observacao: e.target.value }))} placeholder={div.tipo === 'AVARIA' ? 'Descreva a avaria (obrigatório)' : 'Observação'} />
        {div.tipo === 'AVARIA' && <input className="col-input" value={div.etiqueta} onChange={(e) => setDiv((d) => ({ ...d, etiqueta: e.target.value.toUpperCase() }))} placeholder="Etiqueta do volume avariado (bipe)" />}
        <button type="button" className="col-botao col-botao--secundario" onClick={divergencia}>Registrar divergência</button>
      </div>
    </>
  );
}

export function VisaoDesova({ token, onResultado, onErro }) {
  const [lista, setLista] = useState(null);
  const [desova, setDesova] = useState(null);
  const [detalhe, setDetalhe] = useState(null);

  const carregarLista = useCallback(() => desovasAbertas(token).then(setLista).catch((e) => onErro(mensagemDe(e))), [token, onErro]);
  const carregarDetalhe = useCallback(() => desova && detalheDesova(token, desova.id).then(setDetalhe).catch((e) => onErro(mensagemDe(e))), [token, desova, onErro]);
  useEffect(() => { carregarLista(); }, [carregarLista]);
  useEffect(() => { carregarDetalhe(); }, [carregarDetalhe]);

  if (!desova) {
    return (
      <section className="col-conteudo" aria-label="Desovas abertas">
        <h1 className="col-titulo">Desova</h1>
        <p className="col-ajuda">Contêineres liberados para desova.</p>
        {lista === null && <p className="col-ajuda">Carregando…</p>}
        {lista && lista.length === 0 && <p className="col-ajuda">Nenhuma desova aberta.</p>}
        <ul className="col-lista">
          {(lista ?? []).map((s) => (
            <li key={s.id}>
              <strong>{s.conteiner}</strong>
              <span>BL master {s.masterBl} · {s.lotes} lote(s) · {s.contado}/{s.declarado} volumes{s.doca ? ` · ${s.doca}` : ''}</span>
              <button type="button" className="col-botao" onClick={() => setDesova(s)}>Abrir</button>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <section className="col-conteudo" aria-label="Desova do contêiner">
      <button type="button" className="col-botao col-botao--secundario" onClick={() => { setDesova(null); setDetalhe(null); carregarLista(); }}>Voltar</button>
      <h1 className="col-titulo">{desova.conteiner}</h1>
      {!detalhe && <p className="col-ajuda">Carregando…</p>}
      {detalhe?.status === 'AGUARDANDO_LACRE' && <Lacre token={token} desova={desova} onResultado={onResultado} onFeito={carregarDetalhe} />}
      {detalhe?.status === 'LACRE_DIVERGENTE' && <p className="col-alerta">Lacre divergente. Desova travada até o coordenador liberar com o fiscal no painel.</p>}
      {detalhe?.status === 'EM_ANDAMENTO' && <Contagem token={token} desova={desova} detalhe={detalhe} onResultado={onResultado} onFeito={carregarDetalhe} />}
      {detalhe?.status === 'FECHADA' && <p className="col-ajuda">Desova fechada. As etiquetas seguem para o endereçamento.</p>}
    </section>
  );
}

// Reimprimir etiquetas perdidas ou danificadas: acha o lote, marca quais (ou todas), diz o motivo e imprime. O código continua o mesmo.
import { useEffect, useRef, useState } from 'react';
import { ApiError, request } from '../api/client.js';
import { Cabecalho } from '../components/Cabecalho.jsx';
import { FolhaEtiquetas } from '../components/CodigoBarras.jsx';
import { AvisoCentral, confirmar } from '../components/Dialogo.jsx';
import { STATUS_CARGA, contarVolumes } from '../utils/carga.js';
import { lugarEmLinha } from '../utils/mapa.js';
import { MOTIVOS_REIMPRESSAO } from '../utils/acoes.js';
import '../styles/usuarios.css';
import '../styles/reimpressao.css';

const MUITAS = 50;
const contar = (n) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'etiqueta' : 'etiquetas'}`;
const mensagem = (e) => (e instanceof ApiError ? e.message : 'Não foi possível concluir a operação.');

export function ReimpressaoScreen({ session, alvo, onSessionExpired }) {
  const { token } = session;
  const [busca, setBusca] = useState(alvo ?? '');
  const [achados, setAchados] = useState(null);
  const [lote, setLote] = useState(null);
  const [etiquetas, setEtiquetas] = useState(null);
  const [marcadas, setMarcadas] = useState(() => new Set());
  const [filtro, setFiltro] = useState('');
  const [motivo, setMotivo] = useState('PERDIDA');
  const [observacao, setObservacao] = useState('');
  const [folha, setFolha] = useState(null);
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const pedido = useRef(0);

  function falhou(e) { if (e instanceof ApiError && e.status === 401) onSessionExpired(); else setAviso(mensagem(e)); }
  // `marcar`: a etiqueta bipada já vem escolhida.
  async function abrir(l, marcar) {
    pedido.current += 1;
    const meu = pedido.current;
    setLote(l); setEtiquetas(null); setFiltro(''); setMarcadas(new Set());
    try {
      const r = await request(`/labels?${new URLSearchParams({ lote: l.lote })}`, { token });
      if (pedido.current !== meu) return;
      setEtiquetas(r.etiquetas);
      if (r.etiquetas.some((e) => e.etiqueta === marcar)) setMarcadas(new Set([marcar]));
    } catch (e) { if (pedido.current === meu) { setLote(null); falhou(e); } }
  }
  async function buscar(termo) {
    const t = termo.trim();
    if (!t) return;
    pedido.current += 1;
    const meu = pedido.current;
    setLote(null); setAchados(null);
    try {
      const r = await request(`/labels/lots?${new URLSearchParams({ busca: t })}`, { token });
      if (pedido.current !== meu) return;
      setAchados(r);
      if (r.lotes.length === 1) abrir(r.lotes[0], t.toUpperCase());
    } catch (e) { if (pedido.current === meu) falhou(e); }
  }
  useEffect(() => { if (alvo) buscar(alvo); }, [alvo]);

  const termo = filtro.trim().toUpperCase();
  const visiveis = (etiquetas ?? []).filter((e) => !termo || e.etiqueta.includes(termo));
  const todas = visiveis.length > 0 && visiveis.every((e) => marcadas.has(e.etiqueta));
  const alternar = (codigos, marcar) => setMarcadas((m) => { const n = new Set(m); codigos.forEach((c) => (marcar ? n.add(c) : n.delete(c))); return n; });

  async function imprimir() {
    if (ocupado) return;
    if (motivo === 'OUTRO' && !observacao.trim()) { setAviso('Escreva o motivo da reimpressão.'); return; }
    if (marcadas.size > MUITAS && !(await confirmar(`Vão sair ${contar(marcadas.size)}, uma por folha. Continuar?`, 'Reimprimir?', 'Reimprimir'))) return;
    setOcupado(true);
    try {
      const r = await request('/labels/reprint', { method: 'POST', token, body: { etiquetas: [...marcadas], motivo, observacao: observacao.trim() || undefined } });
      const vias = new Map(r.etiquetas.map((e) => [e.etiqueta, e.vias]));
      setEtiquetas((l) => l.map((e) => (vias.has(e.etiqueta) ? { ...e, vias: vias.get(e.etiqueta) } : e)));
      setMarcadas(new Set());
      setFolha(r.etiquetas);
    } catch (e) { falhou(e); } finally { setOcupado(false); }
  }

  return (
    <>
      <Cabecalho titulo="Reimprimir etiquetas" subtitulo="Para etiqueta perdida ou danificada. O código continua o mesmo." />
      <main className="usr-page">
        <form className="usr-filtros" onSubmit={(e) => { e.preventDefault(); buscar(busca); }}>
          <label className="usr-field usr-field--busca">Lote, etiqueta, BL ou contêiner<input className="usr-input" type="search" autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} minLength={3} required value={busca} onChange={(e) => setBusca(e.target.value)} /></label>
          <button type="submit" className="usr-btn usr-btn--primario">Buscar</button>
        </form>
        {!lote && achados?.lotes.length === 0 && <p className="usr-aviso">Nenhum lote no terminal com esse número. Carga que já saiu não reimprime etiqueta.</p>}
        {!lote && achados?.lotes.length > 0 && (
          <section className="usr-card rei-lotes" aria-label="Lotes encontrados">
            {achados.lotes.map((l) => <button key={l.lote} type="button" onClick={() => abrir(l)}><b>Lote {l.lote}</b><span>{[l.consignatario, l.houseBl && `BL ${l.houseBl}`, l.conteiner].filter(Boolean).join(', ')}</span><small>{contar(l.etiquetas)}</small></button>)}
            {achados.temMais && <p className="usr-nota">Há mais lotes. Digite mais números para achar.</p>}
          </section>
        )}
        {lote && (
          <section className="usr-card rei">
            <div className="rei__topo">
              <div><h2>Lote {lote.lote}</h2><p className="usr-nota">{[lote.consignatario, lote.houseBl && `BL ${lote.houseBl}`, lote.conteiner].filter(Boolean).join(', ')}</p></div>
              {achados?.lotes.length > 1 && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => { pedido.current += 1; setLote(null); }}>Escolher outro lote</button>}
            </div>
            {!etiquetas ? <p className="usr-aviso">Carregando…</p> : (
              <>
                <div className="rei__acoes">
                  <label className="rei__todas"><input type="checkbox" checked={todas} onChange={() => alternar(visiveis.map((e) => e.etiqueta), !todas)} />{termo ? `Marcar as ${visiveis.length} da busca` : `Marcar todas as ${etiquetas.length}`}</label>
                  {etiquetas.length > 8 && <input className="usr-input" type="search" aria-label="Achar etiqueta neste lote" placeholder="Achar etiqueta neste lote" value={filtro} onChange={(e) => setFiltro(e.target.value)} />}
                </div>
                <div className="rei__lista">
                  {visiveis.map((e) => (
                    <label key={e.etiqueta}>
                      <input type="checkbox" checked={marcadas.has(e.etiqueta)} onChange={() => alternar([e.etiqueta], !marcadas.has(e.etiqueta))} />
                      <b>{e.etiqueta}</b>
                      <span>{e.aguardaConferencia ? 'Volumes a conferir' : contarVolumes(e.volumes)}</span>
                      <span>{e.endereco ? lugarEmLinha(e.endereco) : STATUS_CARGA[e.status] ?? e.status}</span>
                      <small>{e.vias > 1 ? `Já tem ${e.vias} vias` : ''}</small>
                    </label>
                  ))}
                  {visiveis.length === 0 && <p className="usr-nota">Nenhuma etiqueta com esse número neste lote.</p>}
                </div>
                <div className="rei__fim">
                  <label className="usr-field">Motivo<select className="usr-input" value={motivo} onChange={(e) => setMotivo(e.target.value)}>{Object.entries(MOTIVOS_REIMPRESSAO).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
                  <label className="usr-field rei__obs">{motivo === 'OUTRO' ? 'Qual motivo' : 'Observação (opcional)'}<input className="usr-input" maxLength={200} value={observacao} onChange={(e) => setObservacao(e.target.value)} /></label>
                  <button type="button" className="usr-btn usr-btn--primario" disabled={marcadas.size === 0 || ocupado} onClick={imprimir}>{marcadas.size === 0 ? 'Marque as etiquetas' : `Reimprimir ${contar(marcadas.size)}`}</button>
                </div>
                <p className="usr-nota">Se a etiqueta antiga aparecer, descarte. Duas etiquetas iguais em volumes diferentes confundem a conferência.</p>
              </>
            )}
          </section>
        )}
        {folha && <FolhaEtiquetas etiquetas={folha} />}
        <AvisoCentral texto={aviso} onFechar={() => setAviso('')} />
      </main>
    </>
  );
}

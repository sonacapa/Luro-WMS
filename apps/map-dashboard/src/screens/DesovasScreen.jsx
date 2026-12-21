// Desovas (painel): criar a desova do contêiner com os lotes (BL house), acompanhar a contagem e fechar.
import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client.js';
import { criarDesova, detalheDesova, fecharDesova, liberarLacre, listarDesovas, reverterDesova } from '../api/desova.js';
import { ajudaConteiner } from '../utils/conteiner.js';
import '../styles/usuarios.css';

const REGIMES = ['DTA', 'IMPORTACAO', 'ENTREPOSTO', 'TRANSBORDO', 'NACIONAL'];
const STATUS = { AGUARDANDO_LACRE: 'Aguardando lacre', LACRE_DIVERGENTE: 'Lacre divergente', EM_ANDAMENTO: 'Em andamento', FECHADA: 'Fechada' };
const mensagem = (e) => (e instanceof ApiError ? e.message : 'Não foi possível concluir a operação.');
const LOTE_VAZIO = { houseBl: '', ceHouse: '', consignatario: '', cnpj: '', regime: 'DTA', quantidade: '', especie: 'CAIXA' };

function NovaDesova({ token, onCriada, onErro }) {
  const vazio = { conteiner: '', masterBl: '', ceMaster: '', lacreOrigem: '', lacreAduaneiro: '', doca: '', previsto: '' };
  const [d, setD] = useState(vazio);
  const [lotes, setLotes] = useState([{ ...LOTE_VAZIO }]);
  const alterar = (c) => (e) => setD((x) => ({ ...x, [c]: e.target.value }));
  const alterarLote = (i, c) => (e) => setLotes((ls) => ls.map((l, j) => (j === i ? { ...l, [c]: e.target.value } : l)));

  async function enviar(e) {
    e.preventDefault();
    try {
      await criarDesova(token, {
        ...d, previsto: d.previsto ? new Date(d.previsto).toISOString() : null,
        lotes: lotes.map((l) => ({ ...l, quantidade: Number(l.quantidade) })),
      });
      setD(vazio); setLotes([{ ...LOTE_VAZIO }]);
      onCriada('Desova criada. O conferente já pode conferir o lacre no coletor.');
    } catch (error) { onErro(mensagem(error)); }
  }

  return (
    <section className="usr-card">
      <h2>Nova desova</h2>
      <form onSubmit={enviar} autoComplete="off" className="dsv-form">
        <div className="usr-form-grid usr-form-grid--agenda">
          <label className="usr-field">Contêiner<input className="usr-input" value={d.conteiner} onChange={alterar('conteiner')} required placeholder="MSCU1234503" />
            {d.conteiner && <small className={ajudaConteiner(d.conteiner).ok ? 'dsv-ok' : 'dsv-erro'}>{ajudaConteiner(d.conteiner).texto}</small>}
          </label>
          <label className="usr-field">BL master<input className="usr-input" value={d.masterBl} onChange={alterar('masterBl')} required /></label>
          <label className="usr-field">CE-Mercante master<input className="usr-input" value={d.ceMaster} onChange={alterar('ceMaster')} required /></label>
          <label className="usr-field">Lacre de origem (armador)<input className="usr-input" value={d.lacreOrigem} onChange={alterar('lacreOrigem')} required /></label>
          <label className="usr-field">Lacre aduaneiro (se houver)<input className="usr-input" value={d.lacreAduaneiro} onChange={alterar('lacreAduaneiro')} /></label>
          <label className="usr-field">Doca<input className="usr-input" value={d.doca} onChange={alterar('doca')} placeholder="DOCA-01" /></label>
          <label className="usr-field">Previsto para<input className="usr-input" type="datetime-local" value={d.previsto} onChange={alterar('previsto')} /></label>
        </div>
        <h3 className="dsv-subtitulo">Lotes (um por BL house)</h3>
        {lotes.map((l, i) => (
          <div key={i} className="dsv-lote">
            <label className="usr-field">BL house<input className="usr-input" value={l.houseBl} onChange={alterarLote(i, 'houseBl')} required /></label>
            <label className="usr-field">CE house<input className="usr-input" value={l.ceHouse} onChange={alterarLote(i, 'ceHouse')} required /></label>
            <label className="usr-field">Consignatário<input className="usr-input" value={l.consignatario} onChange={alterarLote(i, 'consignatario')} required /></label>
            <label className="usr-field">CNPJ<input className="usr-input" value={l.cnpj} onChange={alterarLote(i, 'cnpj')} /></label>
            <label className="usr-field">Regime
              <select className="usr-input" value={l.regime} onChange={alterarLote(i, 'regime')}>{REGIMES.map((r) => <option key={r}>{r}</option>)}</select>
            </label>
            <label className="usr-field">Volumes declarados<input className="usr-input" type="number" min="1" value={l.quantidade} onChange={alterarLote(i, 'quantidade')} required /></label>
            <label className="usr-field">Espécie<input className="usr-input" value={l.especie} onChange={alterarLote(i, 'especie')} /></label>
            {lotes.length > 1 && <button type="button" className="usr-btn usr-btn--perigo" onClick={() => setLotes((ls) => ls.filter((_, j) => j !== i))}>Remover</button>}
          </div>
        ))}
        <div className="usr-acoes">
          <button type="button" className="usr-btn usr-btn--secundario" onClick={() => setLotes((ls) => [...ls, { ...LOTE_VAZIO }])}>+ Adicionar lote</button>
          <button type="submit" className="usr-btn usr-btn--primario">Criar desova</button>
        </div>
      </form>
    </section>
  );
}

function Detalhe({ token, id, podeConduzir, podeReverter, onAviso, onVoltar }) {
  const [d, setD] = useState(null);
  const [fiscal, setFiscal] = useState('');
  const [motivo, setMotivo] = useState('');
  const [justificativa, setJustificativa] = useState('');
  const carregar = useCallback(() => detalheDesova(token, id).then(setD).catch((e) => onAviso('erro', mensagem(e))), [token, id, onAviso]);
  useEffect(() => { carregar(); }, [carregar]);
  if (!d) return <p className="usr-aviso">Carregando…</p>;

  async function reverter() {
    if (!window.confirm('Voltar esta desova ao status anterior? Etiquetas ainda não endereçadas serão canceladas (ficam no histórico).')) return;
    try { const r = await reverterDesova(token, id); onAviso('info', r.mensagem); carregar(); } catch (error) { onAviso('erro', mensagem(error)); }
  }

  async function liberar(e) {
    e.preventDefault();
    try { await liberarLacre(token, id, { fiscal, motivo }); onAviso('info', 'Lacre liberado. A contagem pode seguir.'); carregar(); } catch (error) { onAviso('erro', mensagem(error)); }
  }
  async function fechar(e) {
    e.preventDefault();
    try {
      const r = await fecharDesova(token, id, { justificativa });
      onAviso(r.resultado === 'ALLOW' ? 'info' : 'erro', r.mensagem); carregar();
    } catch (error) { onAviso('erro', mensagem(error)); }
  }

  return (
    <>
      <section className="usr-card">
        <div className="usr-header">
          <h2>{d.conteiner} · {STATUS[d.status] ?? d.status}</h2>
          <div className="usr-acoes">
            {podeReverter && d.status !== 'AGUARDANDO_LACRE' && <button type="button" className="usr-btn usr-btn--perigo" onClick={reverter}>Voltar status anterior</button>}
            <button type="button" className="usr-btn usr-btn--secundario" onClick={onVoltar}>Voltar à lista</button>
          </div>
        </div>
        <p className="usr-aviso">
          BL master {d.masterBl} · CE {d.ceMaster} · Lacre declarado {d.lacreOrigem}
          {d.lacreEncontrado ? ` · encontrado ${d.lacreEncontrado} (${d.condicaoLacre})` : ''}
          {d.fiscal ? ` · liberado com ciência de ${d.fiscal}` : ''}
        </p>
        {podeConduzir && d.status === 'LACRE_DIVERGENTE' && (
          <form className="usr-acoes" onSubmit={liberar}>
            <input className="usr-input" placeholder="Fiscal ciente (nome/matrícula)" value={fiscal} onChange={(e) => setFiscal(e.target.value)} required />
            <input className="usr-input" placeholder="Motivo da liberação" value={motivo} onChange={(e) => setMotivo(e.target.value)} required />
            <button type="submit" className="usr-btn usr-btn--primario">Liberar lacre</button>
          </form>
        )}
      </section>
      <section className="usr-card" style={{ padding: 0, overflow: 'hidden' }}>
        <table className="usr-tabela">
          <thead><tr><th>BL house</th><th>Consignatário</th><th>Regime</th><th>Declarado</th><th>Contado</th><th>Falta/Sobra/Avaria</th><th>Situação</th></tr></thead>
          <tbody>
            {d.lotes.map((l) => (
              <tr key={l.id}>
                <td data-rotulo="BL house"><span className="usr-login">{l.houseBl}</span><br /><small>CE {l.ceHouse}</small></td>
                <td data-rotulo="Consignatário">{l.consignatario}</td>
                <td data-rotulo="Regime">{l.regime}</td>
                <td data-rotulo="Declarado">{l.declarado}</td>
                <td data-rotulo="Contado">{l.contado} <small>({l.etiquetas} etiqueta(s))</small></td>
                <td data-rotulo="Divergências">{l.faltas}/{l.sobras}/{l.avarias}</td>
                <td data-rotulo="Situação"><span className={`usr-badge ${l.conferido ? 'usr-badge--ativo' : 'usr-badge--pendente'}`}>{l.conferido ? 'Conferido' : `Diferença ${l.diferenca}`}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {d.divergencias.length > 0 && (
        <section className="usr-card">
          <h2>Divergências</h2>
          <ul className="dsv-lista">
            {d.divergencias.map((v) => (
              <li key={v.id}><b>{v.tipo}</b> · {v.quantidade} vol. · BL {v.houseBl}{v.etiqueta ? ` · ${v.etiqueta}` : ''} · {v.observacao ?? ''} <small>({v.registradaPor}, {new Date(v.registradaEm).toLocaleString('pt-BR')})</small></li>
            ))}
          </ul>
        </section>
      )}
      {podeConduzir && d.status === 'EM_ANDAMENTO' && (
        <section className="usr-card">
          <h2>Fechar desova</h2>
          <form className="usr-acoes" onSubmit={fechar}>
            <input className="usr-input" style={{ flex: 1 }} placeholder="Justificativa (obrigatória se houver divergência ou lacre não íntegro)" value={justificativa} onChange={(e) => setJustificativa(e.target.value)} />
            <button type="submit" className="usr-btn usr-btn--primario">Fechar desova</button>
          </form>
        </section>
      )}
    </>
  );
}

export function DesovasScreen({ session, onBack, onSessionExpired }) {
  const [lista, setLista] = useState([]);
  const [aberta, setAberta] = useState(null);
  const [aviso, setAviso] = useState({ tipo: '', texto: '' });
  const [filtro, setFiltro] = useState('pendentes');
  const podeReverter = session.user.role === 'ADMIN';
  const podeConduzir = ['COORDENADOR', 'ADMIN'].includes(session.user.role);
  const avisar = useCallback((tipo, texto) => setAviso({ tipo, texto }), []);

  const carregar = useCallback(async () => {
    try { setLista(await listarDesovas(session.token, filtro)); } catch (error) {
      if (error instanceof ApiError && error.status === 401) return onSessionExpired();
      avisar('erro', mensagem(error));
    }
  }, [session.token, onSessionExpired, avisar, filtro]);
  useEffect(() => { carregar(); }, [carregar]);

  return (
    <main className="usr-page">
      <header className="usr-header">
        <h1>Desova de contêineres</h1>
        <button type="button" className="usr-btn usr-btn--secundario" onClick={onBack}>Voltar</button>
      </header>
      {aviso.texto && <p className={`usr-aviso ${aviso.tipo === 'erro' ? 'usr-aviso--erro' : 'usr-aviso--info'}`} role="status">{aviso.texto}</p>}
      {aberta ? (
        <Detalhe token={session.token} id={aberta} podeConduzir={podeConduzir} podeReverter={podeReverter} onAviso={avisar} onVoltar={() => { setAberta(null); carregar(); }} />
      ) : (
        <>
          {podeConduzir && <NovaDesova token={session.token} onCriada={(t) => { avisar('info', t); carregar(); }} onErro={(t) => avisar('erro', t)} />}
          <div className="usr-acoes dsv-filtros" role="tablist" aria-label="Filtro">
            {[['pendentes', 'Pendentes'], ['fechadas', 'Fechadas'], ['todas', 'Todas']].map(([v, r]) => (
              <button key={v} type="button" role="tab" aria-selected={filtro === v} className={`usr-btn ${filtro === v ? 'usr-btn--primario' : 'usr-btn--secundario'}`} onClick={() => setFiltro(v)}>{r}</button>
            ))}
          </div>
          <section className="usr-card" style={{ padding: 0, overflow: 'hidden' }}>
            <table className="usr-tabela">
              <thead><tr><th>Contêiner</th><th>BL master</th><th>Doca</th><th>Status</th><th>Lotes</th><th>Contado</th><th>Divergências</th><th></th></tr></thead>
              <tbody>
                {lista.length === 0 && <tr><td colSpan={8} className="usr-aviso">{filtro === 'pendentes' ? 'Nenhum contêiner pendente de desova.' : 'Nenhuma desova neste filtro.'}</td></tr>}
                {lista.map((s) => (
                  <tr key={s.id}>
                    <td data-rotulo="Contêiner"><span className="usr-login">{s.conteiner}</span></td>
                    <td data-rotulo="BL master">{s.masterBl}</td>
                    <td data-rotulo="Doca">{s.doca ?? '—'}</td>
                    <td data-rotulo="Status"><span className={`usr-badge ${s.status === 'LACRE_DIVERGENTE' ? 'usr-badge--pendente' : 'usr-badge--ativo'}`}>{STATUS[s.status] ?? s.status}</span></td>
                    <td data-rotulo="Lotes">{s.lotes}</td>
                    <td data-rotulo="Contado">{s.contado}/{s.declarado}</td>
                    <td data-rotulo="Divergências">{s.divergencias}</td>
                    <td data-rotulo="Ações"><button type="button" className="usr-btn usr-btn--secundario" onClick={() => setAberta(s.id)}>Abrir</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </main>
  );
}

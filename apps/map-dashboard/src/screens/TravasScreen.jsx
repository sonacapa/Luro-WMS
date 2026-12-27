// Travas (bloqueios): aplicar por etiqueta e baixar com motivo. Trava de órgão (RFB, ANVISA, MAPA), de avaria e de lacre
// só é baixada por coordenador ou administrador, com evidência (regra R-05).
import { Cabecalho } from '../components/Cabecalho.jsx';
import { AvisoCentral } from '../components/Dialogo.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client.js';
import { aplicarTrava, baixarTrava, listarTravas } from '../api/travas.js';
import { lerFotoAvaria, listarAvarias } from '../api/avarias.js';
import { useVoltar } from '../utils/voltar.js';
import { Miniatura, quando } from './desova/comum.jsx';
import { Filtro } from '../components/Pecas.jsx';
import { SO_ADMIN, SO_COORDENACAO, TIPOS_TRAVA as TIPOS, TOM_TRAVA } from '../utils/travas.js';
import { quandoCurto } from '../utils/quando.js';
import '../styles/usuarios.css';
import '../styles/desova.css';

const rotulo = (tipo) => TIPOS.find(([t]) => t === tipo)?.[1] ?? tipo;
const mensagem = (e) => (e instanceof ApiError ? e.message : 'Não foi possível concluir a operação.');

function NovaTrava({ token, onFeito, onErro }) {
  const [dados, setDados] = useState({ lpn: '', tipo: 'BLOQ_RFB', referencia: '', motivo: '', evidencia: '' });
  const [enviando, setEnviando] = useState(false);
  const alterar = (c) => (e) => setDados((d) => ({ ...d, [c]: e.target.value }));
  async function enviar(e) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    try {
      await aplicarTrava(token, dados.lpn.trim().toUpperCase(), {
        tipo: dados.tipo, referencia: dados.referencia, motivo: dados.motivo, evidencia: dados.evidencia,
      });
      onFeito();
    } catch (error) { onErro(mensagem(error)); setEnviando(false); }
  }
  return (
    <section className="usr-card">
      <form className="usr-form-grid" onSubmit={enviar} autoComplete="off">
        <label className="usr-field">Etiqueta<input className="usr-input" autoFocus placeholder="Bipe ou digite" value={dados.lpn} onChange={alterar('lpn')} required /></label>
        <label className="usr-field">Tipo
          <select className="usr-input" value={dados.tipo} onChange={alterar('tipo')}>
            {TIPOS.filter(([v]) => v !== 'BLOQ_AVARIA').map(([v, r]) => <option key={v} value={v}>{r}</option>)}
          </select>
        </label>
        <label className="usr-field">Referência (nº do processo)<input className="usr-input" value={dados.referencia} onChange={alterar('referencia')} /></label>
        <label className="usr-field">Motivo<input className="usr-input" value={dados.motivo} onChange={alterar('motivo')} required /></label>
        <button type="submit" className="usr-btn usr-btn--primario" disabled={enviando}>Aplicar trava</button>
      </form>
      {SO_ADMIN.includes(dados.tipo) && <p className="usr-nota">Bloqueia o lote inteiro da etiqueta. Só o administrador tira.</p>}
    </section>
  );
}

const lerFoto = (token, caminho, _id, pequena) => lerFotoAvaria(token, caminho, pequena);

// O que foi registrado da avaria, para a coordenação conferir antes de baixar a trava.
function Avarias({ token, lpn, onErro }) {
  const [lista, setLista] = useState(null);
  useEffect(() => {
    let ativo = true;
    listarAvarias(token, lpn).then((l) => ativo && setLista(l)).catch((e) => ativo && onErro(mensagem(e)));
    return () => { ativo = false; };
  }, [token, lpn, onErro]);
  if (!lista) return <p className="usr-nota">Buscando as fotos…</p>;
  if (lista.length === 0) return <p className="usr-nota">Sem registro de foto, peso e medidas.</p>;
  return lista.map((a) => (
    <div key={a.registradaEm} className="trv-avaria">
      <p>{a.quantidade} {a.quantidade === 1 ? 'volume' : 'volumes'}, {a.peso ?? '?'} kg, {a.comprimento ?? '?'} × {a.largura ?? '?'} × {a.altura ?? '?'} cm. {a.motivo}<br /><small>{a.origem === 'DESOVA' ? 'Na desova' : 'No armazém'}, por {a.registradaPor}, {quando(a.registradaEm)}</small></p>
      <div className="dsv-foto">{a.fotos.map((f) => <Miniatura key={f} token={token} desovaId={f} foto={{ id: f, tiradaPor: a.registradaPor, tiradaEm: a.registradaEm }} ler={lerFoto} />)}</div>
    </div>
  ));
}

// Trava escolhida: o que foi registrado e, para quem pode, a baixa com motivo e evidência.
function Escolhida({ trava, token, podeBaixar, onFeito, onErro }) {
  const [motivo, setMotivo] = useState('');
  const [evidencia, setEvidencia] = useState('');
  const quadro = useRef(null);
  const doLote = SO_ADMIN.includes(trava.tipo) && trava.lote;
  const controlada = SO_COORDENACAO.includes(trava.tipo) || SO_ADMIN.includes(trava.tipo);
  useEffect(() => { quadro.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [trava.id]);
  async function baixar(e) {
    e.preventDefault();
    try { await baixarTrava(token, trava.id, { motivo, evidencia }); onFeito(); } catch (error) { onErro(mensagem(error)); }
  }
  return (
    <section ref={quadro} className="usr-card trv-escolhida">
      <h2>{podeBaixar ? 'Baixar trava' : 'Trava'} de {doLote ? `todo o lote ${trava.lote}` : trava.lpn}</h2>
      {trava.tipo === 'BLOQ_AVARIA' && <Avarias token={token} lpn={trava.lpn} onErro={onErro} />}
      {podeBaixar && (
        <form className="usr-filtros" onSubmit={baixar}>
          <label className="usr-field usr-field--busca">Motivo da baixa<input className="usr-input" value={motivo} onChange={(e) => setMotivo(e.target.value)} required /></label>
          <label className="usr-field usr-field--busca">{controlada ? 'Evidência (obrigatória)' : 'Evidência (opcional)'}<input className="usr-input" placeholder="Número do documento" value={evidencia} onChange={(e) => setEvidencia(e.target.value)} required={controlada} /></label>
          <button type="submit" className="usr-btn usr-btn--primario">Confirmar baixa</button>
        </form>
      )}
      <p className="usr-nota">{doLote ? 'Esta trava é do lote inteiro. Só o administrador tira.' : 'Travas de órgão, avaria e lacre só podem ser baixadas pela coordenação.'}</p>
    </section>
  );
}

export function TravasScreen({ session, onSessionExpired }) {
  const [travas, setTravas] = useState(null);
  const [aplicando, setAplicando] = useState(false);
  const [tipo, setTipo] = useState(null);
  const [escolhida, setEscolhida] = useState(null);
  const [erro, setErro] = useState('');
  const coordenacao = ['COORDENADOR', 'ADMIN'].includes(session.user.role);
  const podeAplicar = ['OPERADOR', 'COORDENADOR', 'ADMIN'].includes(session.user.role);
  const podeBaixar = (t) => podeAplicar && (SO_ADMIN.includes(t.tipo) ? session.user.role === 'ADMIN' : coordenacao || !SO_COORDENACAO.includes(t.tipo));

  const carregar = useCallback(async () => {
    try { setTravas(await listarTravas(session.token)); } catch (error) {
      if (error instanceof ApiError && error.status === 401) return onSessionExpired();
      setTravas((t) => t ?? []);
      setErro(mensagem(error));
    }
    return undefined;
  }, [session.token, onSessionExpired]);
  useEffect(() => { carregar(); }, [carregar]);
  useVoltar(aplicando, () => setAplicando(false), 0);

  const quantas = (t) => (travas ?? []).filter((x) => x.tipo === t).length;
  const visiveis = (travas ?? []).filter((t) => !tipo || t.tipo === tipo);
  const aberta = visiveis.find((t) => t.id === escolhida);
  return (
    <>
      <Cabecalho titulo={aplicando ? 'Aplicar trava' : 'Travas'} subtitulo="Etiquetas que não podem sair enquanto a trava estiver ativa"
        acoes={podeAplicar && !aplicando && <button type="button" className="cab__novo" onClick={() => setAplicando(true)}>Aplicar trava</button>} />
      <main className="usr-page">
        {aplicando && <NovaTrava token={session.token} onFeito={() => { setAplicando(false); carregar(); }} onErro={setErro} />}
        <AvisoCentral texto={erro} onFechar={() => setErro('')} />
        {!aplicando && (
          <>
            <Filtro rotulo="Tipo de trava" valor={tipo} onEscolher={setTipo} opcoes={[[null, `Todas (${travas?.length ?? 0})`], ...TIPOS.filter(([t]) => quantas(t) > 0).map(([t, nome]) => [t, `${nome} (${quantas(t)})`])]} />
            <section className="usr-card usr-card--tabela trv-tabela">
              <table className="usr-tabela">
                <thead><tr><th>Etiqueta</th><th>Tipo</th><th>Motivo</th><th>Bloqueia a saída de</th><th>Aplicada</th><th>Ação</th></tr></thead>
                <tbody>
                  {travas === null && <tr><td colSpan={6} className="usr-aviso">Carregando…</td></tr>}
                  {travas?.length === 0 && <tr><td colSpan={6} className="usr-aviso">Nenhuma trava ativa.</td></tr>}
                  {visiveis.map((t) => (
                    <tr key={t.id} aria-selected={t.id === escolhida}>
                      <td data-rotulo="Etiqueta"><b>{t.lpn}</b></td>
                      <td data-rotulo="Tipo"><span className={`selo selo--${TOM_TRAVA[t.tipo] ?? 'erro'}`}>{rotulo(t.tipo)}</span></td>
                      <td data-rotulo="Motivo"><span>{t.motivo}{t.referencia && <small className="usr-nota"><br />{t.referencia}</small>}</span></td>
                      <td data-rotulo="Bloqueia">{t.placa ? [t.placa, t.doca].filter(Boolean).join(', ') : 'Nenhum veículo'}</td>
                      <td data-rotulo="Aplicada" title={`Por ${t.aplicadaPor}`}>{quandoCurto(t.aplicadaEm)}</td>
                      <td data-rotulo="Ações">{(podeBaixar(t) || t.tipo === 'BLOQ_AVARIA')
                        ? <button type="button" className="usr-btn usr-btn--linha" aria-label={`${t.tipo === 'BLOQ_AVARIA' ? 'Ver fotos' : 'Baixar'} de ${t.lpn}`} onClick={() => setEscolhida(t.id)}>{t.tipo === 'BLOQ_AVARIA' ? 'Ver fotos' : 'Baixar'}</button>
                        : <span className="usr-nota">{SO_ADMIN.includes(t.tipo) ? 'Só o administrador' : 'Só a coordenação'}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            {aberta && <Escolhida key={aberta.id} trava={aberta} token={session.token} podeBaixar={podeBaixar(aberta)} onFeito={() => { setEscolhida(null); carregar(); }} onErro={setErro} />}
          </>
        )}
      </main>
    </>
  );
}

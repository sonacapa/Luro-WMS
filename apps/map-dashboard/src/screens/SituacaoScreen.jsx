// Situação da carga: documento aduaneiro, o que a Receita já liberou, travas do lote e dias até o abandono.
// "Bloqueada", "Liberada" e "Agendada" são calculadas; a documentação informa só o que vem da Receita.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, request } from '../api/client.js';
import { baixarTravaDoLote, travarLote } from '../api/travas.js';
import { Cabecalho } from '../components/Cabecalho.jsx';
import { AvisoCentral } from '../components/Dialogo.jsx';
import { Filtro, Pares, useTelaLarga } from '../components/Pecas.jsx';
import { CANAIS, FILTROS, SITUACOES, TOM_PRAZO, VALE, ZONAS, diaCurto, documentoDe, documentosPara, exigeDocumento, filtrar, nomeDe, textoDoPrazo } from '../utils/aduana.js';
import { totalDoLote } from '../utils/carga.js';
import { NOME_REGIME } from '../utils/mapa.js';
import { quandoCurto } from '../utils/quando.js';
import { SO_ADMIN, SO_COORDENACAO, TIPOS_TRAVA } from '../utils/travas.js';
import { useVoltar } from '../utils/voltar.js';
import { Campo } from './desova/comum.jsx';
import '../styles/usuarios.css';
import '../styles/desova.css';
import '../styles/situacao.css';

const INFORMA = ['DOCUMENTACAO', 'ADMIN'];
const TRAVA = ['DOCUMENTACAO', 'OPERADOR', 'COORDENADOR', 'ADMIN'];
const BAIXA = ['OPERADOR', 'COORDENADOR', 'ADMIN'];
const mensagem = (e) => (e instanceof ApiError ? e.message : 'Não foi possível concluir a operação.');
const nomeTrava = (t) => nomeDe(TIPOS_TRAVA, t) ?? t;
const plural = (n) => `${n} ${n === 1 ? 'etiqueta' : 'etiquetas'}`;

const Selo = ({ vale }) => <span className={`selo selo--${VALE[vale][1]}`}>{VALE[vale][0]}</span>;
const Prazo = ({ prazo }) => (prazo ? <span className={prazo.nivel && TOM_PRAZO[prazo.nivel] ? `selo selo--${TOM_PRAZO[prazo.nivel]}` : 'usr-nota'}>{textoDoPrazo(prazo)}</span> : null);

const Escolha = ({ opcoes, vazio, ...props }) => (
  <select className="usr-input" {...props}>{vazio && <option value="">{vazio}</option>}{opcoes.map(([v, nome]) => <option key={v} value={v}>{nome}</option>)}</select>
);

function Informar({ lote, token, onFeito, onErro }) {
  const inicial = { situacao: lote.situacao ?? (lote.regime === 'ENTREPOSTO' ? 'ENTREPOSTADA' : 'AGUARDANDO_DESPACHO'), documento: lote.documento ?? '', numero: lote.numero ?? '',
    canal: lote.canal ?? '', zona: lote.zona ?? '', contagemDesde: lote.contagemDesde ?? '', entrepostoAte: lote.entrepostoAte ?? '' };
  // DTA que já veio no manifesto entra pronta.
  if (!lote.situacao && lote.dtaManifesto) Object.assign(inicial, { documento: 'DTA', numero: lote.dtaManifesto });
  const [d, setD] = useState(inicial);
  const [enviando, setEnviando] = useState(false);
  const mudar = (c) => (e) => setD((x) => ({ ...x, [c]: e.target.value }));
  const documentos = documentosPara(d.situacao);
  const precisa = exigeDocumento(d.situacao);
  const declaracao = ['DUIMP', 'DI', 'DSI', 'DUI'].includes(d.documento);
  function mudarSituacao(e) {
    const situacao = e.target.value;
    // Documento que não serve para a nova situação sai junto, para não ser gravado por engano. A data de uma situação não vale para a outra.
    const serve = documentosPara(situacao).some(([v]) => v === d.documento);
    setD((x) => ({ ...x, situacao, contagemDesde: situacao === lote.situacao ? lote.contagemDesde ?? '' : '', ...(serve ? {} : { documento: '', numero: '', canal: '' }) }));
  }
  async function enviar(e) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    try { onFeito(await request(`/situacao-aduaneira/${encodeURIComponent(lote.lote)}`, { method: 'PUT', token, body: d }), 'Situação salva.'); } catch (error) { onErro(error); }
    setEnviando(false);
  }
  return (
    <form className="usr-card dsv-form" onSubmit={enviar}>
      <h2>Informar situação</h2>
      <div className="dsv-grade">
        <Campo rotulo="Situação na Receita"><Escolha opcoes={SITUACOES} value={d.situacao} onChange={mudarSituacao} /></Campo>
        <Campo rotulo={precisa ? 'Documento' : 'Documento (se já tiver)'}><Escolha opcoes={documentos} vazio="Escolha" required={precisa} value={d.documento} onChange={mudar('documento')} /></Campo>
        <Campo rotulo="Número do documento" maxLength={40} required={precisa || Boolean(d.documento)} value={d.numero} onChange={mudar('numero')} />
        {declaracao && <Campo rotulo="Canal"><Escolha opcoes={CANAIS} vazio="Ainda sem canal" value={d.canal} onChange={mudar('canal')} /></Campo>}
        <Campo rotulo="Onde a carga está"><Escolha opcoes={ZONAS} vazio="Escolha" value={d.zona} onChange={mudar('zona')} /></Campo>
        {d.situacao === 'AGUARDANDO_DESPACHO' && <Campo rotulo={d.zona === 'SECUNDARIA' ? 'Entrada no recinto' : 'Descarga do navio'} type="date" value={d.contagemDesde} onChange={mudar('contagemDesde')} />}
        {d.situacao === 'EXIGENCIA' && <Campo rotulo="Despacho parado desde" type="date" value={d.contagemDesde} onChange={mudar('contagemDesde')} />}
        {d.situacao === 'ENTREPOSTADA' && <Campo rotulo="Validade do entreposto" type="date" value={d.entrepostoAte} onChange={mudar('entrepostoAte')} />}
      </div>
      <button type="submit" className="usr-btn usr-btn--primario" disabled={enviando}>Salvar situação</button>
    </form>
  );
}

const podeTirar = (tipo, papel) => tipo !== 'BLOQ_AVARIA' && BAIXA.includes(papel) && (SO_ADMIN.includes(tipo) ? papel === 'ADMIN' : !SO_COORDENACAO.includes(tipo) || papel !== 'OPERADOR');
const quemTira = (tipo) => (SO_ADMIN.includes(tipo) ? 'Só o administrador tira' : tipo === 'BLOQ_AVARIA' ? 'Baixe na tela Travas, com as fotos' : 'Só a coordenação tira');

function Tirar({ lote, tipo, token, onFeito, onErro, onCancelar }) {
  const [motivo, setMotivo] = useState('');
  const [evidencia, setEvidencia] = useState('');
  const [enviando, setEnviando] = useState(false);
  const exige = SO_ADMIN.includes(tipo) || SO_COORDENACAO.includes(tipo);
  async function enviar(e) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    try { const r = await baixarTravaDoLote(token, lote.lote, tipo, { motivo, evidencia }); onFeito(null, `Trava tirada de ${plural(r.etiquetas)}.`); } catch (error) { onErro(error); setEnviando(false); }
  }
  return (
    <form className="sit-tirar" onSubmit={enviar}>
      <Campo rotulo="Motivo" autoFocus required value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      <Campo rotulo={exige ? 'Comprovante ou nº do documento' : 'Comprovante (opcional)'} required={exige} value={evidencia} onChange={(e) => setEvidencia(e.target.value)} />
      <div className="sit-botoes"><button type="button" className="usr-btn usr-btn--secundario" onClick={onCancelar}>Cancelar</button><button type="submit" className="usr-btn usr-btn--primario" disabled={enviando}>Tirar a trava do lote</button></div>
    </form>
  );
}

function Travas({ lote, token, papel, onFeito, onErro }) {
  const [tirando, setTirando] = useState(null);
  const [travando, setTravando] = useState(false);
  const [d, setD] = useState({ tipo: 'BLOQ_PAGAMENTO', motivo: '', referencia: '' });
  const [enviando, setEnviando] = useState(false);
  const mudar = (c) => (e) => setD((x) => ({ ...x, [c]: e.target.value }));
  async function travar(e) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    try { const r = await travarLote(token, lote.lote, d); onFeito(null, `Lote travado: ${plural(r.etiquetas)}.`); } catch (error) { onErro(error); setEnviando(false); }
  }
  return (
    <section className="usr-card dsv-form">
      <h2>Travas do lote</h2>
      {lote.travas.length === 0 && <p className="dsv-nota">Nenhuma trava ativa.</p>}
      {lote.travas.map((t) => (
        <div key={t.tipo} className="sit-trava">
          <p><b>{nomeTrava(t.tipo)}</b><small>{t.motivo}. {t.etiquetas === lote.etiquetas ? 'Lote inteiro' : plural(t.etiquetas)}, por {t.aplicadaPor}, {quandoCurto(t.aplicadaEm)}</small></p>
          {podeTirar(t.tipo, papel) ? tirando !== t.tipo && <button type="button" className="usr-btn usr-btn--linha" onClick={() => { setTravando(false); setTirando(t.tipo); }}>Tirar trava</button> : <span className="usr-nota">{quemTira(t.tipo)}</span>}
          {tirando === t.tipo && <Tirar lote={lote} tipo={t.tipo} token={token} onFeito={onFeito} onErro={onErro} onCancelar={() => setTirando(null)} />}
        </div>
      ))}
      {TRAVA.includes(papel) && !travando && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => { setTirando(null); setTravando(true); }}>Travar o lote</button>}
      {travando && (
        <form className="sit-tirar" onSubmit={travar}>
          <Campo rotulo="Tipo"><Escolha opcoes={TIPOS_TRAVA.filter(([t]) => t !== 'BLOQ_AVARIA')} value={d.tipo} onChange={mudar('tipo')} /></Campo>
          <Campo rotulo="Motivo" autoFocus required value={d.motivo} onChange={mudar('motivo')} />
          <Campo rotulo="Referência (opcional)" value={d.referencia} onChange={mudar('referencia')} />
          {SO_ADMIN.includes(d.tipo) && <p className="dsv-nota">Depois de travar, só o administrador tira. A carga pode mudar de posição, mas não sai.</p>}
          <div className="sit-botoes"><button type="button" className="usr-btn usr-btn--secundario" onClick={() => setTravando(false)}>Cancelar</button><button type="submit" className="usr-btn usr-btn--primario" disabled={enviando}>Travar o lote</button></div>
        </form>
      )}
    </section>
  );
}

// Por que está bloqueada ou o que falta, em uma frase.
function porque(l) {
  if (l.vale === 'BLOQUEADA') return `${l.travas.filter((t) => t.tipo !== 'BLOQ_AVARIA' || l.travas.length === 1).map((t) => nomeTrava(t.tipo)).join(', ')}. ${l.travadas === l.etiquetas ? 'O lote inteiro não pode sair.' : `${l.travadas} de ${plural(l.etiquetas)} não podem sair.`}`;
  if (l.vale === 'NAO_INFORMADA') return 'Sem situação informada, o sistema não confere a liberação da Receita na saída.';
  if (l.vale === 'LIBERADA') return 'Pode ser agendada.';
  if (l.vale === 'AGENDADA') return l.agendadas === l.etiquetas ? 'Já está em um carregamento.' : `${l.agendadas} de ${plural(l.etiquetas)} em carregamento.`;
  return 'Ainda não pode ser agendada nem sair.';
}

function Lote({ lote, session, onFeito, onErro }) {
  const papel = session.user.role;
  const p = lote.prazo;
  return (
    <>
      <section className="usr-card dsv-form">
        <h2 className="sit-titulo">Lote {lote.lote} <Selo vale={lote.vale} /></h2>
        <p className="dsv-nota">{porque(lote)}{lote.avariadas > 0 && ` ${plural(lote.avariadas)} com avaria: sai com o lote, e o terminal entrega o termo de avaria ao motorista.`}</p>
        <Pares itens={[['BL', lote.houseBl], ['Contêiner', lote.conteiner], ['Consignatário', lote.consignatario], ['No armazém', totalDoLote(lote)], ['Regime', NOME_REGIME[lote.regime] ?? lote.regime],
          ['Situação na Receita', nomeDe(SITUACOES, lote.situacao)], ['Documento', documentoDe(lote)], lote.canal && ['Canal', nomeDe(CANAIS, lote.canal)], ['Local', nomeDe(ZONAS, lote.zona)],
          p?.limite && [p.regime ? 'Validade do entreposto' : 'Prazo de abandono', `${diaCurto(p.limite)} (${textoDoPrazo(p).toLowerCase()})`]]} />
        {lote.alteradoEm && <p className="dsv-nota">Informado por {lote.alteradoPor}, {quandoCurto(lote.alteradoEm)}</p>}
      </section>
      <Travas lote={lote} token={session.token} papel={papel} onFeito={onFeito} onErro={onErro} />
      {INFORMA.includes(papel) && <Informar key={lote.alteradoEm ?? 'novo'} lote={lote} token={session.token} onFeito={onFeito} onErro={onErro} />}
    </>
  );
}

const MAX_NA_LISTA = 100;

export function SituacaoScreen({ session, onSessionExpired }) {
  const [lista, setLista] = useState(null);
  const [filtro, setFiltro] = useState('todas');
  const [busca, setBusca] = useState('');
  const [escolhido, setEscolhido] = useState(null);
  const [aviso, setAviso] = useState(null);
  const larga = useTelaLarga();
  const topo = useRef(null);

  const falhou = useCallback((e) => { if (e instanceof ApiError && e.status === 401) onSessionExpired(); else setAviso({ texto: mensagem(e), tom: 'erro' }); }, [onSessionExpired]);
  const carregar = useCallback(async () => {
    try { setLista(await request('/situacao-aduaneira', { token: session.token })); } catch (e) { setLista((l) => l ?? []); falhou(e); }
  }, [session.token, falhou]);
  useEffect(() => { carregar(); }, [carregar]);

  const visiveis = useMemo(() => filtrar(lista ?? [], filtro, busca), [lista, filtro, busca]);
  // No computador o primeiro da lista já abre ao lado; no celular a pessoa escolhe.
  const aberto = (lista ?? []).find((l) => l.lote === escolhido) ?? (larga ? visiveis[0] : undefined);
  const cobre = Boolean(aberto) && !larga;
  useVoltar(cobre, () => setEscolhido(null), 0);
  useEffect(() => { window.scrollTo(0, 0); }, [cobre]);

  async function feito(novo, texto) {
    setAviso({ texto, tom: 'ok' });
    if (aberto) setEscolhido(aberto.lote);
    if (novo) setLista((l) => l.map((x) => (x.lote === novo.lote ? novo : x)));
    else await carregar();
  }
  const detalhe = aberto && <Lote key={`${aberto.lote}-${aberto.travas.map((t) => t.tipo).join()}`} lote={aberto} session={session} onFeito={feito} onErro={falhou} />;
  return (
    <>
      <Cabecalho titulo={cobre ? `Lote ${aberto.lote}` : 'Situação da carga'} subtitulo={cobre ? undefined : 'Documento da Receita, travas do lote e prazo de abandono'} />
      <main className="usr-page dsv dsv--fila" ref={topo}>
        {cobre ? detalhe : (
          <>
            <Filtro rotulo="Mostrar" valor={filtro} onEscolher={(v) => { setFiltro(v); setEscolhido(null); }} opcoes={FILTROS.map(([v, nome]) => [v, lista ? `${nome} (${filtrar(lista, v).length})` : nome])} />
            <Campo rotulo="Buscar" type="search" placeholder="Lote, BL, contêiner, cliente ou documento" value={busca} onChange={(e) => { setBusca(e.target.value); setEscolhido(null); }} />
            {lista === null && <p className="usr-aviso">Carregando…</p>}
            {lista && visiveis.length === 0 && <p className="usr-aviso">{lista.length === 0 ? 'Nenhuma carga alfandegada no armazém.' : 'Nenhum lote com esse filtro.'}</p>}
            <div className="doc-quadro sit-quadro">
              {visiveis.length > 0 && (
                <div>
                  <ul className="pc-lista doc-lista">
                    {visiveis.slice(0, MAX_NA_LISTA).map((l) => (
                      <li key={l.lote}><button type="button" aria-pressed={larga && aberto?.lote === l.lote} onClick={() => setEscolhido(l.lote)}>
                        <span><b className="dsv-codigo">{l.lote}</b><small>{[documentoDe(l) ?? NOME_REGIME[l.regime] ?? l.regime, l.consignatario ?? plural(l.etiquetas)].join(', ')}</small></span>
                        <span className="sit-selos"><Selo vale={l.vale} /><Prazo prazo={l.prazo} /></span>
                      </button></li>
                    ))}
                  </ul>
                  {visiveis.length > MAX_NA_LISTA && <p className="usr-nota">Mostrando {MAX_NA_LISTA} de {visiveis.length}. Use a busca para achar os outros.</p>}
                </div>
              )}
              {larga && aberto && <div>{detalhe}</div>}
            </div>
          </>
        )}
        <AvisoCentral texto={aviso?.texto} tom={aviso?.tom} onFechar={() => setAviso(null)} />
      </main>
    </>
  );
}

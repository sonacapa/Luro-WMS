// Docas e carregamentos (painel): o dia das docas, criar, mudar e cancelar agendamentos e conduzir o veículo até a saída.
// Fechar segue a regra de ouro R-04: 0 etiquetas pendentes e 0 travas; com trava o agendamento fica retido.
import { Cabecalho } from '../components/Cabecalho.jsx';
import { AvisoCentral, confirmar } from '../components/Dialogo.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../api/client.js';
import {
  cancelarAgendamento, chamarParaDoca, criarAgendamento, editarAgendamento, fecharAgendamento, listarAgendamentosPainel, marcarNaoCompareceu, opcoesDeAgendamento,
  reverterAgendamento,
} from '../api/agendamentos.js';
import { listarDesovas } from '../api/desova.js';
import { podeAbrir } from '../navegacao.js';
import { contarVolumes } from '../utils/carga.js';
import { STATUS_AGENDA, blocosDoDia, diaDe, docasLivres, horaDe, tomDoStatus } from '../utils/docas.js';
import { horaDe as horaDeTexto } from '../utils/quando.js';
import { useVoltar } from '../utils/voltar.js';
import { TermoAvaria } from './agendamentos/TermoAvaria.jsx';
import { QuadroDocas } from './agendamentos/QuadroDocas.jsx';
import { VisaoDetalhe } from './ColetorCarregamento.jsx';
import '../styles/usuarios.css';
import '../styles/desova.css';
import '../styles/inicio.css';
import '../styles/docas.css';
import '../styles/coletor.css';

const MS_POR_MINUTO = 60_000;
const DIA_MS = 86_400_000;
const PASSO_MINUTOS = 5;
const PODE_VER = ['COLETOR', 'OPERADOR', 'COORDENADOR', 'ADMIN'];
const VEICULOS = ['Carreta', 'Truck', 'Toco', 'Bitrem', 'Van'];
const PODE_MUDAR = ['AGENDADO', 'NO_PATIO'];
// Valor do campo de data e hora, no horário de quem está usando.
const paraCampo = (data) => new Date(new Date(data).getTime() - new Date(data).getTimezoneOffset() * MS_POR_MINUTO).toISOString().slice(0, 16);
const mensagem = (e) => (e instanceof ApiError ? e.message : 'Não foi possível concluir a operação.');
const quando = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

const MAX_LOTES_NA_LISTA = 40;

const contar = (n) => `${n} ${n === 1 ? 'etiqueta' : 'etiquetas'}`;

// Lotes que podem sair. Os escolhidos ficam no começo; a busca acha pelo lote ou pelo consignatário.
function EscolherLotes({ lotes, escolhidos, onMudar }) {
  const [busca, setBusca] = useState('');
  const termo = busca.trim().toLowerCase();
  const marcado = (l) => escolhidos.includes(l.lote);
  const achados = lotes.filter((l) => !marcado(l) && (!termo || `${l.lote} ${l.consignatario ?? ''}`.toLowerCase().includes(termo)))
    .sort((a, b) => Boolean(a.impedimento) - Boolean(b.impedimento)); // Quem pode ir vem primeiro.
  const visiveis = [...lotes.filter(marcado), ...achados.slice(0, MAX_LOTES_NA_LISTA)];
  const alternar = (lote) => onMudar(escolhidos.includes(lote) ? escolhidos.filter((x) => x !== lote) : [...escolhidos, lote]);
  return (
    <section className="usr-card ag-lotes">
      <div>
        <h2>Lotes que vão sair</h2>
        <p className="dsv-nota">O lote sai inteiro no mesmo carregamento.</p>
        <label className="usr-field">Buscar<input className="usr-input" type="search" placeholder="Lote ou consignatário" value={busca} onChange={(e) => setBusca(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} /></label>
      </div>
      <div className="ag-lotes__lista">
        {visiveis.map((l) => (
          <label key={l.lote} className={l.impedimento ? 'ag-lotes__preso' : undefined}>
            <input type="checkbox" checked={marcado(l)} disabled={Boolean(l.impedimento)} onChange={() => alternar(l.lote)} />
            <span><b>{l.lote}</b> {l.consignatario ?? ''}{l.impedimento ? <em>Não pode ir inteiro. {l.impedimento}</em> : l.avariadas > 0 && <em>{contar(l.avariadas)} com avaria: entregue o termo ao motorista.</em>}</span><small>{contarVolumes(l.volumes)}, {contar(l.etiquetas)}</small>
          </label>
        ))}
        {visiveis.length === 0 && <p className="dsv-nota">Nenhum lote disponível para sair.</p>}
      </div>
      {achados.length > MAX_LOTES_NA_LISTA && <p className="dsv-nota">Mais {achados.length - MAX_LOTES_NA_LISTA} lotes. Digite para achar.</p>}
    </section>
  );
}

// Criar ou mudar. Na mudança os lotes não aparecem: para trocar a carga, cancele e crie de novo.
function Formulario({ token, agendamento, docas, ocupadas, onVoltar, onFeito, onErro }) {
  const novo = !agendamento;
  const [d, setD] = useState({
    placa: agendamento?.placa ?? '', agendadoPara: agendamento ? paraCampo(agendamento.agendadoPara) : '', transportadora: agendamento?.transportadora ?? '',
    veiculo: agendamento?.veiculo ?? '', doca: agendamento?.doca ?? '',
  });
  const [lotes, setLotes] = useState([]);
  const [opcoes, setOpcoes] = useState(null);
  const enviando = useRef(false);
  const campo = (c) => ({ className: 'usr-input', value: d[c], onChange: (e) => setD((x) => ({ ...x, [c]: e.target.value })) });
  useEffect(() => {
    if (!novo) return undefined;
    let ativo = true;
    opcoesDeAgendamento(token).then((o) => ativo && setOpcoes(o)).catch((error) => { if (ativo) { setOpcoes({ lotes: [], docas: [] }); onErro(mensagem(error)); } });
    return () => { ativo = false; };
  }, [token, novo]);
  const minimo = paraCampo(Math.ceil(Date.now() / (PASSO_MINUTOS * MS_POR_MINUTO)) * PASSO_MINUTOS * MS_POR_MINUTO);

  const naHora = d.agendadoPara ? ocupadas(new Date(d.agendadoPara), agendamento?.agendamento) : [];
  const vao = (opcoes?.lotes ?? []).filter((l) => lotes.includes(l.lote));
  const somar = (c) => vao.reduce((a, l) => a + (l[c] ?? 0), 0);

  async function criar(dados) {
    if (lotes.length === 0 && !(await confirmar('Nenhum lote escolhido. Criar o agendamento sem carga?'))) return;
    const r = await criarAgendamento(token, { ...dados, lotes });
    onFeito(`Carregamento ${r.agendamento} criado com ${contar(r.etiquetas)}.`);
  }
  async function enviar(e) {
    e.preventDefault();
    if (enviando.current) return;
    enviando.current = true;
    const dados = { ...d, agendadoPara: new Date(d.agendadoPara).toISOString() };
    try {
      if (novo) await criar(dados);
      else onFeito((await editarAgendamento(token, agendamento.agendamento, d.agendadoPara === paraCampo(agendamento.agendadoPara) ? { ...dados, agendadoPara: undefined } : dados)).mensagem);
    } catch (error) { onErro(mensagem(error)); } finally { enviando.current = false; }
  }
  return (
    <form className="ag-form" onSubmit={enviar} autoComplete="off">
      <section className="usr-card dsv-grade">
        <label className="usr-field">Placa<input {...campo('placa')} required placeholder="ABC1D23" autoCapitalize="characters" /></label>
        <label className="usr-field">Data e hora<input {...campo('agendadoPara')} type="datetime-local" required min={novo ? minimo : undefined} /></label>
        <label className="usr-field">Transportadora<input {...campo('transportadora')} /></label>
        <label className="usr-field">Veículo<input {...campo('veiculo')} list="veiculos" placeholder="Escolha ou digite" /></label>
        <label className="usr-field">Doca<input {...campo('doca')} list="docas" placeholder="Escolha ou digite" /></label>
        <datalist id="docas">{docas.filter((x) => !naHora.includes(x)).map((x) => <option key={x} value={x} />)}</datalist>
        <datalist id="veiculos">{VEICULOS.map((x) => <option key={x} value={x} />)}</datalist>
      </section>
      {naHora.length > 0 && <p className="ag-aviso">{naHora.length === 1 ? `A ${naHora[0]} já tem um veículo neste horário e não aparece na lista.` : `${naHora.join(', ')} já têm veículo neste horário e não aparecem na lista.`}</p>}
      {novo && (opcoes === null ? <p className="usr-aviso">Carregando os lotes…</p> : <EscolherLotes lotes={opcoes.lotes} escolhidos={lotes} onMudar={setLotes} />)}
      <div className="ag-fim">
        {novo && <b>{lotes.length} {lotes.length === 1 ? 'lote' : 'lotes'}, {vao.length > 0 && `${contarVolumes(somar('volumes'))}, `}{contar(somar('etiquetas'))}</b>}
        <span><button type="button" className="usr-btn usr-btn--secundario" onClick={onVoltar}>Voltar</button><button type="submit" className="usr-btn usr-btn--primario">{novo ? 'Criar carregamento' : 'Salvar mudanças'}</button></span>
      </div>
    </form>
  );
}

function Cancelar({ onConfirmar, onDesistir }) {
  const [motivo, setMotivo] = useState('');
  return (
    <form className="ag-cancelar" onSubmit={(e) => { e.preventDefault(); onConfirmar(motivo); }}>
      <label className="usr-field">Motivo do cancelamento<input className="usr-input" autoFocus required maxLength={200} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></label>
      <div className="usr-acoes">
        <button type="submit" className="usr-btn usr-btn--perigo">Cancelar agendamento</button>
        <button type="button" className="usr-btn usr-btn--secundario" onClick={onDesistir}>Desistir</button>
      </div>
    </form>
  );
}

function ChamarParaDoca({ a, livres, onChamar }) {
  const [doca, setDoca] = useState(livres.includes(a.doca) ? a.doca : livres[0] ?? '');
  useEffect(() => { if (!livres.includes(doca)) setDoca(livres[0] ?? ''); }, [livres]);
  if (livres.length === 0) return <p className="dsv-nota">Nenhuma doca livre agora.</p>;
  return (
    <div className="ag-chamar">
      <select className="usr-input" aria-label={`Doca para ${a.placa}`} value={doca} onChange={(e) => setDoca(e.target.value)}>{livres.map((d) => <option key={d}>{d}</option>)}</select>
      <button type="button" className="usr-btn usr-btn--primario" disabled={!doca} onClick={() => onChamar(doca)}>Chamar para doca</button>
    </div>
  );
}

function Agendamento({ a, token, podeConduzir, podeReverter, livres, onFeito, onErro, onEditar, onVer, onTermo, onAbrir, papel }) {
  const ocupado = useRef(false);
  const [cancelando, setCancelando] = useState(false);
  async function executar(fn, corpo) {
    if (ocupado.current) return;
    ocupado.current = true;
    try {
      const r = await fn(token, a.agendamento, corpo);
      if (r.resultado === 'DENY') onErro(r.mensagem); else onFeito(r.mensagem ?? `Agendamento ${a.agendamento} atualizado.`);
    } catch (error) { onErro(mensagem(error)); } finally { ocupado.current = false; }
  }
  const perguntar = async (texto, acao) => { if (await confirmar(texto)) executar(acao); };
  const pendentes = a.etiquetas - a.coletadas;
  const podeSair = a.travadas === 0 && pendentes === 0 && a.semTermo === 0;
  const naDoca = ['CARREGANDO', 'CONFERIDO', 'RETIDO_BLOQUEIO'].includes(a.status);
  const motivos = [a.travadas > 0 && `${contar(a.travadas)} com trava ativa`, pendentes > 0 && `${contar(pendentes)} fora do veículo`, a.semTermo > 0 && 'falta entregar o termo de avaria ao motorista'].filter(Boolean);
  return (
    <article className="usr-card ag-cartao">
      <div className="ag-cartao__quem">
        <h2>{a.placa} <span className={`selo selo--${tomDoStatus(a.status)}`}>{STATUS_AGENDA[a.status] ?? a.status}</span></h2>
        <p>{a.doca ?? 'Sem doca'}, agendado para {quando(a.agendadoPara)}</p>
        <p>{a.transportadora ?? 'Sem transportadora'}, {a.agendamento}</p>
      </div>
      <div className="ag-cartao__meio">
        {naDoca && motivos.length > 0 ? <><b>Por que não pode sair</b><p>{motivos.join(' e ')}.</p></> : <><b>{a.coletadas} de {contar(a.etiquetas)} no veículo</b><p>{a.lotes > 0 && `${a.lotes} ${a.lotes === 1 ? 'lote' : 'lotes'}, ${contarVolumes(a.volumes)}. `}{podeSair && naDoca ? 'Sem travas. Pode fechar e expedir.' : a.travadas > 0 ? `${a.travadas} com trava ativa.` : 'Sem travas.'}</p></>}
        {a.avariadas > 0 && !(naDoca && motivos.length > 0) && <p>{contar(a.avariadas)} com avaria. {a.semTermo > 0 ? 'Entregue o termo ao motorista.' : 'Termo de avaria entregue.'}</p>}
      </div>
      {podeConduzir && !cancelando && (
        <div className="usr-acoes ag-cartao__acoes">
          {a.status === 'NO_PATIO' && <ChamarParaDoca a={a} livres={livres} onChamar={(doca) => executar(chamarParaDoca, { doca })} />}
          {naDoca && a.travadas > 0 && podeAbrir(papel, 'travas') && <button type="button" className="usr-btn usr-btn--primario" onClick={() => onAbrir('travas')}>Abrir trava</button>}
          {naDoca && (
            <button type="button" className={`usr-btn usr-btn--${podeSair ? 'primario' : 'secundario'}`} onClick={() => perguntar(`Fechar e expedir ${a.agendamento}? As etiquetas saem do estoque.`, fecharAgendamento)}>Fechar e expedir</button>
          )}
          {a.avariadas > 0 && <button type="button" className={`usr-btn usr-btn--${a.semTermo > 0 && naDoca ? 'primario' : 'secundario'}`} onClick={() => onTermo(a)}>Termo de avaria</button>}
          {onVer && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => onVer(a.agendamento)}>Ver carregamento</button>}
          {PODE_MUDAR.includes(a.status) && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => onEditar(a)}>Mudar</button>}
          {a.status === 'AGENDADO' && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => perguntar(`Marcar que o veículo de ${a.agendamento} não compareceu? A carga fica livre para outro agendamento.`, marcarNaoCompareceu)}>Não compareceu</button>}
          {PODE_MUDAR.includes(a.status) && <button type="button" className="usr-btn usr-btn--perigo" onClick={() => setCancelando(true)}>Cancelar</button>}
          {podeReverter && a.status !== 'AGENDADO' && (
            <button type="button" className="usr-btn usr-btn--secundario" onClick={() => perguntar(`Voltar ${a.agendamento} ao status anterior?`, reverterAgendamento)}>Desfazer status</button>
          )}
        </div>
      )}
      {cancelando && <Cancelar onDesistir={() => setCancelando(false)} onConfirmar={(motivo) => executar(cancelarAgendamento, { motivo })} />}
    </article>
  );
}

function espera(desde) {
  if (!desde) return '';
  const min = Math.max(0, Math.floor((Date.now() - new Date(desde)) / MS_POR_MINUTO));
  return min < 60 ? `espera de ${min} min` : min < 1440 ? `espera de ${Math.floor(min / 60)} h ${min % 60} min` : `espera de ${Math.floor(min / 1440)} dia(s)`;
}

const nomeDoDia = (dia) => new Date(`${dia}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const somarDia = (dia, n) => new Date(new Date(`${dia}T12:00:00Z`).getTime() + n * DIA_MS).toISOString().slice(0, 10);

function Dia({ dia, onMudar }) {
  const hoje = diaDe(new Date());
  return (
    <div className="ag-dia">
      <button type="button" className="usr-btn usr-btn--secundario" aria-label="Dia anterior" onClick={() => onMudar(somarDia(dia, -1))}>‹</button>
      <strong aria-live="polite">{dia === hoje ? 'Hoje' : maiuscula(nomeDoDia(dia))}</strong>
      <button type="button" className="usr-btn usr-btn--secundario" aria-label="Próximo dia" onClick={() => onMudar(somarDia(dia, 1))}>›</button>
      {dia !== hoje && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => onMudar(hoje)}>Voltar para hoje</button>}
    </div>
  );
}

// Contêiner no quadro: a desova é conduzida na tela dela.
function CartaoDesova({ bloco, papel, onAbrir }) {
  const tela = ['desovas', 'documentacao'].find((t) => podeAbrir(papel, t));
  return (
    <article className="usr-card ag-cartao">
      <div className="ag-cartao__quem"><h2>{bloco.titulo} <span className={`selo selo--${bloco.tom}`}>{bloco.texto}</span></h2><p>Contêiner para desova, {bloco.doca}</p></div>
      {tela && <div className="usr-acoes ag-cartao__acoes"><button type="button" className="usr-btn usr-btn--secundario" onClick={() => onAbrir(tela)}>Abrir desova</button></div>}
    </article>
  );
}

export function AgendamentosScreen({ session, onAbrir, onSessionExpired }) {
  const { token } = session;
  const papel = session.user.role;
  const [lista, setLista] = useState(null);
  const [desovas, setDesovas] = useState([]);
  const [modo, setModo] = useState('docas');
  const [dia, setDia] = useState(() => diaDe(new Date()));
  const [escolhido, setEscolhido] = useState(null);
  const [form, setForm] = useState(null);
  const [visto, setVisto] = useState(null);
  const [termo, setTermo] = useState(null);
  const [cabVisto, setCabVisto] = useState({});
  const onTitulo = useCallback((titulo, subtitulo) => setCabVisto({ titulo, subtitulo }), []);
  const [aviso, setAviso] = useState(null);
  const [agora, setAgora] = useState(() => new Date());
  const detalhe = useRef(null);
  const podeConduzir = ['COORDENADOR', 'ADMIN'].includes(papel);
  const podeReverter = papel === 'ADMIN';

  const carregar = useCallback(async () => {
    try {
      // As desovas dividem as mesmas docas. Se a busca delas falhar, os carregamentos aparecem do mesmo jeito.
      const [agenda, ...grupos] = await Promise.all([listarAgendamentosPainel(token), ...['pendentes', 'documentacao'].map((f) => listarDesovas(token, f).catch(() => []))]);
      setLista(agenda);
      setDesovas(grupos.flat());
      setAgora(new Date());
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return onSessionExpired();
      setLista((l) => l ?? []);
      setAviso({ tom: 'erro', texto: mensagem(error) });
    }
    return undefined;
  }, [token, onSessionExpired]);
  useEffect(() => { carregar(); }, [carregar]);
  useVoltar(form !== null, () => setForm(null), 0);

  const ok = (texto) => { setForm(null); setAviso({ tom: 'ok', texto }); carregar(); };
  const erro = (texto) => { setAviso({ tom: 'erro', texto }); if (!form) carregar(); };

  const docas = useMemo(() => [...new Set([...(lista ?? []), ...desovas].map((x) => x.doca).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })), [lista, desovas]);
  const livres = useMemo(() => docasLivres(lista ?? [], docas), [lista, docas]);
  const blocos = useMemo(() => blocosDoDia(lista ?? [], desovas, dia), [lista, desovas, dia]);
  const bloco = blocos.find((b) => b.id === escolhido);
  const esperando = (lista ?? []).filter((a) => a.status === 'NO_PATIO');
  const comum = { token, papel, podeConduzir, podeReverter, livres, onFeito: ok, onErro: erro, onEditar: setForm, onVer: PODE_VER.includes(papel) ? setVisto : null, onTermo: setTermo, onAbrir };
  // Docas com outro veículo ou desova que passa por esse horário.
  const ocupadas = (quandoSai, menos) => {
    const h = horaDe(quandoSai);
    return [...new Set(blocosDoDia(lista ?? [], desovas, diaDe(quandoSai)).filter((b) => b.id !== menos && b.doca && b.inicio <= h && h < b.inicio + b.horas).map((b) => b.doca))];
  };
  if (termo) return <><Cabecalho titulo="Termo de avaria" subtitulo={`${termo.placa}, ${termo.agendamento}`} /><main className="usr-page dsv"><TermoAvaria token={token} codigo={termo.agendamento} podeEntregar={podeConduzir && termo.status !== 'AGENDADO'} onVoltar={() => setTermo(null)} onErro={erro} onFeito={(texto) => { setTermo(null); ok(texto); }} /></main><AvisoCentral texto={aviso?.texto} tom={aviso?.tom} onFechar={() => setAviso(null)} /></>;
  if (visto) return <><Cabecalho titulo={cabVisto.titulo ?? 'Carregamento'} subtitulo={cabVisto.subtitulo} /><div className="ag-visto"><VisaoDetalhe token={token} codigo={visto} onTitulo={onTitulo} onVoltar={() => { setVisto(null); carregar(); }} onErro={erro} onResultado={(r) => setAviso({ tom: r.ok ? 'ok' : 'erro', texto: r.texto })} /></div><AvisoCentral texto={aviso?.texto} tom={aviso?.tom} onFechar={() => setAviso(null)} /></>;
  const escolher = (b) => { setEscolhido(b.id); requestAnimationFrame(() => detalhe.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })); };

  return (
    <>
      <Cabecalho titulo={form === 'novo' ? 'Novo carregamento' : form ? `Mudar ${form.placa}` : 'Docas e carregamentos'} subtitulo={form === 'novo' ? 'Escolha o veículo, a doca e os lotes que vão sair' : form ? form.agendamento : <>{maiuscula(nomeDoDia(dia))}{modo === 'docas' && dia === diaDe(agora) && <span className="ag-agora">. A linha vertical marca {horaDeTexto(agora)}</span>}</>}
        acoes={!form && [<button key="v" type="button" onClick={() => setModo(modo === 'docas' ? 'lista' : 'docas')}>{modo === 'docas' ? 'Ver em lista' : 'Ver as docas'}</button>,
          podeConduzir && <button key="n" type="button" className="cab__novo" onClick={() => setForm('novo')}>Novo carregamento</button>]} />
      <main className={`usr-page dsv dsv--fila ag-pagina`}>
        {form && <Formulario token={token} agendamento={form === 'novo' ? null : form} docas={docas} ocupadas={ocupadas} onVoltar={() => setForm(null)} onFeito={ok} onErro={erro} />}
        {!form && (
          <>
            {modo === 'docas' && <Dia dia={dia} onMudar={(d) => { setDia(d); setEscolhido(null); }} />}
            {lista === null && <p className="usr-aviso">Carregando…</p>}
            {lista !== null && modo === 'docas' && (
              <>
                {esperando.length > 0 && (
                  <section className="usr-card ag-espera" aria-labelledby="ag-e">
                    <h2 id="ag-e">No terminal, sem doca</h2>
                    {esperando.map((a) => (
                      <div key={a.agendamento}><span><b>{a.placa}</b> <small>{espera(a.chegada)}</small></span>
                        {podeConduzir && <ChamarParaDoca a={a} livres={livres} onChamar={(doca) => chamarParaDoca(token, a.agendamento, { doca }).then(() => ok(`${a.placa} chamado para a ${doca}.`)).catch((e) => erro(mensagem(e)))} />}
                      </div>
                    ))}
                  </section>
                )}
                <QuadroDocas blocos={blocos} docas={docas} dia={dia} agora={agora} escolhido={escolhido} onEscolher={escolher} />
                <div ref={detalhe} className="ag-detalhe">
                  {bloco?.tipo === 'carga' && <Agendamento key={bloco.id} a={lista.find((a) => a.agendamento === bloco.id)} {...comum} />}
                  {bloco?.tipo === 'desova' && <CartaoDesova bloco={bloco} papel={papel} onAbrir={onAbrir} />}
                  {!bloco && blocos.length > 0 && <p className="dsv-nota">Toque num veículo para ver o detalhe e as ações. O tamanho do bloco é uma previsão de tempo na doca.</p>}
                </div>
              </>
            )}
            {lista !== null && modo === 'lista' && (lista.length === 0
              ? <p className="usr-aviso">Nenhum carregamento agendado.</p>
              : <div className="ag-grade">{lista.map((a) => <Agendamento key={a.agendamento} a={a} {...comum} />)}</div>)}
          </>
        )}
        <AvisoCentral texto={aviso?.texto} tom={aviso?.tom} onFechar={() => setAviso(null)} />
      </main>
    </>
  );
}

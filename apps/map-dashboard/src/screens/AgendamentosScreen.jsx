// Carregamentos e desovas (painel), cada um na sua aba. Aqui se cria, muda, cancela e conduz o carregamento até a saída.
// O agendamento não prende doca: ela é definida quando o veículo é liberado.
// Fechar segue a regra de ouro R-04: 0 etiquetas pendentes e 0 travas; com trava o agendamento fica retido.
import { Cabecalho } from '../components/Cabecalho.jsx';
import { AvisoCentral, confirmar } from '../components/Dialogo.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../api/client.js';
import { criarAgendamento, editarAgendamento, listarAgendamentosPainel, opcoesDeAgendamento } from '../api/agendamentos.js';
import { listarDocas } from '../api/docas.js';
import { listarDesovas } from '../api/desova.js';
import { podeAbrir } from '../navegacao.js';
import { contarVolumes } from '../utils/carga.js';
import { blocosDoDia, diaDe, docasDeCarregamento, docasDeDesova } from '../utils/docas.js';
import { horaDe as horaDeTexto } from '../utils/quando.js';
import { useVoltar } from '../utils/voltar.js';
import { TermoAvaria } from './agendamentos/TermoAvaria.jsx';
import { DocasAgora, Etapas, Lista } from './agendamentos/Etapas.jsx';
import { Gaveta } from './agendamentos/Gaveta.jsx';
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
// Valor do campo de data e hora, no horário de quem está usando.
const paraCampo = (data) => new Date(new Date(data).getTime() - new Date(data).getTimezoneOffset() * MS_POR_MINUTO).toISOString().slice(0, 16);
const mensagem = (e) => (e instanceof ApiError ? e.message : 'Não foi possível concluir a operação.');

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
function Formulario({ token, agendamento, onVoltar, onFeito, onErro }) {
  const novo = !agendamento;
  const [d, setD] = useState({
    placa: agendamento?.placa ?? '', agendadoPara: agendamento ? paraCampo(agendamento.agendadoPara) : '', transportadora: agendamento?.transportadora ?? '',
    veiculo: agendamento?.veiculo ?? '',
  });
  const [lotes, setLotes] = useState([]);
  const [opcoes, setOpcoes] = useState(null);
  const enviando = useRef(false);
  const campo = (c) => ({ className: 'usr-input', value: d[c], onChange: (e) => setD((x) => ({ ...x, [c]: e.target.value })) });
  useEffect(() => {
    if (!novo) return undefined;
    let ativo = true;
    opcoesDeAgendamento(token).then((o) => ativo && setOpcoes(o)).catch((error) => { if (ativo) { setOpcoes({ lotes: [] }); onErro(mensagem(error)); } });
    return () => { ativo = false; };
  }, [token, novo]);
  const minimo = paraCampo(Math.ceil(Date.now() / (PASSO_MINUTOS * MS_POR_MINUTO)) * PASSO_MINUTOS * MS_POR_MINUTO);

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
        <datalist id="veiculos">{VEICULOS.map((x) => <option key={x} value={x} />)}</datalist>
      </section>
      {novo && (opcoes === null ? <p className="usr-aviso">Carregando os lotes…</p> : <EscolherLotes lotes={opcoes.lotes} escolhidos={lotes} onMudar={setLotes} />)}
      <div className="ag-fim">
        {novo && <b>{lotes.length} {lotes.length === 1 ? 'lote' : 'lotes'}, {vao.length > 0 && `${contarVolumes(somar('volumes'))}, `}{contar(somar('etiquetas'))}</b>}
        <span><button type="button" className="usr-btn usr-btn--secundario" onClick={onVoltar}>Voltar</button><button type="submit" className="usr-btn usr-btn--primario">{novo ? 'Criar carregamento' : 'Salvar mudanças'}</button></span>
      </div>
    </form>
  );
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
  const [docas, setDocas] = useState([]);
  const [aba, setAba] = useState('carregamento');
  const [modo, setModo] = useState('etapas');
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
      // Se a busca das desovas falhar, os carregamentos aparecem do mesmo jeito.
      const [agenda, doTerminal, ...grupos] = await Promise.all([listarAgendamentosPainel(token), listarDocas(token), ...['pendentes', 'documentacao'].map((f) => listarDesovas(token, f).catch(() => []))]);
      setLista(agenda);
      setDocas(doTerminal);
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

  const ok = (texto) => { setForm(null); setEscolhido(null); setAviso({ tom: 'ok', texto }); carregar(); };
  const erro = (texto) => { setAviso({ tom: 'erro', texto }); if (!form) carregar(); };

  const blocos = useMemo(() => blocosDoDia(desovas, dia), [desovas, dia]);
  const deCarga = useMemo(() => docasDeCarregamento(docas), [docas]);
  const deDesova = useMemo(() => docasDeDesova(docas).map((d) => d.doca), [docas]);
  const bloco = blocos.find((b) => b.id === escolhido);
  const carga = (lista ?? []).find((a) => a.agendamento === escolhido);
  const hoje = diaDe(agora);
  const comum = { token, papel, podeConduzir, podeReverter, docas: deCarga, onFechar: () => setEscolhido(null), onFeito: ok, onErro: erro, onEditar: setForm, onVer: PODE_VER.includes(papel) ? setVisto : null, onTermo: setTermo, onAbrir };
  if (termo) return <><Cabecalho titulo="Termo de avaria" subtitulo={`${termo.placa}, ${termo.agendamento}`} /><main className="usr-page dsv"><TermoAvaria token={token} codigo={termo.agendamento} onVoltar={() => setTermo(null)} onErro={erro} /></main><AvisoCentral texto={aviso?.texto} tom={aviso?.tom} onFechar={() => setAviso(null)} /></>;
  if (visto) return <><Cabecalho titulo={cabVisto.titulo ?? 'Carregamento'} subtitulo={cabVisto.subtitulo} /><div className="ag-visto"><VisaoDetalhe token={token} codigo={visto} onTitulo={onTitulo} onVoltar={() => { setVisto(null); carregar(); }} onErro={erro} onResultado={(r) => setAviso({ tom: r.ok ? 'ok' : 'erro', texto: r.texto })} /></div><AvisoCentral texto={aviso?.texto} tom={aviso?.tom} onFechar={() => setAviso(null)} /></>;
  const escolherDesova = (id) => { setEscolhido(id); requestAnimationFrame(() => detalhe.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })); };
  const mudarAba = (nova) => { setAba(nova); setEscolhido(null); };
  const telaDaDesova = ['desovas', 'documentacao'].find((t) => podeAbrir(papel, t));
  const abertas = (lista ?? []).filter((a) => !['FINALIZADO', 'NO_SHOW'].includes(a.status)).length;

  return (
    <>
      {!form && (
        <nav className="abas" aria-label="O que mostrar">
          {[['carregamento', 'Carregamento', abertas], ['desova', 'Desova', desovas.length]].map(([v, nome, n]) => <button key={v} type="button" aria-current={aba === v ? 'page' : undefined} onClick={() => mudarAba(v)}>{nome}{lista !== null && ` (${n})`}</button>)}
        </nav>
      )}
      <Cabecalho titulo={form === 'novo' ? 'Novo carregamento' : form ? `Mudar ${form.placa}` : aba === 'desova' ? 'Desovas do dia' : 'Carregamentos'}
        subtitulo={form === 'novo' ? 'Escolha o veículo e os lotes que vão sair. A doca é definida quando o veículo for liberado.' : form ? form.agendamento : <>{maiuscula(nomeDoDia(dia))}{aba === 'desova' && dia === hoje && blocos.length > 0 && <span className="ag-agora">. A linha vertical marca {horaDeTexto(agora)}</span>}</>}
        acoes={!form && (aba === 'desova'
          ? telaDaDesova && <button type="button" onClick={() => onAbrir(telaDaDesova)}>{telaDaDesova === 'desovas' ? 'Abrir a tela de desova' : 'Abrir a documentação'}</button>
          : [<button key="v" type="button" onClick={() => setModo(modo === 'etapas' ? 'lista' : 'etapas')}>{modo === 'etapas' ? 'Ver em lista' : 'Ver por etapa'}</button>,
            podeConduzir && <button key="n" type="button" className="cab__novo" onClick={() => setForm('novo')}>Novo carregamento</button>])} />
      <main className="usr-page dsv dsv--fila ag-pagina">
        {form && <Formulario token={token} agendamento={form === 'novo' ? null : form} onVoltar={() => setForm(null)} onFeito={ok} onErro={erro} />}
        {!form && lista === null && <p className="usr-aviso">Carregando…</p>}
        {!form && lista !== null && (aba === 'desova' || modo === 'etapas') && <Dia dia={dia} onMudar={(d) => { setDia(d); setEscolhido(null); }} />}
        {!form && lista !== null && aba === 'carregamento' && modo === 'etapas' && (
          <>
            {dia === hoje && <DocasAgora docas={deCarga} />}
            <Etapas lista={lista} dia={dia} hoje={hoje} escolhido={escolhido} onEscolher={setEscolhido} />
            {lista.length > 0 && <p className="dsv-nota ag-dica">Toque num veículo para ver o detalhe e as ações.{dia === hoje && ' Hoje também mostra o que ficou aberto de dias anteriores.'}</p>}
          </>
        )}
        {!form && lista !== null && aba === 'carregamento' && modo === 'lista' && (lista.length === 0 ? <p className="usr-aviso">Nenhum carregamento agendado.</p> : <Lista lista={lista} onEscolher={setEscolhido} />)}
        {!form && aba === 'carregamento' && carga && <Gaveta key={carga.agendamento} a={carga} {...comum} />}
        {!form && lista !== null && aba === 'desova' && (
          <>
            {blocos.length === 0 ? <p className="usr-aviso">Nenhuma desova marcada para este dia.</p> : <QuadroDocas blocos={blocos} docas={deDesova} dia={dia} agora={agora} escolhido={escolhido} onEscolher={(b) => escolherDesova(b.id)} />}
            <div ref={detalhe} className="ag-detalhe">
              {bloco ? <CartaoDesova bloco={bloco} papel={papel} onAbrir={onAbrir} /> : blocos.length > 0 && <p className="dsv-nota">Toque num contêiner para abrir a desova. O tamanho do bloco é uma previsão de tempo.</p>}
            </div>
          </>
        )}
        <AvisoCentral texto={aviso?.texto} tom={aviso?.tom} onFechar={() => setAviso(null)} />
      </main>
    </>
  );
}

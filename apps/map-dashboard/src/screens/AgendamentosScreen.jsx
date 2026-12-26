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
import { STATUS_AGENDA, blocosDoDia, diaDe, docasLivres, tomDoStatus } from '../utils/docas.js';
import { useVoltar } from '../utils/voltar.js';
import { QuadroDocas } from './agendamentos/QuadroDocas.jsx';
import '../styles/usuarios.css';
import '../styles/desova.css';
import '../styles/inicio.css';
import '../styles/docas.css';

const MS_POR_MINUTO = 60_000;
const DIA_MS = 86_400_000;
const PASSO_MINUTOS = 5;
const PODE_MUDAR = ['AGENDADO', 'NO_PATIO'];
// Valor do campo de data e hora, no horário de quem está usando.
const paraCampo = (data) => new Date(new Date(data).getTime() - new Date(data).getTimezoneOffset() * MS_POR_MINUTO).toISOString().slice(0, 16);
const mensagem = (e) => (e instanceof ApiError ? e.message : 'Não foi possível concluir a operação.');
const quando = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

const MAX_LOTES_NA_LISTA = 40;

// Lotes que podem sair. Os escolhidos ficam no começo; a busca acha pelo lote ou pelo consignatário.
function EscolherLotes({ lotes, escolhidos, onMudar }) {
  const [busca, setBusca] = useState('');
  const termo = busca.trim().toLowerCase();
  const marcado = (l) => escolhidos.includes(l.lote);
  const achados = lotes.filter((l) => !marcado(l) && (!termo || `${l.lote} ${l.consignatario ?? ''}`.toLowerCase().includes(termo)));
  const visiveis = [...lotes.filter(marcado), ...achados.slice(0, MAX_LOTES_NA_LISTA)];
  const alternar = (lote) => onMudar(escolhidos.includes(lote) ? escolhidos.filter((x) => x !== lote) : [...escolhidos, lote]);
  return (
    <fieldset className="ag-lotes">
      <legend>Lotes que vão sair ({escolhidos.length} escolhido{escolhidos.length === 1 ? '' : 's'})</legend>
      <input className="usr-input" type="search" aria-label="Buscar lote ou consignatário" placeholder="Buscar lote ou consignatário" value={busca} onChange={(e) => setBusca(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
      <div className="ag-lotes__lista">
        {visiveis.map((l) => (
          <label key={l.lote} className="dsv-marcar">
            <input type="checkbox" checked={marcado(l)} onChange={() => alternar(l.lote)} />
            <span><b>{l.lote}</b> {l.consignatario ?? ''} <small>{l.etiquetas} etiqueta{l.etiquetas === 1 ? '' : 's'}</small></span>
          </label>
        ))}
        {visiveis.length === 0 && <p className="dsv-nota">Nenhum lote disponível para sair.</p>}
      </div>
      {achados.length > MAX_LOTES_NA_LISTA && <p className="dsv-nota">Mais {achados.length - MAX_LOTES_NA_LISTA} lotes. Digite para achar.</p>}
    </fieldset>
  );
}

// Criar ou mudar. Na mudança os lotes não aparecem: para trocar a carga, cancele e crie de novo.
function Formulario({ token, agendamento, docas, onFeito, onErro }) {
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

  async function criar(dados) {
    if (lotes.length === 0 && !(await confirmar('Nenhum lote escolhido. Criar o agendamento sem carga?'))) return;
    const r = await criarAgendamento(token, { ...dados, lotes });
    const fora = r.foraDoVeiculo.map((f) => `Lote ${f.lote}: ${f.etiquetas} etiqueta(s) não vão neste veículo (travadas, sem conferência ou em outro agendamento).`);
    onFeito([`Agendamento ${r.agendamento} criado com ${r.etiquetas} etiqueta(s).`, ...fora].join('\n'));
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
    <form className="usr-card dsv-form" onSubmit={enviar} autoComplete="off">
      <div className="dsv-grade">
        <label className="usr-field">Placa<input {...campo('placa')} required placeholder="ABC1D23" autoCapitalize="characters" /></label>
        <label className="usr-field">Data e hora<input {...campo('agendadoPara')} type="datetime-local" required min={novo ? minimo : undefined} /></label>
        <label className="usr-field">Doca<input {...campo('doca')} list="docas" placeholder="Escolha ou digite" /></label>
        <label className="usr-field">Transportadora<input {...campo('transportadora')} /></label>
        <label className="usr-field">Veículo<input {...campo('veiculo')} placeholder="Carreta, Truck…" /></label>
        <datalist id="docas">{docas.map((x) => <option key={x} value={x} />)}</datalist>
      </div>
      {novo && (opcoes === null ? <p className="usr-aviso">Carregando os lotes…</p> : <EscolherLotes lotes={opcoes.lotes} escolhidos={lotes} onMudar={setLotes} />)}
      <button type="submit" className="usr-btn usr-btn--primario">{novo ? 'Criar agendamento' : 'Salvar mudanças'}</button>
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

function Agendamento({ a, token, podeConduzir, podeReverter, livres, onFeito, onErro, onEditar, onAbrir, papel }) {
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
  const podeSair = a.travadas === 0 && pendentes === 0;
  const naDoca = ['CARREGANDO', 'CONFERIDO', 'RETIDO_BLOQUEIO'].includes(a.status);
  const motivos = [a.travadas > 0 && `${a.travadas} etiqueta(s) com trava ativa`, pendentes > 0 && `${pendentes} etiqueta(s) ainda não carregada(s)`].filter(Boolean);
  return (
    <article className="usr-card ag-cartao">
      <div className="dsv-item__linha"><strong className="ag-placa">{a.placa}</strong><span className={`selo selo--${tomDoStatus(a.status)}`}>{STATUS_AGENDA[a.status] ?? a.status}</span></div>
      <p>{quando(a.agendadoPara)} · {a.doca ?? 'Sem doca'}</p>
      <p>{a.transportadora ?? 'Sem transportadora'}</p>
      <p><b>{a.coletadas} de {a.etiquetas}</b> etiquetas carregadas</p>
      {naDoca && motivos.length > 0 && <p className="ag-motivo"><b>Não pode sair:</b> {motivos.join(' e ')}.</p>}
      <small>{a.agendamento}</small>
      {podeConduzir && !cancelando && (
        <div className="usr-acoes">
          {a.status === 'NO_PATIO' && <ChamarParaDoca a={a} livres={livres} onChamar={(doca) => executar(chamarParaDoca, { doca })} />}
          {naDoca && a.travadas > 0 && podeAbrir(papel, 'travas') && <button type="button" className="usr-btn usr-btn--primario" onClick={() => onAbrir('travas')}>Ver travas</button>}
          {naDoca && (
            <button type="button" className={`usr-btn usr-btn--${podeSair ? 'primario' : 'secundario'}`} onClick={() => perguntar(`Fechar e expedir ${a.agendamento}? As etiquetas saem do estoque.`, fecharAgendamento)}>Fechar e expedir</button>
          )}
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
const somarDia = (dia, n) => new Date(new Date(`${dia}T12:00:00Z`).getTime() + n * DIA_MS).toISOString().slice(0, 10);

function Dia({ dia, onMudar }) {
  const hoje = diaDe(new Date());
  return (
    <div className="ag-dia">
      <button type="button" className="usr-btn usr-btn--secundario" aria-label="Dia anterior" onClick={() => onMudar(somarDia(dia, -1))}>‹</button>
      <strong aria-live="polite">{dia === hoje ? 'Hoje, ' : ''}{nomeDoDia(dia)}</strong>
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
      <div className="dsv-item__linha"><strong className="ag-placa">{bloco.titulo}</strong><span className={`selo selo--${bloco.tom}`}>{bloco.texto}</span></div>
      <p>Contêiner para desova, {bloco.doca}</p>
      {tela && <div className="usr-acoes"><button type="button" className="usr-btn usr-btn--secundario" onClick={() => onAbrir(tela)}>Abrir desova</button></div>}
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
  const comum = { token, papel, podeConduzir, podeReverter, livres, onFeito: ok, onErro: erro, onEditar: setForm, onAbrir };
  const escolher = (b) => { setEscolhido(b.id); requestAnimationFrame(() => detalhe.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })); };

  return (
    <>
      <Cabecalho titulo={form === 'novo' ? 'Novo carregamento' : form ? `Mudar ${form.placa}` : 'Docas e carregamentos'} subtitulo={form && form !== 'novo' ? form.agendamento : undefined}
        acoes={podeConduzir && !form && <button type="button" className="cab__novo" onClick={() => setForm('novo')}>Novo carregamento</button>} />
      <main className={`usr-page dsv ${form ? '' : 'ag-pagina'}`}>
        {form && <Formulario token={token} agendamento={form === 'novo' ? null : form} docas={docas} onFeito={ok} onErro={erro} />}
        {!form && (
          <>
            <div className="ag-topo">
              <div className="dsv-alternar" role="group" aria-label="Como ver">
                {[['docas', 'Docas do dia'], ['lista', 'Lista']].map(([v, r]) => <button key={v} type="button" aria-pressed={modo === v} onClick={() => setModo(v)}>{r}</button>)}
              </div>
              {modo === 'docas' && <Dia dia={dia} onMudar={(d) => { setDia(d); setEscolhido(null); }} />}
            </div>
            {lista === null && <p className="usr-aviso">Carregando…</p>}
            {lista !== null && modo === 'docas' && (
              <>
                {esperando.length > 0 && (
                  <section className="usr-card ag-espera" aria-labelledby="ag-e">
                    <h2 id="ag-e">No terminal, esperando doca</h2>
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

// Modo TV: painel de parede. Mostra primeiro o que está atrasado ou parado, depois quanto do dia foi feito.
// Na TV ninguém clica: as páginas e os dois painéis (carregamentos e desovas) se alternam sozinhos. Um toque pausa e filtra.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchTodayDevanning, fetchTodayKpis, fetchTodayLoads } from '../api/tv.js';
import { LuRoLogo } from '../components/LuRoLogo.jsx';
import { formatBusinessDate, formatCount, formatDuration } from '../tv/format.js';
import { linhasDeCarregamento, linhasDeDesova, resumir, roteiro } from '../tv/painel.js';
import { useTituloDaAba } from '../utils/titulo.js';
import '../styles/tv.css';

const ATUALIZAR_MS = 60_000;
const PAGINA_MS = 12_000;
const PAINEL_MINIMO_MS = 24_000;
const PAUSA_TOQUE_MS = 60_000;
const PAUSA_BOTAO_MS = 600_000;
const ESCONDER_CONTROLES_MS = 5_000;
const TELA_DE_PAREDE = '(min-width: 1200px) and (orientation: landscape)';
const ABAS = [['carregamentos', 'Carregamentos'], ['desovas', 'Desovas']];

const relogio = (data) => data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

function useAgora() {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setAgora(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return agora;
}

function useMidia(consulta) {
  const [vale, setVale] = useState(() => window.matchMedia(consulta).matches);
  useEffect(() => {
    const m = window.matchMedia(consulta);
    const mudou = () => setVale(m.matches);
    m.addEventListener('change', mudou);
    return () => m.removeEventListener('change', mudou);
  }, [consulta]);
  return vale;
}

// Dados do dia: ao abrir e a cada 60 s. Se falhar, os últimos números continuam na tela com o aviso.
function useDadosDoDia(token, onSessionExpired) {
  const [estado, setEstado] = useState({ dados: null, erro: '', atualizado: null });
  useEffect(() => {
    let ativo = true;
    async function carregar() {
      try {
        const [kpis, loads, desovas] = await Promise.all([fetchTodayKpis(token), fetchTodayLoads(token), fetchTodayDevanning(token)]);
        if (ativo) setEstado({ dados: { kpis, loads, desovas }, erro: '', atualizado: new Date() });
      } catch (error) {
        if (!ativo) return;
        if (error.status === 401) { onSessionExpired(); return; }
        setEstado((e) => ({ ...e, erro: error.message }));
      }
    }
    carregar();
    const id = setInterval(carregar, ATUALIZAR_MS);
    return () => { ativo = false; clearInterval(id); };
  }, [token, onSessionExpired]);
  return estado;
}

// Quantas linhas inteiras cabem na lista. A altura da linha é a mesma conta do tv.css (78 px em 1920x1080).
const LINHA_PX = 78;
function useLinhasQueCabem(ref, ativo) {
  const [cabem, setCabem] = useState(5);
  useEffect(() => {
    if (!ativo) return undefined;
    const lista = ref.current;
    const medir = () => {
      const linha = LINHA_PX * Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
      setCabem(Math.max(1, Math.floor((lista.clientHeight + 1) / linha)));
    };
    const observador = new ResizeObserver(medir);
    observador.observe(lista);
    return () => observador.disconnect();
  }, [ref, ativo]);
  return cabem;
}

// Passo atual da alternância automática e quando troca.
function useAlternancia(passos, ligada) {
  const [atual, setAtual] = useState(passos[0]);
  const [trocaEm, setTrocaEm] = useState(null);
  const lista = useRef(passos);
  useEffect(() => { lista.current = passos; });
  const paginasDaAba = passos.filter((p) => p.aba === atual.aba).length;
  const duracao = Math.max(PAGINA_MS, Math.ceil(PAINEL_MINIMO_MS / Math.max(1, paginasDaAba)));
  useEffect(() => {
    if (!ligada) { setTrocaEm(null); return undefined; }
    setTrocaEm(Date.now() + duracao);
    const id = setTimeout(() => setAtual((a) => {
      const i = lista.current.findIndex((p) => p.aba === a.aba && p.pagina === a.pagina);
      return { ...lista.current[(i + 1) % lista.current.length] };
    }), duracao);
    return () => clearTimeout(id);
  }, [atual, ligada, duracao]);
  return { atual, setAtual, trocaEm };
}

function BarraDoDia({ grupos, total }) {
  const partes = [['concluido', 'concluídos'], ['operacao', 'em operação'], ['fila', 'na fila'], ['atencao', 'em atenção']];
  return (
    <div className="tv-dia" role="img" aria-label={partes.map(([g, nome]) => `${grupos[g]} ${nome}`).join(', ')}>
      {total > 0 && partes.filter(([g]) => grupos[g] > 0).map(([g]) => <span key={g} className={`tv-cor--${g}`} style={{ flexGrow: grupos[g] }} />)}
    </div>
  );
}

function Cartao({ tipo, rotulo, ativo, onClick, children }) {
  return (
    <button type="button" className={`tv-cartao tv-cartao--${tipo}`} aria-pressed={ativo} onClick={onClick}>
      <span className="tv-cartao__rotulo"><i className={`tv-cor--${tipo}`} aria-hidden="true" />{rotulo}</span>
      {children}
    </button>
  );
}

function Indicadores({ aba, dados, resumo, filtro, onFiltro }) {
  const { grupos, total, atrasados, problemas, proximo } = resumo;
  const carregamentos = aba === 'carregamentos';
  const { quantity, lots, loadingTime } = dados.kpis;
  const desova = dados.desovas.resumo;
  const cartao = (tipo) => ({ tipo, ativo: filtro === tipo, onClick: () => onFiltro(tipo) });
  const conta = (status) => (carregamentos ? dados.loads : dados.desovas.desovas).filter((x) => x.status === status).length;
  return (
    <section className="tv-indicadores" aria-label="Indicadores do dia">
      <Cartao {...cartao('concluido')} rotulo={carregamentos ? 'Carregamentos concluídos' : 'Desovas fechadas'}>
        <span className="tv-numero">{grupos.concluido}<small> de {total}</small></span>
        <BarraDoDia grupos={grupos} total={total} />
        <span className="tv-cartao__nota">
          {carregamentos
            ? `Volumes ${formatCount(Math.round(quantity.loaded))} de ${formatCount(Math.round(quantity.scheduled))} · Lotes ${lots.loaded} de ${lots.scheduled}`
            : `Volumes contados ${formatCount(desova.volumesContados)} de ${formatCount(desova.volumesDeclarados)}`}
        </span>
      </Cartao>
      <div className={grupos.atencao > 0 ? 'tv-alerta' : ''}>
        <Cartao {...cartao('atencao')} rotulo="Atenção">
          <span className="tv-numero">{grupos.atencao}</span>
          <span className="tv-cartao__nota">{grupos.atencao === 0 ? 'Tudo no prazo' : [atrasados > 0 && `${atrasados} ${atrasados === 1 ? 'atrasado' : 'atrasados'}`, problemas > 0 && `${problemas} com problema`].filter(Boolean).join(' · ')}</span>
        </Cartao>
      </div>
      <Cartao {...cartao('operacao')} rotulo="Em operação">
        <span className="tv-numero tv-numero--menor">{grupos.operacao}</span>
        <span className="tv-cartao__nota">{carregamentos ? `${conta('CARREGANDO')} carregando` : `${grupos.fila} aguardando`}
          {carregamentos && <><br />Tempo médio {loadingTime.averageSeconds > 0 ? formatDuration(loadingTime.averageSeconds) : '—'}</>}</span>
      </Cartao>
      {carregamentos
        ? (
          <Cartao {...cartao('fila')} rotulo="Na fila">
            <span className="tv-numero tv-numero--menor">{grupos.fila}</span>
            <span className="tv-cartao__nota">{proximo ? `Próximo às ${proximo}` : 'Ninguém esperando'}</span>
          </Cartao>
        ) : (
          <Cartao {...cartao('divergencia')} rotulo="Divergências">
            <span className="tv-divergencias">
              {[['Faltas', desova.faltas], ['Sobras', desova.sobras], ['Avarias', desova.avarias]].map(([nome, n]) => <span key={nome} className={n > 0 ? 'tv-divergencias__tem' : ''}>{nome}<b>{n}</b></span>)}
            </span>
          </Cartao>
        )}
    </section>
  );
}

const TITULO_LISTA = { concluido: 'Concluídos', atencao: 'Em atenção', operacao: 'Em operação', fila: 'Na fila', divergencia: 'Com divergência' };
const casa = (linha, filtro) => (filtro === 'divergencia' ? linha.divergencias > 0 : filtro ? linha.grupo === filtro : linha.grupo !== 'concluido');

function Linha({ l }) {
  const pct = l.total > 0 ? Math.min(100, Math.round((l.feito / l.total) * 100)) : 0;
  return (
    <li className={`tv-linha${l.grupo === 'atencao' ? ' tv-linha--atencao' : l.perto ? ' tv-linha--perto' : ''}`}>
      <strong className="tv-linha__forte">{l.forte}</strong>
      <span className="tv-linha__hora">{l.horario}</span>
      <span className="tv-linha__situacao"><i className={`tv-cor--${l.grupo}`} aria-hidden="true" />{l.situacao}</span>
      <strong className="tv-linha__doca">{l.doca ?? '—'}</strong>
      <span className="tv-linha__texto">{l.texto ?? '—'}</span>
      <span className="tv-linha__volumes"><span>{formatCount(l.feito)} de {formatCount(l.total)}</span><span className="tv-barra" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span></span>
    </li>
  );
}

function Quadro({ dados, erro, atualizado, agora, onExit }) {
  const parede = useMidia(TELA_DE_PAREDE);
  const [filtro, setFiltro] = useState(null);
  const [pausadoAte, setPausadoAte] = useState(0);
  const [quieto, setQuieto] = useState(false);
  const lista = useRef(null);
  const cabem = useLinhasQueCabem(lista, parede);
  const minuto = Math.floor(agora / 60_000);
  const linhas = useMemo(() => ({ carregamentos: linhasDeCarregamento(dados.loads, new Date(minuto * 60_000)), desovas: linhasDeDesova(dados.desovas.desovas, new Date(minuto * 60_000)) }), [dados, minuto]);
  const passos = roteiro({ carregamentos: linhas.carregamentos.filter((l) => casa(l, null)).length, desovas: linhas.desovas.filter((l) => casa(l, null)).length }, cabem);
  const pausado = agora.getTime() < pausadoAte;
  const automatico = parede && !pausado;
  const { atual, setAtual, trocaEm } = useAlternancia(passos, automatico);
  const { aba } = atual;

  const pausar = useCallback((ms) => setPausadoAte(Date.now() + ms), []);
  // A pausa acabou: o filtro sai junto e a alternância volta.
  useEffect(() => { if (parede && !pausado) setFiltro(null); }, [parede, pausado]);
  useEffect(() => {
    let id = null;
    const mexeu = () => { setQuieto(false); clearTimeout(id); id = setTimeout(() => setQuieto(true), ESCONDER_CONTROLES_MS); };
    function tecla(e) {
      mexeu();
      if (e.key !== ' ' || e.target.closest?.('button')) return;
      e.preventDefault();
      setPausadoAte((p) => (p > Date.now() ? 0 : Date.now() + PAUSA_BOTAO_MS));
    }
    mexeu();
    window.addEventListener('pointermove', mexeu);
    window.addEventListener('pointerdown', mexeu);
    window.addEventListener('keydown', tecla);
    return () => { clearTimeout(id); window.removeEventListener('pointermove', mexeu); window.removeEventListener('pointerdown', mexeu); window.removeEventListener('keydown', tecla); };
  }, []);

  const escolherAba = (v) => { pausar(PAUSA_TOQUE_MS); setFiltro(null); setAtual({ aba: v, pagina: 0 }); };
  const escolherFiltro = (g) => { pausar(PAUSA_TOQUE_MS); setFiltro((f) => (f === g ? null : g)); };

  const doPainel = linhas[aba];
  const daLista = doPainel.filter((l) => casa(l, filtro));
  const paginas = passos.filter((p) => p.aba === aba).length;
  const pagina = Math.min(atual.pagina, Math.max(0, paginas - 1));
  const visiveis = automatico ? daLista.slice(pagina * cabem, (pagina + 1) * cabem) : daLista;
  const segundos = trocaEm ? Math.max(0, Math.ceil((trocaEm - agora.getTime()) / 1000)) : null;
  const vazio = filtro ? 'Nenhum item nesta situação.' : doPainel.length > 0 ? 'Tudo concluído.' : aba === 'carregamentos' ? 'Nenhum carregamento hoje.' : 'Nenhuma desova hoje.';

  return (
    <div className={`tv${quieto && parede ? ' tv--quieto' : ''}`}>
      <header className="tv-topo">
        <LuRoLogo variant="tv" />
        <div className="tv-topo__titulo"><h1>{aba === 'carregamentos' ? 'Carregamentos de hoje' : 'Desovas'}</h1><p>{formatBusinessDate(dados.kpis.businessDate)}</p></div>
        <nav className="tv-abas" aria-label="Painel">
          {ABAS.map(([v, nome]) => {
            const alerta = resumir(linhas[v]).grupos.atencao;
            return <button key={v} type="button" aria-current={aba === v ? 'page' : undefined} onClick={() => escolherAba(v)}>{nome}{alerta > 0 && <b aria-label={`${alerta} em atenção`}>{alerta}</b>}</button>;
          })}
        </nav>
        <p className="tv-topo__hora">{relogio(agora)}</p>
      </header>

      <Indicadores aba={aba} dados={dados} resumo={resumir(doPainel)} filtro={filtro} onFiltro={escolherFiltro} />

      <section className={`tv-lista tv-lista--${aba}`} aria-label="Lista">
        <header><h2>{TITULO_LISTA[filtro] ?? 'Agora e a seguir'}</h2><span>{daLista.length} {aba === 'carregamentos' ? (daLista.length === 1 ? 'veículo' : 'veículos') : (daLista.length === 1 ? 'contêiner' : 'contêineres')}</span></header>
        <div className="tv-lista__colunas" aria-hidden="true">
          <span>{aba === 'carregamentos' ? 'Placa' : 'Contêiner'}</span><span>Horário</span><span>Situação</span><span>Doca</span><span>{aba === 'carregamentos' ? 'Transportadora' : 'BL master'}</span><span>Volumes</span>
        </div>
        <ul ref={lista} className={automatico ? '' : 'tv-lista--rolar'}>
          {visiveis.map((l) => <Linha key={l.id} l={l} />)}
          {daLista.length === 0 && <li className="tv-vazio">{vazio}</li>}
        </ul>
      </section>

      <footer className="tv-rodape">
        {erro
          ? <p className="tv-rodape__erro" role="status">Sem atualização desde {atualizado ? relogio(atualizado) : '--:--'}</p>
          : <p>Atualizado às {relogio(atualizado)}{automatico && paginas > 1 && ` · Página ${pagina + 1} de ${paginas}`}{automatico && segundos !== null && passos.length > 1 && ` · Troca em ${segundos} s`}{parede && pausado && ' · Pausado'}</p>}
        <div className="tv-rodape__botoes">
          {parede && <button type="button" onClick={() => (pausado ? setPausadoAte(0) : pausar(PAUSA_BOTAO_MS))}>{pausado ? 'Continuar' : 'Pausar'}</button>}
          {onExit && <button type="button" onClick={onExit}>Sair do modo TV</button>}
        </div>
      </footer>
    </div>
  );
}

export function TvScreen({ session, onExit, onSessionExpired }) {
  const agora = useAgora();
  const { dados, erro, atualizado } = useDadosDoDia(session.token, onSessionExpired);
  useTituloDaAba('Modo TV');
  if (dados) return <Quadro dados={dados} erro={erro} atualizado={atualizado} agora={agora} onExit={onExit} />;
  return (
    <div className="tv tv--espera">
      <LuRoLogo variant="tv" />
      <p role="status">{erro || 'Carregando indicadores…'}</p>
      {onExit && <button type="button" onClick={onExit}>Sair do modo TV</button>}
    </div>
  );
}

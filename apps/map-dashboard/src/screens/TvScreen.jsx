// Modo TV (spec, seção 9.5): painel do gestor, tema claro branco e roxo. Os cartões são clicáveis:
// ao clicar, a tabela mostra os veículos daquela categoria (placa, etiquetas, volumes, tempo).
import { useEffect, useState } from 'react';
import { fetchTodayKpis, fetchTodayLoads } from '../api/tv.js';
import { formatBusinessDate, formatClock, formatCount, formatDuration } from '../tv/format.js';
import '../styles/tv.css';

const DESIGN_WIDTH = 1920;
const DESIGN_HEIGHT = 1080;
const REFRESH_MS = 60_000;
const CLOCK_TICK_MS = 1_000;

const STATUS_LABEL = {
  AGENDADO: 'Agendado', NO_PATIO: 'No terminal', EM_DOCA: 'Em doca', CARREGANDO: 'Carregando',
  CONFERIDO: 'Concluído', FINALIZADO: 'Finalizado', RETIDO_BLOQUEIO: 'Retido', NO_SHOW: 'Não compareceu',
};

// Cada cartão filtra a tabela por um grupo de status.
const CATEGORIAS = {
  total: { titulo: 'Agendados', status: null, tom: 'total', icone: '▦' },
  concluded: { titulo: 'Concluídos', status: ['CONFERIDO', 'FINALIZADO'], tom: 'ok', icone: '✔' },
  inProgress: { titulo: 'Em andamento', status: ['EM_DOCA', 'CARREGANDO'], tom: 'active', icone: '▶' },
  pending: { titulo: 'Pendentes', status: ['AGENDADO', 'NO_PATIO'], tom: 'pending', icone: '◷' },
  withProblem: { titulo: 'Com problema', status: ['NO_SHOW', 'RETIDO_BLOQUEIO'], tom: 'alert', icone: '⚠' },
};

function computeScale() {
  return Math.min(window.innerWidth / DESIGN_WIDTH, window.innerHeight / DESIGN_HEIGHT);
}

function useScale() {
  const [scale, setScale] = useState(computeScale);
  useEffect(() => {
    const onResize = () => setScale(computeScale());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return scale;
}

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), CLOCK_TICK_MS);
    return () => clearInterval(id);
  }, []);
  return now;
}

// Indicadores e lista de carregamentos: ao abrir e a cada 60 s.
function useTodayData(token, onSessionExpired) {
  const [state, setState] = useState({ kpis: null, loads: [], error: '', updatedAt: null });
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [kpis, loads] = await Promise.all([fetchTodayKpis(token), fetchTodayLoads(token)]);
        if (active) setState({ kpis, loads, error: '', updatedAt: new Date() });
      } catch (error) {
        if (!active) return;
        if (error.status === 401) { onSessionExpired(); return; }
        setState((previous) => ({ ...previous, error: error.message }));
      }
    }
    load();
    const id = setInterval(load, REFRESH_MS);
    return () => { active = false; clearInterval(id); };
  }, [token, onSessionExpired]);
  return state;
}

function percent(parte, total) {
  return total > 0 ? Math.round((parte / total) * 100) : 0;
}

function Barra({ valor }) {
  return (
    <div className="tv-barra" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={valor}>
      <div className="tv-barra__fill" style={{ width: `${Math.min(100, valor)}%` }} />
    </div>
  );
}

function hora(iso) {
  return iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '—';
}

function Tabela({ loads, titulo }) {
  return (
    <section className="tv-tabela" aria-label={titulo}>
      <header className="tv-tabela__head">
        <h2>{titulo}</h2>
        <span>{loads.length} veículo(s)</span>
      </header>
      {loads.length === 0 ? (
        <p className="tv-vazio">Nenhum veículo nesta categoria.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Placa</th><th>Transportadora</th><th>Doca</th><th>Status</th><th>Agendado</th>
              <th>Etiquetas</th><th>Lotes</th><th>Volumes</th><th>Tempo</th><th>Iniciado por</th>
            </tr>
          </thead>
          <tbody>
            {loads.map((l) => (
              <tr key={l.agendamento}>
                <td className="tv-forte">{l.placa}</td>
                <td>{l.transportadora ?? '—'}</td>
                <td>{l.doca ?? '—'}</td>
                <td><span className={`tv-status tv-status--${l.status}`}>{STATUS_LABEL[l.status] ?? l.status}</span></td>
                <td>{hora(l.agendadoPara)}</td>
                <td>
                  {l.coletadas}/{l.etiquetas}
                  <Barra valor={percent(l.coletadas, l.etiquetas)} />
                </td>
                <td>{l.lotes}</td>
                <td>{formatCount(Math.round(l.volumesCarregados))}/{formatCount(Math.round(l.volumes))}</td>
                <td>{l.inicio ? formatDuration(l.duracaoSeg) : '—'}</td>
                <td>{l.iniciadoPor ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function KpiBoard({ kpis, loads, error, updatedAt, now, onExit }) {
  const [categoria, setCategoria] = useState('total');
  const { vehicles, lots, quantity, loadingTime } = kpis;
  const filtro = CATEGORIAS[categoria].status;
  const visiveis = filtro ? loads.filter((l) => filtro.includes(l.status)) : loads;

  return (
    <div className="tv">
      <header className="tv__header">
        <div className="brand brand--tv">
          <span className="brand__mark" aria-hidden="true" />
          <span><span className="brand__name">LuRo</span><span className="brand__sub">WMS</span></span>
        </div>
        <div className="tv__title">
          <h1>Carregamentos de hoje</h1>
          <p>{formatBusinessDate(kpis.businessDate)}</p>
        </div>
        <p className="tv__clock" aria-live="off">{formatClock(now)}</p>
      </header>

      <section className="tv-vehicles" aria-label="Veículos do dia">
        {Object.entries(CATEGORIAS).map(([chave, c]) => (
          <button key={chave} type="button" aria-pressed={categoria === chave}
            className={`tv-tile tv-tile--${c.tom}${categoria === chave ? ' tv-tile--ativo' : ''}`}
            onClick={() => setCategoria(chave)}>
            <span className="tv-tile__label"><span aria-hidden="true">{c.icone}</span> {c.titulo}</span>
            <span className="tv-tile__value">{formatCount(vehicles[chave])}</span>
          </button>
        ))}
      </section>

      <section className="tv-resumo" aria-label="Lotes, volumes e tempo">
        <article className="tv-card">
          <p className="tv-card__label">Lotes carregados</p>
          <p className="tv-card__value">{formatCount(lots.loaded)}<small> de {formatCount(lots.scheduled)}</small></p>
          <Barra valor={percent(lots.loaded, lots.scheduled)} />
        </article>
        <article className="tv-card">
          <p className="tv-card__label">Volumes carregados</p>
          <p className="tv-card__value">{formatCount(Math.round(quantity.loaded))}<small> de {formatCount(Math.round(quantity.scheduled))} ({quantity.loadedPercent}%)</small></p>
          <Barra valor={quantity.loadedPercent} />
        </article>
        <article className="tv-card tv-card--tempo">
          <div><p className="tv-card__label">Tempo médio</p><p className="tv-card__value">{formatDuration(loadingTime.averageSeconds)}</p></div>
          <div><p className="tv-card__label">Tempo total</p><p className="tv-card__value">{formatDuration(loadingTime.totalSeconds)}</p></div>
          <div><p className="tv-card__label">Em andamento</p><p className="tv-card__value">{formatDuration(loadingTime.inProgressSeconds)}</p></div>
        </article>
      </section>

      <Tabela loads={visiveis} titulo={CATEGORIAS[categoria].titulo} />

      <footer className="tv__footer">
        {error
          ? <p className="tv__status tv__status--error" role="status">{error}</p>
          : <p className="tv__status" role="status">Atualizado às {updatedAt ? formatClock(updatedAt) : '--:--'} · atualiza a cada 60 s · clique nos cartões para ver os veículos</p>}
        {onExit && <button type="button" className="tv__exit" onClick={onExit}>Sair do modo TV</button>}
      </footer>
    </div>
  );
}

export function TvScreen({ session, onExit, onSessionExpired }) {
  const scale = useScale();
  const now = useNow();
  const { kpis, loads, error, updatedAt } = useTodayData(session.token, onSessionExpired);

  return (
    <div className="tv-stage" style={{ width: DESIGN_WIDTH * scale, height: DESIGN_HEIGHT * scale }}>
      <div className="tv-scale" style={{ transform: `scale(${scale})` }}>
        {kpis
          ? <KpiBoard kpis={kpis} loads={loads} error={error} updatedAt={updatedAt} now={now} onExit={onExit} />
          : <p className="tv__loading" role="status">{error || 'Carregando indicadores…'}</p>}
      </div>
    </div>
  );
}

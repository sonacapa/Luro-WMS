// Modo TV (spec, seção 9.5 e 18.3/18.4): somente leitura, sem botões de ação, layout fixo de 1920x1080.
import { useEffect, useState } from 'react';
import { fetchTodayKpis } from '../api/tv.js';
import { formatBusinessDate, formatClock, formatCount, formatDuration } from '../tv/format.js';
import '../styles/tv.css';

const DESIGN_WIDTH = 1920;
const DESIGN_HEIGHT = 1080;
const REFRESH_MS = 60_000;
const CLOCK_TICK_MS = 1_000;

// Escala o layout fixo para caber na tela sem barras de rolagem.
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

// Atualiza ao abrir e a cada 60 s (segurança, spec 9.5). A atualização por WebSocket entra com o módulo de tempo real.
function useTodayKpis(token, onSessionExpired) {
  const [state, setState] = useState({ kpis: null, error: '', updatedAt: null });

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const kpis = await fetchTodayKpis(token);
        if (active) setState({ kpis, error: '', updatedAt: new Date() });
      } catch (error) {
        if (!active) return;
        if (error.status === 401) {
          onSessionExpired();
          return;
        }
        setState((previous) => ({ ...previous, error: error.message }));
      }
    }
    load();
    const id = setInterval(load, REFRESH_MS);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [token, onSessionExpired]);

  return state;
}

function VehicleTile({ symbol, label, value, tone }) {
  return (
    <article className={`tv-tile tv-tile--${tone}`}>
      <p className="tv-tile__label">
        <span aria-hidden="true">{symbol}</span> {label}
      </p>
      <p className="tv-tile__value">{formatCount(value)}</p>
    </article>
  );
}

function QuantityBar({ loaded, scheduled, percent }) {
  const width = Math.min(100, Math.max(0, percent));
  return (
    <section className="tv-volume" aria-label="Quantidade carregada">
      <header className="tv-volume__head">
        <span>Volumes carregados</span>
        <span className="tv-volume__percent">{percent}%</span>
      </header>
      <div
        className="tv-volume__track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div className="tv-volume__fill" style={{ width: `${width}%` }} />
      </div>
      <p className="tv-volume__detail">
        {formatCount(loaded)} de {formatCount(scheduled)} volumes agendados
      </p>
    </section>
  );
}

function KpiBoard({ kpis, error, updatedAt, now, onExit }) {
  const { vehicles, lots, quantity, loadingTime } = kpis;
  return (
    <div className="tv">
      <header className="tv__header">
        <div className="brand brand--tv">
          <span className="brand__mark" aria-hidden="true" />
          <span>
            <span className="brand__name">LuRo</span>
            <span className="brand__sub">WMS</span>
          </span>
        </div>
        <div className="tv__title">
          <h1>Carregamentos de hoje</h1>
          <p>{formatBusinessDate(kpis.businessDate)}</p>
        </div>
        <p className="tv__clock" aria-live="off">{formatClock(now)}</p>
      </header>

      <section className="tv-vehicles" aria-label="Veículos do dia">
        <VehicleTile symbol="▦" label="Agendados" value={vehicles.total} tone="total" />
        <VehicleTile symbol="✔" label="Concluídos" value={vehicles.concluded} tone="ok" />
        <VehicleTile symbol="▶" label="Em andamento" value={vehicles.inProgress} tone="active" />
        <VehicleTile symbol="◷" label="Pendentes" value={vehicles.pending} tone="pending" />
        <VehicleTile symbol="⚠" label="Com problema" value={vehicles.withProblem} tone="alert" />
      </section>

      <section className="tv-row" aria-label="Lotes e quantidade">
        <article className="tv-card">
          <p className="tv-card__label">Lotes agendados</p>
          <p className="tv-card__value">{formatCount(lots.scheduled)}</p>
          <p className="tv-card__label">Lotes carregados</p>
          <p className="tv-card__value">{formatCount(lots.loaded)}</p>
        </article>
        <div className="tv-row__wide">
          <QuantityBar
            loaded={quantity.loaded}
            scheduled={quantity.scheduled}
            percent={quantity.loadedPercent}
          />
        </div>
      </section>

      <section className="tv-row tv-row--even" aria-label="Tempo de carregamento">
        <article className="tv-card">
          <p className="tv-card__label">Tempo médio por carregamento concluído</p>
          <p className="tv-card__value">{formatDuration(loadingTime.averageSeconds)}</p>
        </article>
        <article className="tv-card">
          <p className="tv-card__label">Tempo total de carregamento</p>
          <p className="tv-card__value">{formatDuration(loadingTime.totalSeconds)}</p>
        </article>
      </section>

      <footer className="tv__footer">
        {error ? (
          <p className="tv__status tv__status--error" role="status">{error}</p>
        ) : (
          <p className="tv__status" role="status">
            Atualizado às {updatedAt ? formatClock(updatedAt) : '--:--'} · atualiza a cada 60 s
          </p>
        )}
        {onExit && (
          <button type="button" className="tv__exit" onClick={onExit}>
            Sair do modo TV
          </button>
        )}
      </footer>
    </div>
  );
}

export function TvScreen({ session, onExit, onSessionExpired }) {
  const scale = useScale();
  const now = useNow();
  const { kpis, error, updatedAt } = useTodayKpis(session.token, onSessionExpired);

  return (
    <div className="tv-stage" style={{ width: DESIGN_WIDTH * scale, height: DESIGN_HEIGHT * scale }}>
      <div className="tv-scale" style={{ transform: `scale(${scale})` }}>
        {kpis ? (
          <KpiBoard kpis={kpis} error={error} updatedAt={updatedAt} now={now} onExit={onExit} />
        ) : (
          <p className="tv__loading" role="status">
            {error || 'Carregando indicadores…'}
          </p>
        )}
      </div>
    </div>
  );
}

// Logo LuRo WMS (versão aprovada: escudo com L e R entrelaçados, gradiente roxo para ciano). Arquivo de referência: branding/luro_logo_v2.svg
import '../styles/logo.css';

const GRADIENT_ID = 'luroGrad';

export function LuRoIcon({ size = 32, title = 'LuRo WMS' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={title} focusable="false">
      <defs>
        <linearGradient id={GRADIENT_ID} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#2B2A7F" />
          <stop offset="0.5" stopColor="#5A4FCF" />
          <stop offset="1" stopColor="#22B8F0" />
        </linearGradient>
      </defs>
      <g fill="none" stroke={`url(#${GRADIENT_ID})`} strokeWidth="7" strokeLinejoin="miter" strokeLinecap="butt">
        <path d="M14 12 V66 L50 92 L86 66 V12" />
        <path d="M28 30 V70 H48" />
        <path d="M50 76 V38 H64 Q74 38 74 48 Q74 58 64 58 H50" />
        <path d="M62 58 L80 80" />
      </g>
    </svg>
  );
}

export function LuRoLogo({ size = 32, variant = 'header' }) {
  return (
    <span className={`luro-logo luro-logo--${variant}`}>
      <LuRoIcon size={size} />
      <span className="luro-logo__text">
        <span className="luro-logo__name">LuRo</span>
        <span className="luro-logo__sub">WMS</span>
      </span>
    </span>
  );
}

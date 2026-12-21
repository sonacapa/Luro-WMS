// Logo LuRo WMS, Opção 03 (escudo com L e R em traço vazado). Spec: branding/luro_logo_opcao03.svg
import '../styles/logo.css';

const GRADIENT_ID = 'luroGrad';

export function LuRoIcon({ size = 32, title = 'LuRo WMS' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={title} focusable="false">
      <defs>
        <linearGradient id={GRADIENT_ID} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#1E1B4B" />
          <stop offset="50%" stopColor="#3B378E" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
      </defs>
      <g fill="none" stroke={`url(#${GRADIENT_ID})`} strokeWidth="6" strokeLinejoin="miter" strokeLinecap="butt">
        <path d="M50 8 L88 20 V52 C88 74 70 88 50 96 C30 88 12 74 12 52 V20 Z" />
        <path d="M30 30 V68 H50" />
        <path d="M58 68 V30 H72 L80 38 L72 50 H58" />
        <path d="M68 50 L80 68" />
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

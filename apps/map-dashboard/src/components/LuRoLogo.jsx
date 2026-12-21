// Logo LuRo WMS, recortada da arte aprovada (ícone e texto em uma só imagem, fundo transparente).
// Arquivos: public/brand/luro-logo.png (completa) e public/brand/luro-icone.png (só o ícone, usada no favicon).
import '../styles/logo.css';

export function LuRoLogo({ variant = 'header' }) {
  return (
    <img
      className={`luro-logo luro-logo--${variant}`}
      src="/brand/luro-logo.png"
      alt="LuRo WMS"
      width={487}
      height={222}
      decoding="async"
    />
  );
}

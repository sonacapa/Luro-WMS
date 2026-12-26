import { ICONES } from '../navegacao.js';

export function Icone({ nome }) {
  return <svg className="icone" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONES[nome]} /></svg>;
}

// Data e hora curtas, como se fala: "Hoje, 11:00", "Ontem, 17:40" ou "24/12, 09:15".
const FUSO = 'America/Sao_Paulo';
const DIA_MS = 86_400_000;
const dia = (d) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: FUSO });
export const horaDe = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: FUSO });
export function quandoCurto(iso, agora = new Date()) {
  if (!iso) return 'Nunca';
  const d = new Date(iso);
  if (dia(d) === dia(agora)) return `Hoje, ${horaDe(iso)}`;
  if (dia(d) === dia(new Date(agora.getTime() - DIA_MS))) return `Ontem, ${horaDe(iso)}`;
  const mesmoAno = dia(d).slice(-4) === dia(agora).slice(-4);
  return `${mesmoAno ? dia(d).slice(0, 5) : dia(d)}, ${horaDe(iso)}`;
}

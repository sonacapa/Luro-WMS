// Quando um carregamento conta como atrasado. A TV usa o mesmo número (apps/map-dashboard/src/tv/painel.js).
export const TOLERANCIA_MIN = 20;
const MIN_MS = 60_000;

// Minutos desde o horário marcado, ou 0 enquanto está dentro da tolerância.
export function minutosDeAtraso(marcado, agora) {
  const passou = Math.floor((agora - new Date(marcado)) / MIN_MS);
  return passou >= TOLERANCIA_MIN ? passou : 0;
}

// Formatação dos indicadores do TV (spec, seção 9.5). Funções puras, sem efeitos colaterais.

const INTEGER_FORMAT = new Intl.NumberFormat('pt-BR');

function twoDigits(value) {
  return String(value).padStart(2, '0');
}

// Segundos viram hh:mm (a spec pede esse formato no painel).
export function formatDuration(totalSeconds) {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${twoDigits(hours)}:${twoDigits(minutes)}`;
}

export function formatCount(value) {
  return INTEGER_FORMAT.format(value);
}

// 2026-12-20 -> "sábado, 20/12/2026" (data de negócio, sem depender do fuso do navegador).
export function formatBusinessDate(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' }).format(date);
  return `${weekday}, ${twoDigits(day)}/${twoDigits(month)}/${year}`;
}

export function formatClock(date) {
  return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

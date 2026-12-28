// O desenho do caminhão enchendo. O sistema sabe quantas etiquetas entraram, não em que ponto do baú cada uma ficou. Funções puras.
export const CORES = 4;
const MAX_VAGAS = 40;

// Lotes na ordem em que entram, cada um com a sua cor. O que está sendo carregado vem depois do que já fechou.
export function resumoPorLote(etiquetas) {
  const lotes = new Map();
  for (const e of etiquetas) {
    const lote = e.lote ?? 'SEM LOTE';
    if (!lotes.has(lote)) lotes.set(lote, { lote, total: 0, dentro: 0, inicio: Infinity });
    const l = lotes.get(lote);
    l.total += 1;
    if (e.coletada) { l.dentro += 1; l.inicio = Math.min(l.inicio, new Date(e.coletadaEm ?? 0).getTime()); }
  }
  return [...lotes.values()].sort((a, b) => a.inicio - b.inicio || a.lote.localeCompare(b.lote, 'pt-BR', { numeric: true })).map(({ inicio, ...l }, i) => ({ ...l, cor: i % CORES }));
}

// Quadros do baú: os cheios com a cor do lote, o que acabou de entrar marcado e os que faltam vazios. Carga grande: cada quadro vale mais de uma etiqueta.
export function vagasDoCaminhao(etiquetas, ultima = null) {
  const porVaga = Math.max(1, Math.ceil(etiquetas.length / MAX_VAGAS));
  const cores = new Map(resumoPorLote(etiquetas).map((l) => [l.lote, l.cor]));
  const dentro = etiquetas.filter((e) => e.coletada).sort((a, b) => cores.get(a.lote ?? 'SEM LOTE') - cores.get(b.lote ?? 'SEM LOTE') || new Date(a.coletadaEm) - new Date(b.coletadaEm));
  const vagas = Array.from({ length: Math.ceil(etiquetas.length / porVaga) }, (_, i) => {
    const grupo = dentro.slice(i * porVaga, (i + 1) * porVaga);
    return { cor: grupo.length > 0 ? cores.get(grupo[0].lote ?? 'SEM LOTE') : null, agora: ultima !== null && grupo.some((e) => e.etiqueta === ultima) };
  });
  return { vagas, porVaga };
}

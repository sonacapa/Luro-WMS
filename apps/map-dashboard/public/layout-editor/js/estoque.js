// estoque.js: liga a planta do editor (rua, prateleira, nível, posição) à ocupação do banco. Sem DOM.
import { codeFromName } from './model.js';

const COR_DTA = '#e6bd62';
const COR_NACIONAL = '#8cc4a4';
const COR_OCUPADA = '#c9c2df';

// Cor da carga pelo regime. Posição vazia não tem cor (null).
export function corDoRegime(regime) {
  if (regime === 'DTA') return COR_DTA;
  if (regime === 'NACIONAL') return COR_NACIONAL;
  return null;
}

// Índice por rua|rack|nível|posição, para achar a carga de uma posição em tempo constante.
export function indexarOcupacao(slots) {
  const indice = new Map();
  for (const slot of slots) {
    indice.set(`${slot.rua}|${slot.rack}|${slot.nivel}|${slot.posicao}`, slot);
  }
  return indice;
}

// Carga de uma posição da planta. A rua e a prateleira são pelo nome, com o mesmo código usado no banco.
export function cargaDaPosicao(shelf, rua, nivel, posicao, indice) {
  const chave = `${codeFromName(rua?.nome)}|${codeFromName(shelf.nome)}|${nivel}|${posicao}`;
  const slot = indice.get(chave);
  if (!slot || slot.lpn === null) return null;
  return slot;
}

export function resumoOcupacao(slots) {
  const ocupadas = slots.filter((s) => s.lpn !== null).length;
  return { ocupadas, total: slots.length };
}

// Filtros do mapa. "todas" mostra qualquer carga; os demais separam por agendamento, bloqueio, regime ou vazio.
export const FILTROS = ['todas', 'agendada', 'retida', 'dta', 'nacional', 'livre'];

export function casaFiltro(carga, filtro) {
  if (filtro === 'livre') return carga === null;
  if (carga === null) return false;
  switch (filtro) {
    case 'todas': return true;
    case 'agendada': return carga.agendamento !== null && carga.agendamento !== undefined;
    case 'retida': return carga.bloqueada === true || carga.statusAgendamento === 'RETIDO_BLOQUEIO';
    case 'dta': return carga.regime === 'DTA';
    case 'nacional': return carga.regime === 'NACIONAL';
    default: return false;
  }
}

const COR_FILTRO = { agendada: '#8fb1dd', retida: '#c4685c', dta: COR_DTA, nacional: COR_NACIONAL, livre: '#e3e8ef' };

// Cor da carga no 2D e no 3D: o que impede a saída vem primeiro, depois o que já tem veículo, depois o regime.
export function corDaSituacao(carga) {
  if (casaFiltro(carga, 'retida')) return COR_FILTRO.retida;
  if (casaFiltro(carga, 'agendada')) return COR_FILTRO.agendada;
  return carga.regime === 'DTA' ? COR_DTA : COR_OCUPADA;
}

export function corDoFiltro(filtro) {
  return COR_FILTRO[filtro] ?? null;
}

// Cargas agrupadas por lote: volumes somados e posições de cada lote.
export function agruparLotes(cargas) {
  const grupos = new Map();
  for (const carga of cargas) {
    const chave = carga.lote ?? null;
    if (!grupos.has(chave)) grupos.set(chave, { lote: chave, volumes: 0, posicoes: 0, enderecos: [] });
    const grupo = grupos.get(chave);
    grupo.volumes += Number(carga.volumes ?? 0);
    grupo.posicoes += 1;
    grupo.enderecos.push(carga.endereco);
  }
  return [...grupos.values()].sort((a, b) => String(a.lote).localeCompare(String(b.lote)));
}

// Busca por número do lote ou por endereço (código curto ou interno). Não diferencia maiúsculas; termo vazio não acha nada.
export function buscarCargas(cargas, termo) {
  const t = String(termo ?? '').trim().toLowerCase();
  if (t === '') return [];
  return cargas.filter((c) =>
    String(c.lote ?? '').toLowerCase().includes(t)
    || String(c.endereco ?? '').toLowerCase().includes(t)
    || String(c.codigoCurto ?? '').toLowerCase().includes(t));
}

// Ocupação do armazém: total, ocupadas, livres e percentual cheio (arredondado).
export function resumoOcupacaoCompleto(slots) {
  const total = slots.length;
  const ocupadas = slots.filter((s) => s.lpn !== null && s.lpn !== undefined).length;
  const livres = total - ocupadas;
  const percentual = total === 0 ? 0 : Math.round((ocupadas / total) * 100);
  return { total, ocupadas, livres, percentual };
}

// Com filtro, a carga que não bate fica mais clara (mistura com branco) e a que bate mantém a cor.
// No 3D a forma mostra a embalagem e a cor mostra a situação.
export function esmaecerCor(hex, fator = 0.7) {
  const n = Number.parseInt(hex.slice(1), 16);
  const misturar = (canal) => Math.round(canal + (255 - canal) * fator);
  const r = misturar((n >> 16) & 255);
  const g = misturar((n >> 8) & 255);
  const b = misturar(n & 255);
  return '#' + [r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('');
}

export function corDaCargaNoFiltro(corEmbalagem, carga, filtro) {
  if (filtro === 'todas' || casaFiltro(carga, filtro)) return corEmbalagem;
  return esmaecerCor(corEmbalagem, 0.7);
}

// Código curto de uma posição: prateleira + posição (2 dígitos ou mais) + nível (sempre 2 dígitos).
// Ex.: P-2002 = prateleira P, posição 20, nível 02. Como o nível tem sempre 2 dígitos, o código não é ambíguo.
export function rotuloPosicao(nomePrateleira, posicao, nivel) {
  const pos = String(posicao).padStart(2, '0');
  const niv = String(nivel).padStart(2, '0');
  return `${nomePrateleira}-${pos}${niv}`;
}

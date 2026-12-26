// model.js: modelo do layout (dados, códigos das posições, validação e arquivo JSON). Sem DOM.
import { rotatePoint } from './geo.js';

export const LAYOUT_VERSION = 1;
const MAX_POSITIONS = 120;
const MAX_LEVELS = 20;
const MAX_NAME = 40;

export function emptyLayout() {
  return { versao: LAYOUT_VERSION, ruas: [], prateleiras: [] };
}

// "Rua 1" -> "RUA1". Tira acentos, espaços e símbolos.
export function codeFromName(name) {
  return String(name ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

const pad2 = (n) => String(n).padStart(2, '0');

// Endereço de uma posição: RUA-PRATELEIRA-pp-Nll (ex.: RUA1-A-01-N01).
export function positionCode(ruaName, shelfName, position, level) {
  const rua = codeFromName(ruaName) || 'SEMRUA';
  const shelf = codeFromName(shelfName) || 'X';
  return `${rua}-${shelf}-${pad2(position)}-N${pad2(level)}`;
}

// Posições de uma prateleira: uma entrada por posição e nível, com o centro no mapa.
export function shelfPositions(shelf, rua) {
  const list = [];
  for (let level = 1; level <= shelf.niveis; level += 1) {
    for (let position = 1; position <= shelf.posicoes; position += 1) {
      const lx = (position - 0.5) * shelf.larguraPosicao;
      const ly = shelf.profundidade / 2;
      const [dx, dy] = rotatePoint(lx, ly, shelf.rotacao);
      list.push({
        codigo: positionCode(rua?.nome, shelf.nome, position, level),
        prateleira: shelf.id,
        posicao: position,
        nivel: level,
        x: shelf.x + dx,
        y: shelf.y + dy,
      });
    }
  }
  return list;
}

// Próximo id livre: prefixo + número maior que todos os existentes.
export function nextId(prefix, items) {
  let max = 0;
  for (const item of items) {
    const n = Number(String(item.id).slice(prefix.length));
    if (String(item.id).startsWith(prefix) && Number.isInteger(n)) max = Math.max(max, n);
  }
  return `${prefix}${max + 1}`;
}

function checkName(value, label, errors) {
  if (typeof value !== 'string' || value.trim() === '' || value.length > MAX_NAME) {
    errors.push(`${label}: nome obrigatório (até ${MAX_NAME} caracteres).`);
  }
}

function checkNumber(value, label, errors, { min = -Infinity, max = 99999, exclusiveMin = false } = {}) {
  const ok = typeof value === 'number' && Number.isFinite(value) && value <= max
    && (exclusiveMin ? value > min : value >= min);
  if (!ok) errors.push(`${label}: número inválido.`);
}

function checkStreet(rua, index, errors) {
  const label = `Rua ${index + 1}`;
  checkName(rua.nome, label, errors);
  for (const key of ['x1', 'y1', 'x2', 'y2']) checkNumber(rua[key], `${label} (${key})`, errors);
  checkNumber(rua.largura, `${label} (largura)`, errors, { min: 0, exclusiveMin: true });
  if (rua.x1 === rua.x2 && rua.y1 === rua.y2) errors.push(`${label}: início e fim são o mesmo ponto.`);
}

function checkShelf(shelf, index, streetIds, errors) {
  const label = `Prateleira ${index + 1}`;
  checkName(shelf.nome, label, errors);
  if (!Number.isInteger(shelf.posicoes) || shelf.posicoes < 1 || shelf.posicoes > MAX_POSITIONS) {
    errors.push(`${label}: posições deve ser um número inteiro de 1 a ${MAX_POSITIONS}.`);
  }
  if (!Number.isInteger(shelf.niveis) || shelf.niveis < 1 || shelf.niveis > MAX_LEVELS) {
    errors.push(`${label}: níveis deve ser um número inteiro de 1 a ${MAX_LEVELS}.`);
  }
  checkNumber(shelf.x, `${label} (x)`, errors);
  checkNumber(shelf.y, `${label} (y)`, errors);
  checkNumber(shelf.rotacao, `${label} (rotação)`, errors);
  checkNumber(shelf.larguraPosicao, `${label} (largura da posição)`, errors, { max: 20, min: 0, exclusiveMin: true });
  checkNumber(shelf.alturaNivel, `${label} (altura do nível)`, errors, { max: 20, min: 0, exclusiveMin: true });
  checkNumber(shelf.profundidade, `${label} (profundidade)`, errors, { max: 20, min: 0, exclusiveMin: true });
  if (shelf.ruaId !== null && !streetIds.has(shelf.ruaId)) {
    errors.push(`${label}: encostada em uma rua que não existe.`);
  }
}

// Confere a estrutura do arquivo antes de usar. Devolve { ok, errors }.
export function validateLayout(data) {
  const errors = [];
  if (!data || typeof data !== 'object') return { ok: false, errors: ['Arquivo vazio ou fora do formato.'] };
  if (data.versao !== LAYOUT_VERSION) errors.push(`Versão do arquivo deve ser ${LAYOUT_VERSION}.`);
  if (!Array.isArray(data.ruas) || !Array.isArray(data.prateleiras)) {
    errors.push('O arquivo precisa ter as listas "ruas" e "prateleiras".');
    return { ok: false, errors };
  }
  if (data.zonas !== undefined && !Array.isArray(data.zonas)) return { ok: false, errors: ['As zonas estão fora do formato.'] };
  if ([...data.ruas, ...data.prateleiras, ...(data.zonas ?? [])].some((item) => !item || typeof item !== 'object')) return { ok: false, errors: ['Há um item fora do formato.'] };
  data.ruas.forEach((rua, i) => checkStreet(rua, i, errors));
  const streetIds = new Set(data.ruas.map((rua) => rua.id));
  data.prateleiras.forEach((shelf, i) => checkShelf(shelf, i, streetIds, errors));
  return { ok: errors.length === 0, errors };
}

export function exportLayout(layout) {
  return JSON.stringify(layout, null, 2);
}

// Lê o texto de um arquivo. Lança erro legível se não for JSON ou não for um layout válido.
export function parseLayout(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('O arquivo não é um JSON válido.');
  }
  const result = validateLayout(data);
  if (!result.ok) throw new Error(result.errors.join(' '));
  return data;
}

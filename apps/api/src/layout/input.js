// Validação da entrada do layout (spec, seções 3.2 e 9.4). Erros de forma geram DADOS_INVALIDOS; posição fora da grade gera GEOMETRIA_INVALIDA.
import { DomainError } from '../http/problem.js';

const CODE_PATTERN = /^[A-Z0-9_-]{1,24}$/;
const RACK_TYPES = ['PRATELEIRA', 'PORTA_PALLET', 'PALETE_SIMPLES', 'PICKING'];
const ROTATIONS = [0, 90, 180, 270];
const MAX_LEVELS = 20;
const MAX_POSITIONS_PER_LEVEL = 120;
const GRID_STEP_M = 0.5;
const GRID_TOLERANCE = 1e-9;

function invalid(detail) {
  return new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail });
}

function geometryInvalid(detail) {
  return new DomainError({ status: 400, code: 'GEOMETRIA_INVALIDA', title: 'Geometria inválida', detail });
}

function readCode(value, label) {
  if (typeof value !== 'string') throw invalid(`${label} obrigatório.`);
  const code = value.trim().toUpperCase();
  if (!CODE_PATTERN.test(code)) throw invalid(`${label} inválido: use letras, números, "_" ou "-".`);
  return code;
}

function readNumber(value, label, { defaultValue, min = -Infinity, exclusiveMin = false } = {}) {
  const number = value === undefined ? defaultValue : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) throw invalid(`${label} deve ser um número.`);
  const belowMin = exclusiveMin ? number <= min : number < min;
  if (belowMin) throw invalid(`${label} fora do intervalo permitido.`);
  return number;
}

function readInteger(value, label, { min, max }) {
  const number = readNumber(value, label, { min });
  if (!Number.isInteger(number) || number > max) throw invalid(`${label} deve ser inteiro até ${max}.`);
  return number;
}

function readRotation(value) {
  const rotation = readNumber(value, 'Rotação', { defaultValue: 0 });
  if (!ROTATIONS.includes(rotation)) throw invalid('Rotação deve ser 0, 90, 180 ou 270 graus.');
  return rotation;
}

// Posição no mapa precisa cair na grade de 0,5 m (seção 9.4).
export function isOnGrid(meters) {
  const steps = meters / GRID_STEP_M;
  return Math.abs(steps - Math.round(steps)) < GRID_TOLERANCE;
}

function readPosition(value, label) {
  const meters = readNumber(value, label, { defaultValue: 0 });
  if (!isOnGrid(meters)) throw geometryInvalid(`${label} precisa ser múltiplo de 0,5 m.`);
  return meters;
}

export function parseStreetInput(body) {
  return {
    zoneCode: readCode(body?.zoneCode, 'Zona'),
    streetCode: readCode(body?.streetCode, 'Rua'),
    posX: readPosition(body?.posX, 'Posição X'),
    posY: readPosition(body?.posY, 'Posição Y'),
    rotationDeg: readRotation(body?.rotationDeg),
  };
}

export function parseRackInput(body) {
  const rackType = body?.rackType ?? 'PRATELEIRA';
  if (!RACK_TYPES.includes(rackType)) throw invalid('Tipo de rack inválido.');

  const capacity = body?.capacityKgPos;
  return {
    zoneCode: readCode(body?.zoneCode, 'Zona'),
    streetCode: readCode(body?.streetCode, 'Rua'),
    rackCode: readCode(body?.rackCode, 'Rack'),
    rackType,
    levelsCount: readInteger(body?.levelsCount, 'Níveis', { min: 1, max: MAX_LEVELS }),
    positionsPerLevel: readInteger(body?.positionsPerLevel, 'Posições por nível', {
      min: 1, max: MAX_POSITIONS_PER_LEVEL,
    }),
    posX: readPosition(body?.posX, 'Posição X'),
    posY: readPosition(body?.posY, 'Posição Y'),
    rotationDeg: readRotation(body?.rotationDeg),
    widthM: readNumber(body?.widthM, 'Largura', { min: 0, exclusiveMin: true }),
    depthM: readNumber(body?.depthM, 'Profundidade', { min: 0, exclusiveMin: true }),
    heightM: readNumber(body?.heightM, 'Altura', { min: 0, exclusiveMin: true }),
    capacityKgPos: capacity === undefined || capacity === null
      ? null
      : readNumber(capacity, 'Capacidade por posição', { min: 0, exclusiveMin: true }),
  };
}

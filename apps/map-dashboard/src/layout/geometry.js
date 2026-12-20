// Geometria do layout no painel. Espelha as regras do banco (fn_rack_box e grade de 0,5 m).

export const GRID_STEP_M = 0.5;
export const ROTATIONS = [0, 90, 180, 270];

// Retângulo ocupado no mapa: [x1, y1, x2, y2]. Rotação de 90 ou 270 graus troca largura e profundidade.
export function rackBox({ posX, posY, widthM, depthM, rotationDeg }) {
  const quarterTurn = ((Math.round(rotationDeg) % 180) + 180) % 180;
  const swapped = quarterTurn === 90;
  const width = swapped ? depthM : widthM;
  const depth = swapped ? widthM : depthM;
  return [posX, posY, posX + width, posY + depth];
}

// Dois racks se sobrepõem se os retângulos se cruzam. Encostar não é sobreposição.
export function racksOverlap(a, b) {
  const [ax1, ay1, ax2, ay2] = rackBox(a);
  const [bx1, by1, bx2, by2] = rackBox(b);
  return bx1 < ax2 && ax1 < bx2 && by1 < ay2 && ay1 < by2;
}

export function isOnGrid(meters) {
  const steps = meters / GRID_STEP_M;
  return Math.abs(steps - Math.round(steps)) < 1e-9;
}

// Endereço de cada posição, no mesmo padrão do banco: RUA-RACK-Nxx-Pxx.
export function positionLabels({ streetCode, rackCode, levelsCount, positionsPerLevel }) {
  const labels = [];
  for (let level = 1; level <= levelsCount; level += 1) {
    const row = [];
    for (let position = 1; position <= positionsPerLevel; position += 1) {
      const nn = String(level).padStart(2, '0');
      const pp = String(position).padStart(2, '0');
      row.push(`${streetCode}-${rackCode}-N${nn}-P${pp}`);
    }
    labels.push(row);
  }
  return labels;
}

// Caixa que engloba todos os racks, com margem, para enquadrar o mapa.
export function layoutBounds(racks, marginM = 2) {
  if (racks.length === 0) {
    return { x: 0, y: 0, width: 20, height: 10 };
  }
  const boxes = racks.map(rackBox);
  const minX = Math.min(...boxes.map((b) => b[0])) - marginM;
  const minY = Math.min(...boxes.map((b) => b[1])) - marginM;
  const maxX = Math.max(...boxes.map((b) => b[2])) + marginM;
  const maxY = Math.max(...boxes.map((b) => b[3])) + marginM;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

// Lista de todos os racks das zonas, achatada, com a rua e a zona de cada um.
export function flattenRacks(zones) {
  return zones.flatMap((zone) =>
    zone.streets.flatMap((street) =>
      street.racks.map((rack) => ({
        ...rack,
        zoneCode: zone.zoneCode,
        streetCode: street.streetCode,
        isBonded: zone.isBonded,
      }))));
}

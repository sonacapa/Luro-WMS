// Mapa 2D do layout em SVG (spec, seção 9.2 e 9.4). Coordenadas em metros, eixo Y para baixo.
import { rackBox } from '../layout/geometry.js';

function RackShape({ rack }) {
  const [x1, y1, x2, y2] = rackBox(rack);
  const label = `${rack.zoneCode} · ${rack.streetCode} · ${rack.rackCode}`;
  return (
    <g>
      <title>{`${label}: ${rack.positionsTotal} posições, ${rack.levelsCount} níveis`}</title>
      <rect
        x={x1}
        y={y1}
        width={x2 - x1}
        height={y2 - y1}
        rx="0.1"
        className={rack.isBonded ? 'rack-map__rack rack-map__rack--bonded' : 'rack-map__rack'}
      />
      <text x={x1 + 0.2} y={y1 + 0.6} className="rack-map__label">{rack.rackCode}</text>
    </g>
  );
}

export function RackMap({ racks, bounds }) {
  if (racks.length === 0) {
    return <p className="layout-hint">Nenhum rack cadastrado ainda. Crie uma rua e um rack ao lado.</p>;
  }
  return (
    <svg
      className="rack-map"
      viewBox={`${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`}
      role="img"
      aria-label={`Mapa com ${racks.length} racks`}
    >
      {racks.map((rack) => <RackShape key={rack.rackId} rack={rack} />)}
    </svg>
  );
}

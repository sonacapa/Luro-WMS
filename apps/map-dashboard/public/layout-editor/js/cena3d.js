// cena3d.js: descrição 3D das prateleiras e ruas. Função pura: devolve caixas, sem three.js.
// Convenção: x = leste, z = norte (o mesmo y do plano 2D), y = altura. Metros e graus.
import { rotatePoint, shelfCenter, shelfLength, streetAxis } from './geo.js';

const VIGA_ESPESSURA = 0.08;
const MONTANTE_ESPESSURA = 0.08;

// Ponto do plano (lx, ly) em coordenadas locais da prateleira, convertido para o plano do mapa.
function pontoDaPrateleira(shelf, lx, ly) {
  const [dx, dy] = rotatePoint(lx, ly, shelf.rotacao);
  return [shelf.x + dx, shelf.y + dy];
}

// Estrutura de armazém (porta-pallet): montantes verticais nas divisas de posição, na frente e atrás,
// e vigas horizontais em cada nível, em cada posição, na frente e atrás. Sem painel de fundo.
export function cenaPrateleira(shelf) {
  const comprimento = shelfLength(shelf);
  const profundidade = shelf.profundidade;
  const altura = shelf.niveis * shelf.alturaNivel;
  const caixas = [];

  for (let k = 0; k <= shelf.posicoes; k += 1) {
    for (const ly of [0, profundidade]) {
      const [mx, mz] = pontoDaPrateleira(shelf, k * shelf.larguraPosicao, ly);
      // Sapata: base de cada montante, assentada no chão (y = 0).
      caixas.push({
        parte: 'sapata',
        x: mx, y: 0.05, z: mz,
        largura: 0.2, profundidade: 0.2, altura: 0.1,
        rotacao: shelf.rotacao,
      });
      caixas.push({
        parte: 'montante',
        x: mx, y: altura / 2, z: mz,
        largura: MONTANTE_ESPESSURA, profundidade: MONTANTE_ESPESSURA, altura,
        rotacao: shelf.rotacao,
      });
    }
  }

  for (let nivel = 1; nivel <= shelf.niveis; nivel += 1) {
    for (let posicao = 1; posicao <= shelf.posicoes; posicao += 1) {
      const lx = (posicao - 0.5) * shelf.larguraPosicao;
      for (const ly of [0, profundidade]) {
        const [vx, vz] = pontoDaPrateleira(shelf, lx, ly);
        caixas.push({
          parte: 'viga',
          x: vx, y: nivel * shelf.alturaNivel, z: vz,
          largura: shelf.larguraPosicao, profundidade: VIGA_ESPESSURA, altura: VIGA_ESPESSURA,
          rotacao: shelf.rotacao,
        });
      }
    }
  }

  return caixas;
}

// Piso de uma rua: retângulo com o comprimento do trecho e a largura da rua, centrado no meio do trecho.
export function cenaRua(rua) {
  const axis = streetAxis(rua);
  return {
    nome: rua.nome,
    x: (rua.x1 + rua.x2) / 2,
    z: (rua.y1 + rua.y2) / 2,
    comprimento: axis.len,
    largura: rua.largura,
    rotacao: (Math.atan2(axis.uy, axis.ux) * 180) / Math.PI,
  };
}

// Embalagem da carga numa posição. Devolve as peças que a compõem (caixa, palete, cilindro).
// Peça: { tipo: "caixa" | "cilindro", eixo: "y" | "x", x, y, z, largura, altura, profundidade, cor }.
// Em "cilindro", largura e profundidade são o diâmetro; altura é o comprimento (eixo y em pé, eixo x deitado).
export const EMBALAGENS = ["CAIXA_MADEIRA", "PALETE_MADEIRA", "BOBINA", "ROLO"];

export function cenaCarga(shelf, nivel, posicao, embalagem = "CAIXA_MADEIRA") {
  const lx = (posicao - 0.5) * shelf.larguraPosicao;
  const [x, z] = pontoDaPrateleira(shelf, lx, shelf.profundidade / 2);
  const base = (nivel - 1) * shelf.alturaNivel + VIGA_ESPESSURA;
  const L = shelf.larguraPosicao;
  const P = shelf.profundidade;
  const A = shelf.alturaNivel;
  const caixa = (largura, altura, profundidade, y0, cor) => ({
    tipo: "caixa", eixo: "y", x, y: y0 + altura / 2, z,
    largura, altura, profundidade, rotacao: shelf.rotacao, cor,
  });
  const cilindro = (eixo, diametro, comprimento, y0, cor) => ({
    tipo: "cilindro", eixo, x, y: y0 + (eixo === "y" ? comprimento / 2 : diametro / 2), z,
    largura: diametro, altura: comprimento, profundidade: diametro, rotacao: shelf.rotacao, cor,
  });

  switch (embalagem) {
    case "PALETE_MADEIRA":
      return [
        caixa(L * 0.9, 0.14, P * 0.8, base, "#d8b27a"),
        caixa(L * 0.8, A * 0.5, P * 0.7, base + 0.14, "#b98a52"),
      ];
    case "BOBINA":
      return [cilindro("x", Math.min(A * 0.62, L * 0.9), P * 0.8, base, "#8f9baa")];
    case "ROLO":
      return [cilindro("y", Math.min(L * 0.7, A * 0.7), A * 0.7, base, "#f2ead3")];
    default:
      return [caixa(L * 0.82, A * 0.62, P * 0.72, base, "#c08a4b")];
  }
}

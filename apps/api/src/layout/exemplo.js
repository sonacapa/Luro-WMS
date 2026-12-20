// Armazém de exemplo: 4 corredores, 8 prateleiras com nomes únicos A a H (duas por corredor),
// 6 níveis, 104 posições por nível = 4.992 posições. Corredores 1 e 2 alfandegados, 3 e 4 não alfandegados.
// Usa a mesma geometria de encaixe do editor (public/layout-editor/js/geo.js).
import { placeAlongStreet } from '../../../map-dashboard/public/layout-editor/js/geo.js';

export const CORREDORES = 4;
export const POSICOES_POR_NIVEL = 104;
export const NIVEIS = 6;
export const LARGURA_POSICAO_M = 2.7;
export const PROFUNDIDADE_M = 1.2;
export const ALTURA_NIVEL_M = 1.8;
export const LARGURA_CORREDOR_M = 3.6;
export const CORREDORES_ALFANDEGADOS = 2;
export const DESLOCAMENTO_X_M = 100; // longe do cenário de desenvolvimento, que fica perto da origem
const COMPRIMENTO_M = POSICOES_POR_NIVEL * LARGURA_POSICAO_M;
const PASSO_M = LARGURA_CORREDOR_M + 2 * PROFUNDIDADE_M;

const LETRAS = 'ABCDEFGH';
const pad2 = (n) => String(n).padStart(2, '0');
// Coordenadas em centímetros: evita erro de ponto flutuante em prateleiras encostadas.
const cm = (metros) => Math.round(metros * 100) / 100;

export function gerarArmazemExemplo() {
  const zonas = [
    { zoneCode: 'CORR_ALF', name: 'Corredores alfandegados', isBonded: true },
    { zoneCode: 'CORR_NAO', name: 'Corredores não alfandegados', isBonded: false },
  ];
  const ruas = [];
  const prateleiras = [];

  for (let i = 0; i < CORREDORES; i += 1) {
    const rua = {
      id: `R${i + 1}`,
      nome: `Corredor ${pad2(i + 1)}`,
      x1: DESLOCAMENTO_X_M,
      y1: i * PASSO_M,
      x2: DESLOCAMENTO_X_M + COMPRIMENTO_M,
      y2: i * PASSO_M,
      largura: LARGURA_CORREDOR_M,
      zona: i < CORREDORES_ALFANDEGADOS ? 'CORR_ALF' : 'CORR_NAO',
    };
    ruas.push(rua);

    // Nomes únicos: A a H, duas prateleiras por corredor (a direita e a esquerda da rua).
    for (const [nome, lado] of [[LETRAS[2 * i], 'direita'], [LETRAS[2 * i + 1], 'esquerda']]) {
      const base = {
        id: `P${prateleiras.length + 1}`,
        nome,
        x: 0, y: 0, rotacao: 0,
        posicoes: POSICOES_POR_NIVEL,
        niveis: NIVEIS,
        larguraPosicao: LARGURA_POSICAO_M,
        profundidade: PROFUNDIDADE_M,
        alturaNivel: ALTURA_NIVEL_M,
        ruaId: null, lado: null, deslocamento: null,
      };
      const colocada = placeAlongStreet(base, rua, lado, COMPRIMENTO_M / 2);
      prateleiras.push({ ...colocada, x: cm(colocada.x), y: cm(colocada.y), rotacao: cm(colocada.rotacao), deslocamento: cm(colocada.deslocamento) });
    }
  }

  return { versao: 1, zonas, ruas, prateleiras };
}

export function totalDePosicoes(layout) {
  return layout.prateleiras.reduce((soma, p) => soma + p.posicoes * p.niveis, 0);
}

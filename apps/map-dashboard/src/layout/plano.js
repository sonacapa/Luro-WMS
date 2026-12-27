// Montagem do layout por corredores: a pessoa diz corredor, lados, vãos e níveis; as medidas e o lugar no chão saem daqui. Funções puras.
// O formato é o que o banco guarda (versão 1): zonas, ruas e prateleiras, em metros.
import { POSICOES_POR_VAO, montarCorredores } from '../utils/mapa.js';
import { shelfCorners } from './geo.js';
import { codeFromName, emptyLayout } from './model.js';

export const LIMITES = { vaos: 60, niveis: 20, corredores: 20, letras: 24, letrasPrateleira: 10, posicoes: 10000 };
export const MEDIDAS = { larguraPosicao: 1.35, profundidade: 1.2, alturaNivel: 1.8, larguraCorredor: 3.6 };
const ZONAS = {
  true: { zoneCode: 'CORR_ALF', name: 'Corredores alfandegados', isBonded: true },
  false: { zoneCode: 'CORR_NAO', name: 'Corredores não alfandegados', isBonded: false },
};
const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const cm = (m) => Math.round(m * 100) / 100;
const abrir = (layout) => ({ ...emptyLayout(), zonas: [], ...layout });

export function corredoresDoLayout(layout) {
  const l = abrir(layout);
  return l.ruas.map((r) => {
    const prateleiras = l.prateleiras.filter((p) => p.ruaId === r.id);
    const posicoes = Math.max(0, ...prateleiras.map((p) => p.posicoes));
    return {
      id: r.id, nome: r.nome, codigo: codeFromName(r.nome), alfandegado: l.zonas.find((z) => z.zoneCode === r.zona)?.isBonded ?? null,
      prateleiras, nomes: prateleiras.map((p) => p.nome), posicoes, vaos: Math.ceil(posicoes / POSICOES_POR_VAO),
      niveis: Math.max(0, ...prateleiras.map((p) => p.niveis)), total: prateleiras.reduce((s, p) => s + p.posicoes * p.niveis, 0),
    };
  });
}

// "Corredor 04" existe: o próximo é "Corredor 05". Continua a palavra e a quantidade de dígitos do último.
export function proximoNome(layout) {
  const partes = abrir(layout).ruas.map((r) => /^(.*?)([0-9]{1,6})$/.exec(r.nome.trim())).filter(Boolean);
  if (partes.length === 0) return 'Corredor 01';
  const [, palavra, digitos] = partes.reduce((a, b) => (Number(b[2]) >= Number(a[2]) ? b : a));
  return `${palavra}${String(Number(digitos) + 1).padStart(digitos.length, '0')}`;
}

// Nomes que seguem o que a pessoa escreveu: "Câmara 1", "Câmara 2"… Sem número no fim, começa a contar do 2.
export function nomesEmSequencia(layout, primeiro, quantos) {
  const usados = new Set(abrir(layout).ruas.map((r) => codeFromName(r.nome)));
  const [, palavra, digitos] = /^(.*?)([0-9]{0,6})$/.exec(primeiro.trim());
  const nomes = [primeiro];
  usados.add(codeFromName(primeiro));
  for (let n = (Number(digitos) || 1) + 1; nomes.length < quantos; n += 1) {
    const nome = digitos ? `${palavra}${String(n).padStart(digitos.length, '0')}` : `${palavra} ${n}`;
    if (!usados.has(codeFromName(nome))) nomes.push(nome);
  }
  return nomes;
}

// Próximos nomes de prateleira livres: A a Z, depois AA, AB… O nome não se repete no armazém: ele faz parte do código curto da posição.
export function proximasPrateleiras(layout, quantas, outros = []) {
  const usados = new Set([...abrir(layout).prateleiras.map((p) => codeFromName(p.nome)), ...outros]);
  const nomes = [];
  for (let i = 0; nomes.length < quantas; i += 1) {
    const nome = i < LETRAS.length ? LETRAS[i] : `${LETRAS[Math.floor(i / LETRAS.length) - 1]}${LETRAS[i % LETRAS.length]}`;
    if (!usados.has(nome)) nomes.push(nome);
  }
  return nomes;
}

const idNovo = (prefixo, itens) => `${prefixo}${Math.max(0, ...itens.map((i) => Number(String(i.id).slice(prefixo.length)) || 0)) + 1}`;

function comZona(layout, alfandegado) {
  const zona = layout.zonas.find((z) => z.isBonded === alfandegado) ?? ZONAS[alfandegado];
  return { codigo: zona.zoneCode, zonas: layout.zonas.includes(zona) ? layout.zonas : [...layout.zonas, zona] };
}

// Lugar no chão: ao lado do último corredor. As duas prateleiras começam na mesma ponta, então P01 fica na entrada dos dois lados.
function prateleirasDoCorredor(rua, nomes, { posicoes, niveis, medidas }) {
  const meia = rua.largura / 2;
  return nomes.map((nome, i) => ({
    nome, x: rua.x1, y: cm(i === 0 && nomes.length > 1 ? rua.y1 - meia - medidas.profundidade : rua.y1 + meia), rotacao: 0,
    posicoes, niveis, larguraPosicao: medidas.larguraPosicao, profundidade: medidas.profundidade, alturaNivel: medidas.alturaNivel,
    ruaId: rua.id, lado: i === 0 && nomes.length > 1 ? 'direita' : 'esquerda', deslocamento: cm((posicoes * medidas.larguraPosicao) / 2),
  }));
}

export function adicionarCorredor(original, { nome, alfandegado, lados, vaos, niveis, medidas = MEDIDAS, nomes, outros }) {
  const layout = abrir(original);
  const posicoes = vaos * POSICOES_POR_VAO;
  const cantos = [...layout.prateleiras.flatMap(shelfCorners), ...layout.ruas.flatMap((r) => [[r.x1, r.y1 + r.largura / 2], [r.x2, r.y2 + r.largura / 2]])];
  const topo = cantos.length ? Math.max(...cantos.map(([, y]) => y)) : 0;
  const x1 = cantos.length ? cm(Math.min(...cantos.map(([x]) => x))) : 0;
  const y = cm(topo + (lados === 2 ? medidas.profundidade : 0) + medidas.larguraCorredor / 2);
  const { codigo, zonas } = comZona(layout, alfandegado);
  const rua = { id: idNovo('R', layout.ruas), nome: nome ?? proximoNome(layout), x1, y1: y, x2: cm(x1 + posicoes * medidas.larguraPosicao), y2: y, largura: medidas.larguraCorredor, zona: codigo };
  const prateleiras = [...layout.prateleiras];
  for (const p of prateleirasDoCorredor(rua, nomes ?? proximasPrateleiras(layout, lados, outros), { posicoes, niveis, medidas })) prateleiras.push({ id: idNovo('P', prateleiras), ...p });
  return { ...layout, zonas, ruas: [...layout.ruas, rua], prateleiras };
}

export function adicionarVarios(layout, { quantos, nome, ...dados }) {
  let atual = layout;
  for (const cada of nomesEmSequencia(layout, nome ?? proximoNome(layout), quantos)) atual = adicionarCorredor(atual, { ...dados, nome: cada });
  return atual;
}

// Medidas de um corredor que já existe, para repetir igual.
export function medidasDe(layout, id) {
  const rua = layout.ruas.find((r) => r.id === id);
  const p = layout.prateleiras.find((x) => x.ruaId === id);
  return p ? { larguraPosicao: p.larguraPosicao, profundidade: p.profundidade, alturaNivel: p.alturaNivel, larguraCorredor: rua.largura } : MEDIDAS;
}

export function repetirCorredor(layout, id, outros) {
  const c = corredoresDoLayout(layout).find((x) => x.id === id);
  return adicionarCorredor(layout, { nome: nomesEmSequencia(layout, c.nome, 2)[1], alfandegado: c.alfandegado ?? false, lados: Math.max(1, c.prateleiras.length), vaos: c.vaos || 1, niveis: c.niveis || 1, medidas: medidasDe(layout, id), outros });
}

export function removerCorredor(layout, id) {
  return { ...layout, ruas: layout.ruas.filter((r) => r.id !== id), prateleiras: layout.prateleiras.filter((p) => p.ruaId !== id) };
}

// Muda nome, alfandegado, vãos ou níveis. Mudar vãos ou níveis vale para os dois lados.
export function mudarCorredor(original, id, { nome, alfandegado, vaos, niveis }) {
  const layout = abrir(original);
  const zona = alfandegado === undefined ? null : comZona(layout, alfandegado);
  const posicoes = vaos === undefined ? null : vaos * POSICOES_POR_VAO;
  const rua = layout.ruas.find((r) => r.id === id);
  const reto = rua.y1 === rua.y2;
  return {
    ...layout,
    zonas: zona?.zonas ?? layout.zonas,
    ruas: layout.ruas.map((r) => {
      if (r.id !== id) return r;
      const largura = layout.prateleiras.find((p) => p.ruaId === id)?.larguraPosicao ?? MEDIDAS.larguraPosicao;
      return { ...r, ...(nome === undefined ? {} : { nome }), ...(zona ? { zona: zona.codigo } : {}), ...(posicoes && reto ? { x2: cm(Math.min(r.x1, r.x2) + posicoes * largura), x1: Math.min(r.x1, r.x2) } : {}) };
    }),
    prateleiras: layout.prateleiras.map((p) => {
      if (p.ruaId !== id) return p;
      const nova = { ...p, ...(niveis === undefined ? {} : { niveis }), ...(posicoes ? { posicoes } : {}) };
      if (!posicoes || !reto) return nova;
      // Prateleira virada (180°) guarda o canto oposto: passa a começar na entrada, como a do outro lado.
      return { ...nova, x: Math.min(rua.x1, rua.x2), y: p.rotacao === 180 ? cm(p.y - p.profundidade) : p.y, rotacao: 0, deslocamento: cm((posicoes * p.larguraPosicao) / 2) };
    }),
  };
}

// Muda o nome de uma prateleira.
export const mudarPrateleira = (layout, id, nome) => ({ ...layout, prateleiras: layout.prateleiras.map((p) => (p.id === id ? { ...p, nome } : p)) });

// O que impede de salvar, em palavras. Lista vazia: pode salvar.
export function problemas(layout) {
  const lista = [];
  const repetidos = (itens, oque) => {
    const vistos = new Set();
    for (const { nome } of itens) {
      const codigo = codeFromName(nome);
      if (!codigo) lista.push(`Há ${oque} sem nome.`);
      else if (vistos.has(codigo)) lista.push(`O nome ${nome} está repetido em ${oque}.`);
      if (codigo.length > LIMITES.letras) lista.push(`O nome ${nome} é comprido demais. Use até ${LIMITES.letras} letras e números.`);
      vistos.add(codigo);
    }
  };
  repetidos(layout.ruas, 'corredor');
  repetidos(layout.prateleiras, 'prateleira');
  for (const c of corredoresDoLayout(layout)) if (c.alfandegado === null) lista.push(`Diga se o ${c.nome} é alfandegado.`);
  const total = layout.prateleiras.reduce((s, p) => s + p.posicoes * p.niveis, 0);
  if (total > LIMITES.posicoes) lista.push(`O armazém teria ${total.toLocaleString('pt-BR')} posições. O limite é ${LIMITES.posicoes.toLocaleString('pt-BR')}.`);
  return [...new Set(lista)];
}

// Corredores que diferem do que está salvo.
export function contarMudancas(salvo, atual) {
  const texto = (l) => new Map(corredoresDoLayout(l).map((c) => [c.id, JSON.stringify([c.nome, c.alfandegado, c.prateleiras])]));
  const [a, b] = [texto(salvo), texto(atual)];
  return [...new Set([...a.keys(), ...b.keys()])].filter((id) => a.get(id) !== b.get(id)).length;
}

// Posições do layout no formato do mapa, com a carga que já está em cada uma. Corredor fora do layout salvo não entra.
export function corredoresParaOMapa(layout, slots) {
  const carga = new Map(slots.map((s) => [`${s.rua}|${s.rack}|${s.nivel}|${s.posicao}`, s]));
  const nomes = new Map(corredoresDoLayout(layout).map((c) => [c.codigo, c.nome]));
  return montarCorredores(corredoresDoLayout(layout).flatMap((c) => c.prateleiras.flatMap((p) => {
    const rack = codeFromName(p.nome);
    return Array.from({ length: p.niveis * p.posicoes }, (_, i) => {
      const [nivel, posicao] = [Math.floor(i / p.posicoes) + 1, (i % p.posicoes) + 1];
      return carga.get(`${c.codigo}|${rack}|${nivel}|${posicao}`) ?? { rua: c.codigo, rack, nivel, posicao, lpn: null, endereco: `${c.codigo}-${rack}-N${String(nivel).padStart(2, '0')}-P${String(posicao).padStart(2, '0')}` };
    });
  }))).map((c) => ({ ...c, nome: nomes.get(c.codigo) ?? c.nome }));
}

// Até onde o corredor com carga pode diminuir: a última posição e o último nível ocupados.
export function minimoDoCorredor(codigo, slots) {
  const comCarga = slots.filter((s) => s.rua === codigo && s.lpn !== null);
  return { vaos: Math.max(1, ...comCarga.map((s) => Math.ceil(s.posicao / POSICOES_POR_VAO))), niveis: Math.max(1, ...comCarga.map((s) => s.nivel)) };
}

export const cargasDoCorredor = (codigo, slots) => slots.filter((s) => s.rua === codigo && s.lpn !== null).length;

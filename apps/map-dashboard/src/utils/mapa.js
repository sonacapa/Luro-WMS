// Mapa do armazém em corredores: transforma as posições do banco no desenho em 2D e 3D. Funções puras.

// Situação que a cor mostra. A ordem é a de importância: retida impede a saída, agendada já tem veículo.
export const SITUACOES = {
  retida: { nome: 'Retida', plural: 'Retidas', cor: '#c4685c', topo: '#dd968d', lado: '#a34d42', tom: 'erro' },
  agendada: { nome: 'Agendada', plural: 'Agendadas', cor: '#8fb1dd', topo: '#bcd2ee', lado: '#7194c4', tom: 'andamento' },
  dta: { nome: 'DTA', plural: 'DTA', cor: '#e6bd62', topo: '#f3d899', lado: '#c79c40', tom: 'aviso' },
  ocupada: { nome: 'Ocupada', plural: 'Ocupadas', cor: '#c9c2df', topo: '#e0dbef', lado: '#aca3c9', tom: 'neutro' },
  livre: { nome: 'Livre', plural: 'Livres', cor: '#ffffff', tom: 'neutro' },
};
const ORDEM = Object.keys(SITUACOES);
export const NOME_REGIME = { DTA: 'DTA', IMPORTACAO: 'Importação', NACIONAL: 'Nacional', ENTREPOSTO: 'Entreposto', TRANSBORDO: 'Transbordo' };
export const FILTROS = ['agendada', 'dta', 'retida'];

export function situacaoDe(slot) {
  if (!slot || slot.lpn === null) return 'livre';
  if (slot.bloqueada || slot.statusAgendamento === 'RETIDO_BLOQUEIO') return 'retida';
  if (slot.agendamento) return 'agendada';
  return slot.regime === 'DTA' ? 'dta' : 'ocupada';
}

export const maisImportante = (situacoes) => ORDEM.find((s) => situacoes.includes(s)) ?? 'livre';

// CORREDOR01 vira "Corredor 01"; RUA2 vira "Rua 2".
export function nomeDaRua(codigo) {
  const [, palavra, numero] = /^([A-ZÀ-Ú_ -]+?)[_ -]*([0-9]*)$/i.exec(codigo ?? '') ?? [null, codigo ?? 'Sem rua', ''];
  const nome = palavra.charAt(0).toUpperCase() + palavra.slice(1).toLowerCase().replaceAll('_', ' ');
  return numero ? `${nome} ${numero}` : nome;
}

// Endereço completo do banco (CORREDOR01-B-N04-P87) em palavras: rua numa linha, lado, nível e posição na outra.
export function lugarEmPalavras(endereco) {
  const partes = /^(.+)-([^-]+)-N0*([0-9]+)-P0*([0-9]+)$/.exec(endereco ?? '');
  if (!partes) return endereco ? [endereco, ''] : ['Sem posição', ''];
  const [, rua, lado, nivel, posicao] = partes;
  return [nomeDaRua(rua), `${lado}, nível ${nivel}, P${posicao.padStart(2, '0')}`];
}
export const lugarEmLinha = (endereco) => lugarEmPalavras(endereco).filter(Boolean).join(', ');

// Corredores, com os lados e, em cada lado, as posições em [nível][posição]. Índices começam em 1.
export function montarCorredores(slots) {
  const ruas = new Map();
  for (const s of slots) {
    const chave = s.rua ?? s.zona;
    if (!ruas.has(chave)) ruas.set(chave, new Map());
    const lados = ruas.get(chave);
    if (!lados.has(s.rack)) lados.set(s.rack, { codigo: s.rack, posicoes: 0, niveis: 0, celulas: new Map() });
    const lado = lados.get(s.rack);
    lado.posicoes = Math.max(lado.posicoes, s.posicao);
    lado.niveis = Math.max(lado.niveis, s.nivel);
    lado.celulas.set(`${s.nivel}|${s.posicao}`, s);
  }
  return [...ruas].map(([codigo, lados]) => ({ codigo, nome: nomeDaRua(codigo), lados: [...lados.values()].sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true })) }))
    .sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true }));
}

export const celula = (lado, nivel, posicao) => lado.celulas.get(`${nivel}|${posicao}`) ?? null;

// Situação de uma coluna no mapa de cima: a do nível escolhido ou a mais importante entre todos.
export function situacaoDaColuna(lado, posicao, nivel) {
  if (nivel) return situacaoDe(celula(lado, nivel, posicao));
  return maisImportante(Array.from({ length: lado.niveis }, (_, i) => situacaoDe(celula(lado, i + 1, posicao))));
}

// Ao tocar numa coluna, abre o nível que explica a cor dela.
export function slotDaColuna(lado, posicao, nivel) {
  if (nivel) return celula(lado, nivel, posicao);
  const alvo = situacaoDaColuna(lado, posicao);
  for (let n = 1; n <= lado.niveis; n += 1) {
    const s = celula(lado, n, posicao);
    if (s && situacaoDe(s) === alvo) return s;
  }
  return null;
}

// Vizinhas no mesmo vão da prateleira e com a mesma situação viram um bloco só no 3D: mesmo dado, desenho mais limpo.
export function blocosDoLado(lado, porVao) {
  const blocos = [];
  for (let nivel = 1; nivel <= lado.niveis; nivel += 1) {
    let atual = null;
    for (let p = 1; p <= lado.posicoes; p += 1) {
      const situacao = situacaoDe(celula(lado, nivel, p));
      const vao = Math.floor((p - 1) / porVao);
      if (atual && atual.situacao === situacao && atual.vao === vao) atual.ate = p;
      else { atual = { nivel, de: p, ate: p, vao, situacao }; if (situacao !== 'livre') blocos.push(atual); else atual = { ...atual }; }
    }
  }
  return blocos;
}

const limpar = (t) => (t ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// Lote, etiqueta, placa ou endereço. O código exato vem antes de quem só começa igual.
export function procurar(slots, termo) {
  const t = limpar(termo);
  if (t.length < 2) return [];
  const campos = (s) => [s.lpn, s.lote, s.placa, s.endereco, s.codigoCurto].map(limpar);
  const exatos = slots.filter((s) => campos(s).includes(t));
  return exatos.length > 0 ? exatos : slots.filter((s) => campos(s).some((c) => c.startsWith(t)));
}

export function resumoDoMapa(slots) {
  const ocupadas = slots.filter((s) => s.lpn !== null).length;
  return { total: slots.length, ocupadas, porcento: slots.length ? Math.round((ocupadas / slots.length) * 100) : 0 };
}

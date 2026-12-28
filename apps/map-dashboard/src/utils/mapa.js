// Mapa do armazém em corredores: transforma as posições do banco no desenho em 2D e 3D. Funções puras.

// Situação que a cor mostra. A ordem é a de importância: avariada também está travada, retida impede a saída, agendada já tem veículo.
export const SITUACOES = {
  avariada: { nome: 'Avariada', plural: 'Avariadas', cor: '#5c5870', texto: '#ffffff', topo: '#8a869c', lado: '#454156', tom: 'erro' },
  retida: { nome: 'Retida', plural: 'Retidas', cor: '#c4685c', topo: '#dd968d', lado: '#a34d42', tom: 'erro' },
  agendada: { nome: 'Agendada', plural: 'Agendadas', cor: '#8fb1dd', topo: '#bcd2ee', lado: '#7194c4', tom: 'andamento' },
  dta: { nome: 'DTA', plural: 'DTA', cor: '#e6bd62', topo: '#f3d899', lado: '#c79c40', tom: 'aviso' },
  ocupada: { nome: 'Ocupada', plural: 'Ocupadas', cor: '#c9c2df', topo: '#e0dbef', lado: '#aca3c9', tom: 'neutro' },
  livre: { nome: 'Livre', plural: 'Livres', cor: '#ffffff', tom: 'neutro' },
};
const ORDEM = Object.keys(SITUACOES);
export const NOME_REGIME = { DTA: 'DTA', IMPORTACAO: 'Importação', NACIONAL: 'Nacional', ENTREPOSTO: 'Entreposto', TRANSBORDO: 'Transbordo' };
export const FILTROS = ['agendada', 'dta', 'retida', 'avariada'];

export function situacaoDe(slot) {
  if (!slot || slot.lpn === null) return 'livre';
  if (slot.avariada) return 'avariada';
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

// Onde começar o desenho da prateleira para caberem as posições reservadas ao lado desta, na mesma quadra.
export function inicioDoGrupo(lugar, reservadas, largura = 4) {
  const partes = (l) => /^(.+)-N[0-9]+-P0*([0-9]+)$/.exec(l ?? '');
  const aqui = partes(lugar);
  if (!aqui) return null;
  const p = Number(aqui[2]);
  const perto = reservadas.map(partes).filter((m) => m && m[1] === aqui[1]).map((m) => Number(m[2])).filter((n) => Math.abs(n - p) < largura);
  return perto.length > 0 ? Math.min(p, ...perto) : null;
}

// Um grupo de posições em poucas palavras: "Corredor 02, D, P59 a P62, níveis 1 a 3". Uma frase por quadra. `total`: quantas eram esperadas.
export function resumoDoPlano(lugares, total = lugares.length) {
  const quadras = new Map();
  for (const l of lugares) {
    const m = /^(.+)-([^-]+)-N0*([0-9]+)-P0*([0-9]+)$/.exec(l);
    if (!m) continue;
    const nome = `${nomeDaRua(m[1])}, ${m[2]}`;
    if (!quadras.has(nome)) quadras.set(nome, { niveis: [], posicoes: [] });
    quadras.get(nome).niveis.push(Number(m[3])); quadras.get(nome).posicoes.push(Number(m[4]));
  }
  const faixa = (n, um, varios, f = String) => { const [a, b] = [Math.min(...n), Math.max(...n)]; return a === b ? `${um}${f(a)}` : `${varios}${f(a)} a ${f(b)}`; };
  const p2 = (n) => `P${String(n).padStart(2, '0')}`;
  return { quadras: [...quadras].map(([nome, q]) => `${nome}, ${faixa(q.posicoes, '', '', p2)}, ${faixa(q.niveis, 'nível ', 'níveis ')}`), semLugar: Math.max(0, total - lugares.length) };
}

// Corredores, com os lados e, em cada lado, as posições em [nível][posição]. Índices começam em 1.
// `nomes`: como cada corredor foi escrito no layout, porque o código não tem espaço nem acento.
export function montarCorredores(slots, nomes = {}) {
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
  return [...ruas].map(([codigo, lados]) => ({ codigo, nome: nomes[codigo] ?? nomeDaRua(codigo), lados: [...lados.values()].sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true })) }))
    .sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true }));
}

// Cada vão da prateleira (entre dois montantes) recebe no máximo duas posições.
export const POSICOES_POR_VAO = 2;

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

const limpar = (t) => (t ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// Lote, etiqueta, placa ou endereço. O código exato vem antes de quem só começa igual.
export function procurar(slots, termo) {
  const t = limpar(termo);
  if (t.length < 2) return [];
  const campos = (s) => [s.lpn, s.lote, s.placa, s.endereco, s.codigoCurto, ...(s.cargas ?? []).flatMap((c) => [c.lpn, c.lote])].map(limpar);
  const exatos = slots.filter((s) => campos(s).includes(t));
  return exatos.length > 0 ? exatos : slots.filter((s) => campos(s).some((c) => c.startsWith(t)));
}

// Outras posições do mapa com carga dos mesmos lotes da posição escolhida.
export function mesmoLote(slots, slot) {
  const lotesDe = (s) => (s.cargas ?? [s]).map((c) => c.lote).filter(Boolean);
  const lotes = new Set(slot ? lotesDe(slot) : []);
  return lotes.size === 0 ? [] : slots.filter((s) => s.endereco !== slot.endereco && s.lpn !== null && lotesDe(s).some((l) => lotes.has(l)));
}

// Os mesmos corredores só com as cargas de `slots`: as outras posições ficam vazias no desenho.
export function soEstas(corredores, slots) {
  const ficam = new Set(slots.map((s) => s.endereco));
  const vazia = (s) => ({ endereco: s.endereco, rua: s.rua, zona: s.zona, rack: s.rack, nivel: s.nivel, posicao: s.posicao, lpn: null, foraDoLote: true, temCarga: s.lpn !== null });
  return corredores.map((c) => ({ ...c, lados: c.lados.map((l) => ({ ...l, celulas: new Map([...l.celulas].map(([k, s]) => [k, ficam.has(s.endereco) ? s : vazia(s)])) })) }));
}

export function resumoDoMapa(slots) {
  const ocupadas = slots.filter((s) => s.lpn !== null).length;
  return { total: slots.length, ocupadas, porcento: slots.length ? Math.round((ocupadas / slots.length) * 100) : 0 };
}

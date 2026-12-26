// app.js: editor de layout do LuRo WMS. Desenho no canvas, ferramentas, painel de propriedades e persistência.
// Base: warehouse_layout_editor (MIT). Ver NOTICE.md. A geometria está em geo.js e o modelo em model.js.
import {
  attachShelf, distanceToStreet, normalizeAngle, pointInShelf, realignShelf,
  shelfCenter, shelfCorners, shelfLength, snap, rotatePoint, streetAxis,
} from './geo.js';
import {
  codeFromName, emptyLayout, exportLayout, nextId, parseLayout, shelfPositions,
} from './model.js';
import { criarVista3D } from './vista3d.js';
import { gerarCsv } from './relatorio.js';
import {
  agruparLotes, buscarCargas, casaFiltro, cargaDaPosicao, corDaSituacao, corDoFiltro, rotuloPosicao,
  indexarOcupacao, resumoOcupacaoCompleto,
} from './estoque.js';

const STORAGE_KEY = 'luro.layout.v1';
// Mesmo limite do servidor (2 MB), para recusar o arquivo antes de ler.
const TAMANHO_MAXIMO_IMPORTACAO = 2 * 1024 * 1024;
const HISTORY_LIMIT = 50;
const ZOOM_MIN = 0.5; // permite ver o armazém inteiro (10 mil posições)
const ZOOM_MAX = 200;
const STREET_HIT_PAD_M = 0.3;
const SAVE_DELAY_MS = 300;
const COR_PRATELEIRA = '#a49bc6';
const TOOL_KEYS = { v: 'selecionar', u: 'rua', p: 'prateleira' };

const $ = (id) => document.getElementById(id);
const canvas = $('mapa');
const ctx = canvas.getContext('2d');

const estado = {
  indiceEstoque: null, // Map rua|rack|nível|posição -> carga, vindo do banco
  estoquePorEndereco: null, // Map endereço -> carga
  resumoEstoque: null,
  tokenPainel: null,
  modo: '2d', // '2d' ou '3d'
  vista: null, // vista 3D, criada na primeira vez
  layout: emptyLayout(),
  selecao: null, // { tipo: 'rua' | 'prateleira', id }
  ferramenta: 'selecionar',
  desenhando: false, // modo de criação; fora dele o layout é só de leitura
  filtro: 'todas', // categoria pintada no mapa
  papel: null, // papel do usuário logado (só ADMIN edita)
  destaque: new Set(), // endereços achados na busca, destacados no mapa
  camera: { cx: 0, cy: 0, zoom: 40 },
  passo: 0.5,
  historico: [],
  operacao: null, // arrasto, pan ou desenho de rua
  cursor: null, // { x, y } em metros
  hover: null, // alvo sob o ponteiro: { tipo: 'celula', shelf, p } ou { tipo: 'rua', rua }
  espacoPressionado: false,
  desenhoAgendado: false,
  salvoTimer: null,
};

// ---------- utilidades ----------
function esc(texto) {
  return String(texto ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function ruaPorId(id) {
  return estado.layout.ruas.find((r) => r.id === id) ?? null;
}

function prateleiraPorId(id) {
  return estado.layout.prateleiras.find((p) => p.id === id) ?? null;
}

function objetoSelecionado() {
  if (!estado.selecao) return null;
  return estado.selecao.tipo === 'rua'
    ? ruaPorId(estado.selecao.id)
    : prateleiraPorId(estado.selecao.id);
}

function letraLivre() {
  const usados = new Set(estado.layout.prateleiras.map((p) => p.nome));
  for (let i = 0; i < 26; i += 1) {
    const letra = String.fromCharCode(65 + i);
    if (!usados.has(letra)) return letra;
  }
  return `P${estado.layout.prateleiras.length + 1}`;
}

function numero(valor) {
  const n = Number(String(valor).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

// ---------- persistência e histórico ----------
function avisar(texto, erro = false) {
  const el = $('salvo');
  el.textContent = texto;
  el.classList.toggle('status--erro', erro);
}

function salvarAgora() {
  try {
    localStorage.setItem(STORAGE_KEY, exportLayout(estado.layout));
    avisar(`Salvo às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`);
  } catch {
    avisar('Não foi possível salvar no navegador. Exporte o JSON.', true);
  }
}

function salvar() {
  clearTimeout(estado.salvoTimer);
  estado.salvoTimer = setTimeout(salvarAgora, SAVE_DELAY_MS);
}

// Guarda o estado anterior para o Ctrl+Z.
function registrarHistorico(snapshot) {
  estado.historico.push(snapshot ?? JSON.stringify(estado.layout));
  if (estado.historico.length > HISTORY_LIMIT) estado.historico.shift();
}

function aplicar(layout, { gravar = true } = {}) {
  estado.layout = layout;
  if (estado.selecao && estado.selecao.tipo !== 'carga' && !objetoSelecionado()) estado.selecao = null;
  if (gravar) salvar();
  atualizarTudo();
}

function desfazer() {
  const anterior = estado.historico.pop();
  if (!anterior) {
    avisar('Nada para desfazer.');
    return;
  }
  aplicar(JSON.parse(anterior));
}

// ---------- câmera e coordenadas ----------
function tamanhoCanvas() {
  return { largura: canvas.clientWidth, altura: canvas.clientHeight };
}

function paraTela(x, y) {
  const { largura, altura } = tamanhoCanvas();
  const { cx, cy, zoom } = estado.camera;
  return [(x - cx) * zoom + largura / 2, altura / 2 - (y - cy) * zoom];
}

function paraMundo(px, py) {
  const { largura, altura } = tamanhoCanvas();
  const { cx, cy, zoom } = estado.camera;
  return [(px - largura / 2) / zoom + cx, (altura / 2 - py) / zoom + cy];
}

function posicaoNoCanvas(evento) {
  const rect = canvas.getBoundingClientRect();
  return [evento.clientX - rect.left, evento.clientY - rect.top];
}

function ajustarCanvas() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(canvas.clientWidth * dpr);
  canvas.height = Math.round(canvas.clientHeight * dpr);
  agendarDesenho();
}

// ---------- desenho ----------
function agendarDesenho() {
  if (estado.desenhoAgendado) return;
  estado.desenhoAgendado = true;
  requestAnimationFrame(() => {
    estado.desenhoAgendado = false;
    desenhar();
  });
}

function desenharGrade() {
  const { largura, altura } = tamanhoCanvas();
  const passoMetros = estado.camera.zoom >= 40 ? 1 : 10;
  const [x0] = paraMundo(0, 0);
  const [x1] = paraMundo(largura, 0);
  const [, y0] = paraMundo(0, altura);
  const [, y1] = paraMundo(0, 0);
  for (let x = Math.floor(x0 / passoMetros) * passoMetros; x <= x1; x += passoMetros) {
    const [tx] = paraTela(x, 0);
    ctx.strokeStyle = x % 10 === 0 ? '#e2e8f0' : '#f1f5f9';
    ctx.beginPath();
    ctx.moveTo(tx, 0);
    ctx.lineTo(tx, altura);
    ctx.stroke();
  }
  for (let y = Math.floor(y0 / passoMetros) * passoMetros; y <= y1; y += passoMetros) {
    const [, ty] = paraTela(0, y);
    ctx.strokeStyle = y % 10 === 0 ? '#e2e8f0' : '#f1f5f9';
    ctx.beginPath();
    ctx.moveTo(0, ty);
    ctx.lineTo(largura, ty);
    ctx.stroke();
  }
  const [ox, oy] = paraTela(0, 0);
  ctx.strokeStyle = '#94a3b8';
  ctx.beginPath();
  ctx.moveTo(ox, 0);
  ctx.lineTo(ox, altura);
  ctx.moveTo(0, oy);
  ctx.lineTo(largura, oy);
  ctx.stroke();
  ctx.fillStyle = '#64748b';
  ctx.font = '11px sans-serif';
  ctx.fillText('0,0', ox + 4, oy - 4);
}

function desenharRua(rua) {
  const selecionada = estado.selecao?.tipo === 'rua' && estado.selecao.id === rua.id;
  const [ax, ay] = paraTela(rua.x1, rua.y1);
  const [bx, by] = paraTela(rua.x2, rua.y2);
  const larguraPx = rua.largura * estado.camera.zoom;

  ctx.save();
  ctx.lineCap = 'butt';
  if (selecionada) {
    ctx.strokeStyle = '#d9a53c';
    ctx.lineWidth = larguraPx + 4;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }
  ctx.strokeStyle = '#ebe9f2';
  ctx.lineWidth = larguraPx;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();

  ctx.setLineDash([10, 8]);
  ctx.strokeStyle = '#6b7280';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();
  ctx.setLineDash([]);

  const angulo = Math.atan2(by - ay, bx - ax);
  const giro = Math.abs(angulo) > Math.PI / 2 ? angulo + Math.PI : angulo;
  ctx.translate((ax + bx) / 2, (ay + by) / 2);
  ctx.rotate(giro);
  // Nome no meio da faixa da rua, com fundo para ficar legível sobre o tracejado.
  ctx.font = '600 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const largura = ctx.measureText(rua.nome).width + 12;
  if (larguraPx >= 14) {
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillRect(-largura / 2, -10, largura, 20);
    ctx.fillStyle = '#26233f';
    ctx.fillText(rua.nome, 0, 0);
  }
  ctx.restore();
}

// Cor de uma coluna de posições conforme o filtro. Com "todas", a cor é a da situação.
function corDaCelula(cargas) {
  if (estado.filtro === 'todas') {
    // Uma célula junta todos os níveis: aparece o que mais importa (retida, agendada, DTA e, por último, só ocupada).
    const ocupadas = cargas.filter((c) => c !== null);
    const carga = ['retida', 'agendada', 'dta'].map((f) => ocupadas.find((c) => casaFiltro(c, f))).find(Boolean) ?? ocupadas[0];
    return carga ? corDaSituacao(carga) : null;
  }
  if (estado.filtro === 'livre') return cargas.every((c) => c === null) ? corDoFiltro('livre') : null;
  return cargas.some((c) => casaFiltro(c, estado.filtro)) ? corDoFiltro(estado.filtro) : null;
}

// Cada coluna de posições vira uma célula colorida conforme a carga e o filtro.
// A busca destaca com contorno, mesmo quando o filtro esconde a célula.
// Cantos da posição p (1-based) na tela, já girados conforme a prateleira.
function cantosDaCelula(shelf, p) {
  const x0 = (p - 1) * shelf.larguraPosicao;
  return [[x0, 0], [x0 + shelf.larguraPosicao, 0], [x0 + shelf.larguraPosicao, shelf.profundidade], [x0, shelf.profundidade]]
    .map(([lx, ly]) => { const [dx, dy] = rotatePoint(lx, ly, shelf.rotacao); return paraTela(shelf.x + dx, shelf.y + dy); });
}

// Posição (prateleira e coluna) sob o ponto do plano, se houver uma prateleira ali.
function celulaEm(x, y) {
  const alvo = estado.layout.prateleiras.find((p) => pointInShelf(x, y, p));
  if (!alvo) return null;
  const lx = (x - alvo.x) * Math.cos(-alvo.rotacao * Math.PI / 180) - (y - alvo.y) * Math.sin(-alvo.rotacao * Math.PI / 180);
  const p = Math.floor(lx / alvo.larguraPosicao) + 1;
  if (p < 1 || p > alvo.posicoes) return null;
  return { shelf: alvo, p };
}

// O que o clique vai atingir nesse ponto: a posição da prateleira ou a rua.
function alvoSobPonteiro(x, y) {
  const celula = celulaEm(x, y);
  if (celula) return { tipo: 'celula', ...celula };
  const objeto = objetoEm(x, y);
  if (objeto?.tipo === 'rua') return { tipo: 'rua', rua: ruaPorId(objeto.id) };
  return null;
}

// Cursor de mão quando dá para clicar; cruz quando está desenhando.
function atualizarHover(x, y) {
  estado.hover = alvoSobPonteiro(x, y);
  const desenhando = estado.desenhando && estado.ferramenta !== 'selecionar';
  if (desenhando) canvas.style.cursor = 'crosshair';
  else canvas.style.cursor = estado.hover ? 'pointer' : 'default';
}

// Marca azul sob o ponteiro: o contorno da posição ou da rua que o clique vai pegar.
function desenharMarcaHover() {
  const h = estado.hover;
  if (!h || estado.operacao) return;
  ctx.save();
  if (h.tipo === 'celula') {
    const cantos = cantosDaCelula(h.shelf, h.p);
    ctx.beginPath();
    cantos.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = 'rgba(143, 128, 208, 0.35)';
    ctx.fill();
    ctx.strokeStyle = '#4b4275';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  } else {
    const [ax, ay] = paraTela(h.rua.x1, h.rua.y1);
    const [bx, by] = paraTela(h.rua.x2, h.rua.y2);
    ctx.lineCap = 'butt';
    ctx.strokeStyle = 'rgba(143, 128, 208, 0.35)';
    ctx.lineWidth = h.rua.largura * estado.camera.zoom + 4;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }
  ctx.restore();
}

function desenharCargasDaPrateleira(shelf) {
  const rua = ruaPorId(shelf.ruaId);
  for (let p = 1; p <= shelf.posicoes; p += 1) {
    const cargas = [];
    for (let nivel = 1; nivel <= shelf.niveis; nivel += 1) {
      cargas.push(cargaDaPosicao(shelf, rua, nivel, p, estado.indiceEstoque));
    }
    const cor = corDaCelula(cargas);
    const destacada = cargas.some((c) => c !== null && estado.destaque.has(c.endereco));
    if (!cor && !destacada) continue;
    const cantos = cantosDaCelula(shelf, p);
    ctx.beginPath();
    cantos.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    if (cor) {
      ctx.fillStyle = cor;
      ctx.fill();
    }
    if (destacada) {
      ctx.strokeStyle = '#d9a53c';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
  }
}

// Área (ex.: Heap, onde a carga é separada). Retângulo com nome; sem prateleiras dentro.
function desenharArea(area) {
  const cantos = [[area.x, area.y], [area.x + area.largura, area.y], [area.x + area.largura, area.y + area.profundidade], [area.x, area.y + area.profundidade]]
    .map(([x, y]) => paraTela(x, y));
  ctx.save();
  ctx.beginPath();
  cantos.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = 'rgba(132, 120, 178, 0.12)';
  ctx.fill();
  ctx.strokeStyle = '#8478b2';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 4]);
  ctx.stroke();
  ctx.setLineDash([]);
  const [cx, cy] = paraTela(area.x + area.largura / 2, area.y + area.profundidade / 2);
  ctx.fillStyle = '#4b4275';
  ctx.font = '600 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(area.nome, cx, cy);
  ctx.restore();
}

function desenharPrateleira(shelf) {
  const selecionada = estado.selecao?.tipo === 'prateleira' && estado.selecao.id === shelf.id;
  const cantos = shelfCorners(shelf).map(([x, y]) => paraTela(x, y));

  ctx.save();
  ctx.beginPath();
  cantos.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.globalAlpha = estado.filtro === 'todas' ? 0.75 : 0.22;
  ctx.fillStyle = COR_PRATELEIRA;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = selecionada ? '#d9a53c' : '#4b4275';
  ctx.lineWidth = selecionada ? 3 : 1;
  ctx.stroke();

  // Divisórias entre as posições.
  ctx.strokeStyle = '#8f89a8';
  ctx.lineWidth = 1.5;
  for (let k = 1; k < shelf.posicoes; k += 1) {
    const [lx] = [k * shelf.larguraPosicao];
    const [dx0, dy0] = rotatePoint(lx, 0, shelf.rotacao);
    const [dx1, dy1] = rotatePoint(lx, shelf.profundidade, shelf.rotacao);
    const [x0, y0] = paraTela(shelf.x + dx0, shelf.y + dy0);
    const [x1, y1] = paraTela(shelf.x + dx1, shelf.y + dy1);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }

  if (estado.indiceEstoque) desenharCargasDaPrateleira(shelf);
  const [cx, cy] = paraTela(...shelfCenter(shelf));
  // Nome só quando a prateleira é grossa o bastante na tela para caber o texto.
  if (estado.camera.zoom * shelf.larguraPosicao >= 18) {
    ctx.fillStyle = '#26233f';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${Math.max(8, Math.min(11, estado.camera.zoom * 0.22))}px sans-serif`;
    for (let p = 1; p <= shelf.posicoes; p += 1) {
      const [dx, dy] = rotatePoint((p - 0.5) * shelf.larguraPosicao, shelf.profundidade / 2, shelf.rotacao);
      const [tx, ty] = paraTela(shelf.x + dx, shelf.y + dy);
      ctx.fillText(`${shelf.nome}-${String(p).padStart(2, '0')}`, tx, ty);
    }
    ctx.textBaseline = 'alphabetic';
  }
  // Detalhes só quando há espaço na tela; o painel mostra tudo.
  if (estado.camera.zoom >= 30) {
    ctx.font = '11px sans-serif';
    ctx.fillText(`${shelf.posicoes} pos · ${shelf.niveis} níveis`, cx, cy + 20);
    if (shelf.ruaId) {
      const rua = ruaPorId(shelf.ruaId);
      ctx.fillText(`${shelf.lado} · ${rua ? rua.nome : ''}`, cx, cy + 34);
    }
  }
  ctx.restore();
}

function desenhar() {
  if (estado.modo === '3d') return;
  const dpr = window.devicePixelRatio || 1;
  const { largura, altura } = tamanhoCanvas();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, largura, altura);
  desenharGrade();
  estado.layout.ruas.forEach(desenharRua);
  (estado.layout.areas ?? []).forEach(desenharArea);
  estado.layout.prateleiras.forEach(desenharPrateleira);
  if (estado.operacao?.tipo === 'desenhar-rua') {
    const r = estado.operacao.rascunho;
    const [ax, ay] = paraTela(r.x1, r.y1);
    const [bx, by] = paraTela(r.x2, r.y2);
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = '#a9a0c8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  desenharMarcaHover();
  if (estado.cursor && estado.ferramenta !== 'selecionar') {
    const [cx, cy] = paraTela(estado.cursor.x, estado.cursor.y);
    ctx.strokeStyle = '#a9a0c8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy);
    ctx.lineTo(cx + 10, cy);
    ctx.moveTo(cx, cy - 10);
    ctx.lineTo(cx, cy + 10);
    ctx.stroke();
  }
}


// Ajusta a câmera para mostrar todas as ruas e prateleiras (botão Enquadrar, tecla F).
export function pontosDoLayout(layout) {
  const pontos = [];
  for (const r of layout.ruas) {
    pontos.push([r.x1, r.y1], [r.x2, r.y2]);
  }
  for (const p of layout.prateleiras) pontos.push(...shelfCorners(p));
  return pontos;
}

function enquadrar() {
  const pontos = pontosDoLayout(estado.layout);
  if (pontos.length === 0) return;
  const xs = pontos.map(([x]) => x);
  const ys = pontos.map(([, y]) => y);
  const margem = 3;
  const largura = Math.max(...xs) - Math.min(...xs) + 2 * margem;
  const altura = Math.max(...ys) - Math.min(...ys) + 2 * margem;
  const { largura: telaL, altura: telaA } = tamanhoCanvas();
  const zoom = Math.min(telaL / largura, telaA / altura, ZOOM_MAX);
  // Armazém comprido em tela estreita: em vez de uma faixa ilegível, mostra o começo dele em tamanho de leitura. Arrastar mostra o resto.
  const leitura = Math.min((telaA * 0.7) / altura, ZOOM_MAX);
  const comecar = telaL < 600 && leitura > zoom * 2;
  estado.camera = {
    cx: comecar ? Math.min(...xs) - margem + telaL / leitura / 2 : (Math.max(...xs) + Math.min(...xs)) / 2,
    cy: (Math.max(...ys) + Math.min(...ys)) / 2,
    zoom: Math.max(ZOOM_MIN, comecar ? leitura : zoom),
  };
  agendarDesenho();
}

// ---------- seleção por clique ----------
function objetoEm(x, y) {
  const tolerancia = 6 / estado.camera.zoom;
  for (let i = estado.layout.prateleiras.length - 1; i >= 0; i -= 1) {
    const p = estado.layout.prateleiras[i];
    if (pointInShelf(x, y, p)) return { tipo: 'prateleira', id: p.id };
  }
  for (let i = estado.layout.ruas.length - 1; i >= 0; i -= 1) {
    const r = estado.layout.ruas[i];
    if (distanceToStreet(x, y, r) <= r.largura / 2 + STREET_HIT_PAD_M + tolerancia) {
      return { tipo: 'rua', id: r.id };
    }
  }
  return null;
}

// ---------- ações sobre o layout ----------
function criarRua(nome, largura, x1, y1, x2, y2) {
  registrarHistorico();
  const rua = { id: nextId('R', estado.layout.ruas), nome, x1, y1, x2, y2, largura };
  const layout = { ...estado.layout, ruas: [...estado.layout.ruas, rua] };
  estado.selecao = { tipo: 'rua', id: rua.id };
  aplicar(layout);
}

function lerFormularioPrateleira() {
  const form = $('formPrateleira');
  const dados = Object.fromEntries(new FormData(form));
  return {
    nome: (dados.nome || '').trim() || letraLivre(),
    posicoes: Math.round(numero(dados.posicoes) ?? 4),
    niveis: Math.round(numero(dados.niveis) ?? 2),
    larguraPosicao: numero(dados.larguraPosicao) ?? 2.7,
    profundidade: numero(dados.profundidade) ?? 1.2,
    alturaNivel: numero(dados.alturaNivel) ?? 1.8,
  };
}

// Coloca a prateleira com o centro no clique, na grade, e a encosta numa rua se estiver perto.
function colocarPrateleira(x, y) {
  const dados = lerFormularioPrateleira();
  const base = {
    id: nextId('P', estado.layout.prateleiras),
    ...dados,
    x: 0,
    y: 0,
    rotacao: 0,
    ruaId: null,
    lado: null,
    deslocamento: null,
  };
  const comprimento = shelfLength(base);
  base.x = snap(x - comprimento / 2, estado.passo);
  base.y = snap(y - base.profundidade / 2, estado.passo);
  const colocada = attachShelf(base, estado.layout.ruas);
  registrarHistorico();
  estado.selecao = { tipo: 'prateleira', id: colocada.id };
  aplicar({ ...estado.layout, prateleiras: [...estado.layout.prateleiras, colocada] });
}

function reencaixarRuaAtualizada(layout, rua) {
  return {
    ...layout,
    prateleiras: layout.prateleiras.map((p) => (p.ruaId === rua.id ? realignShelf(p, rua) : p)),
  };
}

function atualizarPrateleira(id, mudanca) {
  const layout = {
    ...estado.layout,
    prateleiras: estado.layout.prateleiras.map((p) => (p.id === id ? { ...p, ...mudanca } : p)),
  };
  aplicar(layout);
}

function girarSelecionada(graus) {
  const p = prateleiraPorId(estado.selecao?.id);
  if (!p) return;
  registrarHistorico();
  // Girar à mão solta a prateleira da rua: o ângulo passa a ser o seu.
  atualizarPrateleira(p.id, {
    rotacao: normalizeAngle(p.rotacao + graus),
    ruaId: null, lado: null, deslocamento: null,
  });
}

function excluirSelecionado() {
  const alvo = estado.selecao;
  if (!alvo || alvo.tipo === 'carga') return;
  registrarHistorico();
  if (alvo.tipo === 'rua') {
    const layout = {
      ...estado.layout,
      ruas: estado.layout.ruas.filter((r) => r.id !== alvo.id),
      prateleiras: estado.layout.prateleiras.map((p) => (p.ruaId === alvo.id
        ? { ...p, ruaId: null, lado: null, deslocamento: null } : p)),
    };
    estado.selecao = null;
    aplicar(layout);
  } else {
    estado.selecao = null;
    aplicar({ ...estado.layout, prateleiras: estado.layout.prateleiras.filter((p) => p.id !== alvo.id) });
  }
}

// Campos digitados no painel. Valores digitados são exatos (sem grade).
function atualizarCampo(campo, valor) {
  const alvo = objetoSelecionado();
  if (!alvo) return;
  if (estado.selecao.tipo === 'rua') return atualizarCampoRua(alvo, campo, valor);
  return atualizarCampoPrateleira(alvo, campo, valor);
}

function atualizarCampoRua(rua, campo, valor) {
  const mudanca = {};
  if (campo === 'nome') {
    const nome = String(valor).trim();
    if (!nome) return;
    mudanca.nome = nome.slice(0, 40);
  } else {
    const n = numero(valor);
    if (n === null) return;
    if (campo === 'largura' && n <= 0) return;
    mudanca[campo] = n;
  }
  registrarHistorico();
  const atualizada = { ...rua, ...mudanca };
  const layout = {
    ...estado.layout,
    ruas: estado.layout.ruas.map((r) => (r.id === rua.id ? atualizada : r)),
  };
  aplicar(reencaixarRuaAtualizada(layout, atualizada));
}

function atualizarCampoPrateleira(shelf, campo, valor) {
  const mudanca = {};
  if (campo === 'nome') {
    const nome = String(valor).trim();
    if (!nome) return;
    mudanca.nome = nome.slice(0, 40);
  } else if (campo === 'posicoes' || campo === 'niveis') {
    const n = numero(valor);
    const limite = campo === 'posicoes' ? 50 : 20;
    if (n === null || !Number.isInteger(n) || n < 1 || n > limite) return;
    mudanca[campo] = n;
  } else {
    const n = numero(valor);
    if (n === null) return;
    if (['larguraPosicao', 'profundidade', 'alturaNivel'].includes(campo) && n <= 0) return;
    mudanca[campo] = n;
  }
  registrarHistorico();
  const atualizada = { ...shelf, ...mudanca };
  if (campo === 'rotacao') {
    Object.assign(atualizada, { rotacao: normalizeAngle(mudanca.rotacao), ruaId: null, lado: null, deslocamento: null });
  }
  // X e Y digitados: a prateleira é reavaliada (encosta ou solta).
  const pronta = ['x', 'y'].includes(campo) ? attachShelf(atualizada, estado.layout.ruas) : atualizada;
  // Mudança de medidas numa prateleira encostada: reajusta ao longo da rua.
  const final = pronta.ruaId && !['x', 'y'].includes(campo)
    ? realignShelf(pronta, ruaPorId(pronta.ruaId))
    : pronta;
  aplicar({
    ...estado.layout,
    prateleiras: estado.layout.prateleiras.map((p) => (p.id === shelf.id ? final : p)),
  });
}

function moverComSetas(dx, dy) {
  const alvo = objetoSelecionado();
  if (!alvo) return;
  registrarHistorico();
  if (estado.selecao.tipo === 'prateleira') {
    const movida = attachShelf({ ...alvo, x: alvo.x + dx, y: alvo.y + dy }, estado.layout.ruas);
    aplicar({ ...estado.layout, prateleiras: estado.layout.prateleiras.map((p) => (p.id === alvo.id ? movida : p)) });
  } else {
    const movida = { ...alvo, x1: alvo.x1 + dx, y1: alvo.y1 + dy, x2: alvo.x2 + dx, y2: alvo.y2 + dy };
    aplicar(reencaixarRuaAtualizada({
      ...estado.layout,
      ruas: estado.layout.ruas.map((r) => (r.id === alvo.id ? movida : r)),
    }, movida));
  }
}

// ---------- painel de propriedades ----------
function linhaCampo(rotulo, campo, valor, tipo = 'number', extra = '') {
  return `<label>${rotulo}<input data-campo="${campo}" type="${tipo}" value="${esc(valor)}" ${extra} /></label>`;
}

function textoEncosto(shelf) {
  if (!shelf.ruaId) return 'Solta. Arraste perto de uma rua para encostar.';
  const rua = ruaPorId(shelf.ruaId);
  return `Encostada em <b>${esc(rua?.nome ?? '?')}</b>, lado ${esc(shelf.lado)}.`;
}

function htmlPrateleira(shelf) {
  const enderecos = shelfPositions(shelf, ruaPorId(shelf.ruaId));
  const primeiro = enderecos[0]?.codigo ?? '';
  const ultimo = enderecos.at(-1)?.codigo ?? '';
  return `
    <h2>Prateleira ${esc(shelf.nome)}</h2>
    <p class="encosto">${textoEncosto(shelf)}</p>
    <div class="campos">
      ${linhaCampo('Nome', 'nome', shelf.nome, 'text', 'maxlength="40"')}
      <div class="linha">
        ${linhaCampo('Posições', 'posicoes', shelf.posicoes, 'number', 'min="1" max="50" step="1"')}
        ${linhaCampo('Níveis', 'niveis', shelf.niveis, 'number', 'min="1" max="20" step="1"')}
      </div>
      <div class="linha">
        ${linhaCampo('Largura da posição (m)', 'larguraPosicao', shelf.larguraPosicao, 'number', 'min="0.1" step="0.1"')}
        ${linhaCampo('Profundidade (m)', 'profundidade', shelf.profundidade, 'number', 'min="0.1" step="0.1"')}
      </div>
      ${linhaCampo('Altura de cada nível (m)', 'alturaNivel', shelf.alturaNivel, 'number', 'min="0.1" step="0.1"')}
      <div class="linha">
        ${linhaCampo('X (m)', 'x', shelf.x, 'number', 'step="0.05"')}
        ${linhaCampo('Y (m)', 'y', shelf.y, 'number', 'step="0.05"')}
      </div>
      <label>Rotação (graus)
        <input data-campo="rotacao" type="number" step="1" value="${esc(shelf.rotacao)}" />
      </label>
      <div class="giros" role="group" aria-label="Girar">
        <button type="button" data-acao="girar" data-graus="-90">−90°</button>
        <button type="button" data-acao="girar" data-graus="-15">−15°</button>
        <button type="button" data-acao="girar" data-graus="-1">−1°</button>
        <button type="button" data-acao="girar" data-graus="1">+1°</button>
        <button type="button" data-acao="girar" data-graus="15">+15°</button>
        <button type="button" data-acao="girar" data-graus="90">+90°</button>
      </div>
    </div>
    <p class="ajuda">Endereços: <code>${esc(primeiro)}</code> … <code>${esc(ultimo)}</code> (${enderecos.length} posições)</p>
    <button type="button" class="perigo" data-acao="excluir">Excluir prateleira</button>`;
}

function htmlRua(rua) {
  const axis = streetAxis(rua);
  const encostadas = estado.layout.prateleiras.filter((p) => p.ruaId === rua.id);
  const lista = encostadas.length
    ? encostadas.map((p) => `${esc(p.nome)} (${esc(p.lado)})`).join(', ')
    : 'nenhuma';
  return `
    <h2>${esc(rua.nome)}</h2>
    <div class="campos">
      ${linhaCampo('Nome', 'nome', rua.nome, 'text', 'maxlength="40"')}
      ${linhaCampo('Largura (m)', 'largura', rua.largura, 'number', 'min="1" step="0.5"')}
      <div class="linha">
        ${linhaCampo('Início X (m)', 'x1', rua.x1, 'number', 'step="0.05"')}
        ${linhaCampo('Início Y (m)', 'y1', rua.y1, 'number', 'step="0.05"')}
      </div>
      <div class="linha">
        ${linhaCampo('Fim X (m)', 'x2', rua.x2, 'number', 'step="0.05"')}
        ${linhaCampo('Fim Y (m)', 'y2', rua.y2, 'number', 'step="0.05"')}
      </div>
    </div>
    <p class="ajuda">Comprimento: <b>${axis.len.toFixed(2)} m</b></p>
    <p class="encosto">Prateleiras encostadas: ${lista}</p>
    <button type="button" class="perigo" data-acao="excluir">Excluir rua</button>`;
}

// Painel só de leitura para a carga: nada aqui edita a prateleira.
function htmlCarga(endereco) {
  const carga = estado.estoquePorEndereco?.get(endereco);
  if (!carga) {
    return `<h2>Posição vazia</h2><p class="ajuda"><code>${esc(endereco)}</code></p>`;
  }
  const niveis = niveisDaPosicao(endereco);
  const linhas = niveis.map((c) => `<tr><td><button type="button" data-acao="ver-carga" data-id="${esc(c.endereco)}">${esc(c.codigoCurto)}</button></td><td>${c.lote ? esc(c.lote) : 'sem lote'}</td><td>${c.volumes !== null && c.volumes !== undefined ? esc(c.volumes) : '—'}</td></tr>`).join('');
  const tabela = `<table class="tabela-niveis"><thead><tr><th>Posição</th><th>Lote</th><th>Vol.</th></tr></thead><tbody>${linhas}</tbody></table>`;
  return `
    <h2>Carga ${esc(carga.codigoCurto)}</h2>
    <dl class="ficha">
      <dt>Posição</dt><dd><code>${esc(carga.codigoCurto)}</code></dd>
      <dt>Embalagem</dt><dd>${esc(rotuloEmbalagem(carga.embalagem))}</dd>
      <dt>Regime</dt><dd>${esc(carga.regime)}</dd>
      <dt>Status</dt><dd>${esc(carga.status)}</dd>
      <dt>Situação</dt><dd>${carga.agendamento ? esc(ROTULOS_STATUS_AGENDAMENTO[carga.statusAgendamento] ?? carga.statusAgendamento) : 'sem agendamento'}</dd>
      <dt>Data e hora</dt><dd>${carga.agendaEm ? esc(formatarDataHora(carga.agendaEm)) : '—'}</dd>
      <dt>Lote</dt><dd>${carga.lote ? esc(carga.lote) : 'sem lote'}</dd>
      <dt>Volumes</dt><dd>${carga.volumes !== null && carga.volumes !== undefined ? esc(carga.volumes) : '—'}</dd>
      <dt>Transportadora</dt><dd>${carga.transportadora ? esc(carga.transportadora) : '—'}</dd>
      <dt>Veículo</dt><dd>${carga.veiculo ? `${esc(carga.veiculo)}${carga.placa ? ` · ${esc(carga.placa)}` : ''}` : '—'}</dd>
      <dt>Bloqueio</dt><dd>${carga.bloqueada ? 'bloqueada (retida)' : 'não'}</dd>
    </dl>
    <p class="ajuda">Outros níveis desta posição:</p>
    ${tabela}`;
}

const ROTULOS_STATUS_AGENDAMENTO = {
  AGENDADO: 'agendado', NO_PATIO: 'no pátio', EM_DOCA: 'em doca', CARREGANDO: 'carregando',
  CONFERIDO: 'conferido', FINALIZADO: 'finalizado', RETIDO_BLOQUEIO: 'retido', NO_SHOW: 'não compareceu',
};

const ROTULOS_EMBALAGEM = { CAIXA_MADEIRA: 'Caixa de madeira', PALETE_MADEIRA: 'Palete de madeira', BOBINA: 'Bobina', ROLO: 'Rolo' };
function rotuloEmbalagem(codigo) {
  return ROTULOS_EMBALAGEM[codigo] ?? 'Não informada';
}

// Cargas ocupadas da mesma posição (mesma rua, prateleira e coluna), em todos os níveis.
function niveisDaPosicao(endereco) {
  const base = endereco.split('-').slice(0, 2).join('-');
  const coluna = endereco.split('-P')[1];
  return [...(estado.estoquePorEndereco?.values() ?? [])]
    .filter((c) => c.endereco.startsWith(base + '-') && c.endereco.endsWith('-P' + coluna))
    .sort((a, b) => a.endereco.localeCompare(b.endereco));
}

// Carga sob o clique: primeira ocupada entre os níveis da posição.
function cargaEm(x, y) {
  if (!estado.estoquePorEndereco) return null;
  const alvo = estado.layout.prateleiras.find((p) => pointInShelf(x, y, p));
  if (!alvo) return null;
  const rua = ruaPorId(alvo.ruaId);
  const lx = (x - alvo.x) * Math.cos(-alvo.rotacao * Math.PI / 180) - (y - alvo.y) * Math.sin(-alvo.rotacao * Math.PI / 180);
  const p = Math.floor(lx / alvo.larguraPosicao) + 1;
  if (p < 1 || p > alvo.posicoes) return null;
  for (let nivel = 1; nivel <= alvo.niveis; nivel += 1) {
    const carga = cargaDaPosicao(alvo, rua, nivel, p, estado.indiceEstoque);
    if (carga) return carga;
  }
  return null;
}

// Dados de leitura de uma prateleira: sem campos para editar.
// Cargas desta prateleira, lidas do estoque carregado.
function cargasDaPrateleira(shelf) {
  const rua = ruaPorId(shelf.ruaId);
  const prefixo = `${codeFromName(rua?.nome)}-${codeFromName(shelf.nome)}-`;
  return [...(estado.estoquePorEndereco?.values() ?? [])].filter((c) => c.endereco.startsWith(prefixo));
}

function htmlPrateleiraLeitura(shelf) {
  const cargas = cargasDaPrateleira(shelf);
  const total = shelf.posicoes * shelf.niveis;
  const conta = (f) => cargas.filter((c) => casaFiltro(c, f)).length;
  const lotes = agruparLotes(cargas).slice(0, 40).map((g) => `<li><b>Lote ${esc(g.lote ?? 'sem lote')}</b> — ${esc(g.volumes)} volumes · ${g.posicoes} posições</li>`).join('');
  return `
    <h2>Prateleira ${esc(shelf.nome)}</h2>
    <p class="encosto">${textoEncosto(shelf)}</p>
    <dl class="ficha">
      <dt>Posições</dt><dd>${shelf.posicoes} (${esc(shelf.nome)}1 a ${esc(shelf.nome)}${shelf.posicoes})</dd>
      <dt>Níveis</dt><dd>${shelf.niveis} · ${shelf.alturaNivel} m cada</dd>
      <dt>Ocupação</dt><dd>${cargas.length} de ${total} posições com carga</dd>
      <dt>Agendadas</dt><dd>${conta('agendada')}</dd>
      <dt>Retidas</dt><dd>${conta('retida')}</dd>
      <dt>DTA</dt><dd>${conta('dta')}</dd>
    </dl>
    <h3 class="subtitulo">Lotes nesta prateleira</h3>
    <ul class="lista-cargas">${lotes}</ul>
    `;
}

function htmlRuaLeitura(rua) {
  const encostadas = estado.layout.prateleiras.filter((p) => p.ruaId === rua.id);
  const lista = encostadas.length ? encostadas.map((p) => esc(p.nome)).join(', ') : 'nenhuma';
  return `
    <h2>${esc(rua.nome)}</h2>
    <dl class="ficha">
      <dt>Comprimento</dt><dd>${streetAxis(rua).len.toFixed(2)} m</dd>
      <dt>Largura</dt><dd>${rua.largura} m</dd>
      <dt>Prateleiras</dt><dd>${lista}</dd>
    </dl>`;
}

function renderPropriedades() {
  const painel = $('propriedades');
  // Vendo o mapa sem nada selecionado, o cartão some e o mapa fica livre.
  painel.hidden = !estado.desenhando && !estado.selecao;
  if (estado.selecao?.tipo === 'carga') {
    painel.innerHTML = htmlCarga(estado.selecao.id);
    return;
  }
  if (!estado.desenhando && estado.selecao) {
    const alvo = objetoSelecionado();
    if (!alvo) {
      painel.innerHTML = '<h2>Nada selecionado</h2><p class="ajuda">Clique em uma carga ou prateleira no mapa para ver os dados.</p>';
      return;
    }
    painel.innerHTML = estado.selecao.tipo === 'rua' ? htmlRuaLeitura(alvo) : htmlPrateleiraLeitura(alvo);
    return;
  }
  const alvo = objetoSelecionado();
  if (!alvo) {
    painel.innerHTML = `
      <h2>Nada selecionado</h2>
      <p class="ajuda">Clique em uma rua ou prateleira no mapa para ver e editar.</p>`;
    return;
  }
  painel.innerHTML = estado.selecao.tipo === 'rua' ? htmlRua(alvo) : htmlPrateleira(alvo);
}

function atualizarTudo() {
  renderPropriedades();
  atualizarDica();
  if (estado.modo === '3d' && estado.vista) estado.vista.atualizar(estado.layout, estado.selecao, estado.indiceEstoque, estado.filtro);
  agendarDesenho();
}

function atualizarDica() {
  if (estado.modo === '3d') {
    $('dica').textContent = 'Vista 3D: arraste para girar, botão direito para deslocar, roda para zoom, clique para selecionar.';
    return;
  }
  const dicas = {
    selecionar: estado.desenhando ? 'Clique para selecionar. Arraste para mover.' : 'Clique em uma posição para ver a carga. Arraste para deslocar o mapa.',
    rua: 'Arraste no mapa para desenhar a rua.',
    prateleira: 'Clique no mapa para colocar a prateleira com o centro no clique.',
  };
  $('dica').textContent = dicas[estado.ferramenta];
}

function definirFerramenta(nome) {
  if (estado.modo === '3d') alternarModo('2d');
  if (!estado.desenhando && nome !== 'selecionar') return;
  estado.ferramenta = nome;
  estado.operacao = null;
  document.querySelectorAll('.ferramenta').forEach((b) => {
    b.classList.toggle('ativa', b.dataset.ferramenta === nome);
    b.setAttribute('aria-pressed', String(b.dataset.ferramenta === nome));
  });
  canvas.style.cursor = nome === 'selecionar' ? 'default' : 'crosshair';
  atualizarDica();
  agendarDesenho();
}

// ---------- modo 2D / 3D ----------
function alternarModo(modo) {
  estado.modo = modo;
  estado.operacao = null;
  const emTresD = modo === '3d';
  $('mapa').hidden = emTresD;
  if (emTresD) {
    if (!estado.vista) {
      estado.vista = criarVista3D($('vista3d'), {
        aoSelecionar: (alvo) => {
          estado.selecao = alvo ? { tipo: alvo.tipo, id: alvo.id } : null;
          atualizarTudo();
        },
      });
      // Primeiro aparece (e ganha tamanho), depois enquadra: a proporção da tela entra na conta.
      estado.vista.mostrar();
      estado.vista.enquadrarInicial(estado.layout);
    } else estado.vista.mostrar();
    estado.vista.atualizar(estado.layout, estado.selecao, estado.indiceEstoque, estado.filtro);
  } else {
    if (estado.vista) estado.vista.esconder();
    ajustarCanvas();
  }
  document.querySelectorAll('.modo[data-modo]').forEach((b) => {
    b.classList.toggle('ativa', b.dataset.modo === modo);
    b.setAttribute('aria-pressed', String(b.dataset.modo === modo));
  });
  atualizarDica();
  agendarDesenho();
}

// ---------- eventos do mapa ----------
function iniciarPan(px, py) {
  estado.operacao = { tipo: 'pan', ultimo: [px, py] };
}

function aoPressionar(evento) {
  const [px, py] = posicaoNoCanvas(evento);
  const [x, y] = paraMundo(px, py);
  canvas.setPointerCapture(evento.pointerId);

  if (evento.button === 1 || evento.button === 2 || estado.espacoPressionado) {
    return iniciarPan(px, py);
  }
  if (!estado.desenhando) {
    const carga = cargaEm(x, y);
    if (carga) {
      estado.selecao = { tipo: 'carga', id: carga.endereco };
    } else {
      estado.selecao = objetoEm(x, y);
      if (!estado.selecao) return iniciarPan(px, py);
    }
    atualizarTudo();
    return undefined;
  }
  if (estado.ferramenta === 'rua') {
    const inicio = { x: snap(x, estado.passo), y: snap(y, estado.passo) };
    estado.operacao = { tipo: 'desenhar-rua', rascunho: { x1: inicio.x, y1: inicio.y, x2: inicio.x, y2: inicio.y } };
    return agendarDesenho();
  }
  if (estado.ferramenta === 'prateleira') {
    colocarPrateleira(x, y);
    definirFerramenta('selecionar');
    return undefined;
  }

  const carga = cargaEm(x, y);
  if (carga) {
    estado.selecao = { tipo: 'carga', id: carga.endereco };
    estado.operacao = null;
    atualizarTudo();
    return undefined;
  }
  const alvo = objetoEm(x, y);
  estado.selecao = alvo;
  if (!alvo) {
    estado.operacao = null;
    iniciarPan(px, py);
    atualizarTudo();
    return undefined;
  }
  const original = objetoSelecionado();
  estado.operacao = {
    tipo: 'arrastar',
    inicio: { x, y },
    original: JSON.parse(JSON.stringify(original)),
    antes: JSON.stringify(estado.layout),
    movido: false,
  };
  atualizarTudo();
  return undefined;
}

// Texto com a carga da posição sob o cursor: nível e lote de cada nível da prateleira.
function textoCargaEm(x, y) {
  if (!estado.indiceEstoque || estado.operacao) return '';
  const alvo = estado.layout.prateleiras.find((p) => pointInShelf(x, y, p));
  if (!alvo) return '';
  const rua = ruaPorId(alvo.ruaId);
  const lx = (x - alvo.x) * Math.cos(-alvo.rotacao * Math.PI / 180) - (y - alvo.y) * Math.sin(-alvo.rotacao * Math.PI / 180);
  const p = Math.floor(lx / alvo.larguraPosicao) + 1;
  if (p < 1 || p > alvo.posicoes) return '';
  const partes = [];
  for (let nivel = 1; nivel <= alvo.niveis; nivel += 1) {
    const carga = cargaDaPosicao(alvo, rua, nivel, p, estado.indiceEstoque);
    partes.push(`${rotuloPosicao(alvo.nome, p, nivel)} ${carga ? `lote ${carga.lote ?? 'sem lote'}` : 'vazia'}`);
  }
  return ` · ${alvo.nome}-${String(p).padStart(2, '0')}: ${partes.join(' | ')}`;
}

function aoMover(evento) {
  const [px, py] = posicaoNoCanvas(evento);
  const [x, y] = paraMundo(px, py);
  estado.cursor = { x, y };
  atualizarHover(x, y);
  $('coordenadas').textContent = `x ${x.toFixed(2)} m · y ${y.toFixed(2)} m${textoCargaEm(x, y)}`;

  const op = estado.operacao;
  if (!op) return agendarDesenho();
  if (op.tipo === 'pan') {
    const dx = px - op.ultimo[0];
    const dy = py - op.ultimo[1];
    estado.camera.cx -= dx / estado.camera.zoom;
    estado.camera.cy += dy / estado.camera.zoom;
    op.ultimo = [px, py];
  } else if (op.tipo === 'desenhar-rua') {
    op.rascunho.x2 = snap(x, estado.passo);
    op.rascunho.y2 = snap(y, estado.passo);
  } else if (op.tipo === 'arrastar') {
    arrastar(op, x, y);
  }
  return agendarDesenho();
}

// Move o objeto selecionado na grade, a partir da posição original.
function arrastar(op, x, y) {
  const dx = x - op.inicio.x;
  const dy = y - op.inicio.y;
  op.movido = op.movido || Math.hypot(dx, dy) > 0.01;
  if (estado.selecao.tipo === 'prateleira') {
    const alvo = prateleiraPorId(estado.selecao.id);
    const x0 = snap(op.original.x + dx, estado.passo);
    const y0 = snap(op.original.y + dy, estado.passo);
    alvo.x = x0;
    alvo.y = y0;
  } else {
    const rua = ruaPorId(estado.selecao.id);
    const ddx = snap(op.original.x1 + dx, estado.passo) - op.original.x1;
    const ddy = snap(op.original.y1 + dy, estado.passo) - op.original.y1;
    rua.x1 = op.original.x1 + ddx;
    rua.y1 = op.original.y1 + ddy;
    rua.x2 = op.original.x2 + ddx;
    rua.y2 = op.original.y2 + ddy;
  }
}

function aoSoltar() {
  const op = estado.operacao;
  estado.operacao = null;
  if (!op) return agendarDesenho();

  if (op.tipo === 'desenhar-rua') {
    const r = op.rascunho;
    const comprimento = Math.hypot(r.x2 - r.x1, r.y2 - r.y1);
    if (comprimento >= 1) {
      const nome = (($('ruaNome').value || '').trim()) || `Rua ${estado.layout.ruas.length + 1}`;
      const largura = numero($('formRua').elements.largura.value) ?? 3;
      criarRua(nome.slice(0, 40), largura, r.x1, r.y1, r.x2, r.y2);
      $('ruaNome').value = '';
    } else {
      avisar('Rua muito curta: arraste pelo menos 1 m.', true);
    }
    definirFerramenta('selecionar');
    return agendarDesenho();
  }
  if (op.tipo === 'arrastar') {
    if (op.movido) {
      registrarHistorico(op.antes);
      const layout = JSON.parse(JSON.stringify(estado.layout));
      if (estado.selecao.tipo === 'prateleira') {
        const idx = layout.prateleiras.findIndex((p) => p.id === estado.selecao.id);
        layout.prateleiras[idx] = attachShelf(layout.prateleiras[idx], layout.ruas);
      } else {
        const rua = layout.ruas.find((r) => r.id === estado.selecao.id);
        Object.assign(layout, reencaixarRuaAtualizada(layout, rua));
      }
      aplicar(layout);
    } else {
      atualizarTudo();
    }
  }
  return agendarDesenho();
}

function aoRolar(evento) {
  evento.preventDefault();
  const [px, py] = posicaoNoCanvas(evento);
  const [antesX, antesY] = paraMundo(px, py);
  const fator = evento.deltaY < 0 ? 1.15 : 1 / 1.15;
  estado.camera.zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, estado.camera.zoom * fator));
  const [depoisX, depoisY] = paraMundo(px, py);
  estado.camera.cx += antesX - depoisX;
  estado.camera.cy += antesY - depoisY;
  agendarDesenho();
}

// ---------- teclado ----------
function digitando(alvo) {
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(alvo?.tagName);
}

function aoTeclar(evento) {
  if (evento.code === 'Space' && !digitando(evento.target)) {
    estado.espacoPressionado = evento.type === 'keydown';
    return;
  }
  if (evento.type !== 'keydown') return;
  if (!digitando(evento.target) && evento.key.toLowerCase() === 'd') return alternarDesenho();
  if (estado.modo === '3d') {
    if (evento.key === 'Escape') return alternarModo('2d');
    if ((evento.ctrlKey || evento.metaKey) && evento.key.toLowerCase() === 'z') {
      evento.preventDefault();
      return desfazer();
    }
    if ((evento.key === 'Delete' || evento.key === 'Backspace') && estado.desenhando) {
      evento.preventDefault();
      return excluirSelecionado();
    }
    return undefined;
  }
  if (!estado.desenhando) {
    if (!digitando(evento.target) && evento.key.toLowerCase() === 'f') enquadrar();
    return undefined;
  }
  if (evento.key === 'Escape') {
    estado.operacao = null;
    definirFerramenta('selecionar');
    return;
  }
  if ((evento.ctrlKey || evento.metaKey) && evento.key.toLowerCase() === 'z') {
    evento.preventDefault();
    desfazer();
    return;
  }
  if (digitando(evento.target)) return;

  const tecla = evento.key.toLowerCase();
  if (TOOL_KEYS[tecla]) return definirFerramenta(TOOL_KEYS[tecla]);
  if (tecla === 'f') return enquadrar();
  if (evento.key === 'Delete' || evento.key === 'Backspace') {
    evento.preventDefault();
    return excluirSelecionado();
  }
  if (tecla === 'r' && estado.selecao?.tipo === 'prateleira') return girarSelecionada(90);
  const setas = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  if (setas[evento.key]) {
    evento.preventDefault();
    const [ux, uy] = setas[evento.key];
    return moverComSetas(ux * estado.passo, uy * estado.passo);
  }
  return undefined;
}

// Card de ocupação: quanto está cheio e quanto está livre.
function renderCardOcupacao() {
  const r = estado.resumoEstoque;
  $('cardOcupacao').hidden = !r;
  if (!r) return;
  $('ocupacaoPercentual').textContent = `${r.percentual}%`;
  $('ocupacaoBarra').style.width = `${r.percentual}%`;
  $('ocupacaoBarra').parentElement.setAttribute('aria-valuenow', String(r.percentual));
  $('ocupacaoDetalhe').textContent = `${r.ocupadas} de ${r.total} posições com carga · ${r.livres} livres`;
}

// Resultados da busca, em todo o armazém. Clicar seleciona a carga e destaca no mapa.
function renderBusca() {
  const termo = $('buscaCarga').value;
  const todas = [...(estado.estoquePorEndereco?.values() ?? [])];
  const achadas = buscarCargas(todas, termo);
  estado.destaque = new Set(achadas.map((c) => c.endereco));
  $('cardBusca').hidden = termo.trim() === '';
  $('resultadoBusca').innerHTML = achadas.slice(0, 30).map((c) => `<li><button type="button" data-endereco="${esc(c.endereco)}"><code>${esc(c.codigoCurto)}</code> · lote ${esc(c.lote ?? 'sem lote')}</button></li>`).join('')
    + (achadas.length > 30 ? `<li class="ajuda">e mais ${achadas.length - 30} achadas</li>` : '')
    + (termo.trim() !== '' && achadas.length === 0 ? '<li class="ajuda">Nada achado.</li>' : '');
  agendarDesenho();
}

// Só o ADM edita o layout. Os demais cargos veem e pesquisam.
function aplicarPapel() {
  const ehAdmin = estado.papel === 'ADMIN';
  $('desenhar').hidden = !ehAdmin;
  document.querySelector('[aria-label="Armazém de exemplo"]').hidden = !ehAdmin;
  document.querySelector('[aria-label="Salvar no banco"]').hidden = !ehAdmin;
  if (!ehAdmin && estado.desenhando) alternarDesenho(false);
}

function formatarDataHora(iso) {
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

// Relatório do estoque em CSV: uma linha por carga ocupada.
function exportarRelatorio() {
  if (!estado.estoquePorEndereco) {
    avisar('Carregue o estoque antes de exportar o relatório.', true);
    return;
  }
  const cargas = [...estado.estoquePorEndereco.values()];
  const blob = new Blob([gerarCsv(cargas)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `estoque-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

// ---------- modo de desenho ----------
// Fora do modo de desenho o layout é só de leitura: nada é movido, criado ou girado.
function alternarDesenho(ligar = !estado.desenhando) {
  estado.desenhando = ligar;
  estado.operacao = null;
  estado.ferramenta = 'selecionar';
  document.body.classList.toggle('desenhando', ligar);
  $('painelDesenho').hidden = !ligar;
  $('ferramentas').hidden = !ligar;
  for (const [id, ativo] of [['desenhar', ligar], ['visualizar', !ligar]]) {
    $(id).classList.toggle('ativa', ativo);
    $(id).setAttribute('aria-pressed', String(ativo));
  }
  document.querySelectorAll('.ferramenta').forEach((b) => b.classList.remove('ativa'));
  avisar(ligar ? 'Modo de desenho: crie ruas e prateleiras à mão.' : '');
  atualizarTudo();
}

// Layout salvo no banco (último importado). O editor abre o que está no banco, não um arquivo.
async function carregarLayoutDoBanco() {
  if (!estado.tokenPainel) return;
  try {
    const resposta = await fetch('/api/v1/layout/atual', {
      headers: { Authorization: `Bearer ${estado.tokenPainel}` },
    });
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
    const layout = await resposta.json();
    if (!layout || !Array.isArray(layout.prateleiras)) return;
    estado.selecao = null;
    aplicar(parseLayout(JSON.stringify(layout)));
    enquadrar();
  } catch (erro) {
    avisar(`Não foi possível carregar o layout do banco: ${erro.message}`, true);
  }
}

// Estoque do banco. O token vem do painel LuRo (iframe), por mensagem; o editor não faz login sozinho.
async function carregarEstoque() {
  if (!estado.tokenPainel) {
    avisar('Abra o editor pelo painel LuRo para carregar o estoque.', true);
    return;
  }
  try {
    const resposta = await fetch('/api/v1/warehouse/map', {
      headers: { Authorization: `Bearer ${estado.tokenPainel}` },
    });
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
    const { slots } = await resposta.json();
    estado.indiceEstoque = indexarOcupacao(slots);
    estado.estoquePorEndereco = new Map(slots.filter((s) => s.lpn !== null).map((s) => [s.endereco, s]));
    estado.resumoEstoque = resumoOcupacaoCompleto(slots);
    renderCardOcupacao();
    renderBusca();
    atualizarTudo();
  } catch (erro) {
    avisar(`Não foi possível carregar o estoque: ${erro.message}`, true);
  }
}

// Pergunta em um cartão no centro da tela, como no resto do painel.
function confirmarNoCentro(texto) {
  return new Promise((resolver) => {
    const dialogo = document.createElement('dialog');
    dialogo.style.cssText = 'max-width:420px;padding:1.25rem;border:0;border-top:8px solid #8478b2;border-radius:16px;text-align:center;font:inherit;color:#26233f;background:#fff';
    const mensagem = document.createElement('p');
    mensagem.textContent = texto;
    const botao = (rotulo, resposta) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = rotulo;
      b.style.cssText = `min-height:48px;margin:0 .3rem;padding:0 1.2rem;border-radius:12px;font:inherit;font-weight:700;cursor:pointer;border:1px solid #c4bbdf;${resposta ? 'background:#ddd7ee;color:#352e58' : 'background:#fff;color:#26233f'}`;
      b.addEventListener('click', () => dialogo.close(resposta ? 'sim' : ''));
      return b;
    };
    dialogo.append(mensagem, botao('Cancelar', false), botao('Confirmar', true));
    dialogo.addEventListener('close', () => { dialogo.remove(); resolver(dialogo.returnValue === 'sim'); });
    document.body.append(dialogo);
    dialogo.showModal();
  });
}

// Cria o armazém de exemplo no banco (substitui o exemplo anterior, sem tocar nos dados de desenvolvimento).
async function criarExemploNoBanco() {
  if (!estado.tokenPainel) {
    avisar('Abra o editor pelo painel LuRo para criar o armazém.', true);
    return;
  }
  if (!await confirmarNoCentro('Criar o armazém de exemplo? O exemplo anterior e o estoque dele serão substituídos.')) return;
  try {
    const resposta = await fetch('/api/v1/layout/exemplo', {
      method: 'POST',
      headers: { Authorization: `Bearer ${estado.tokenPainel}` },
    });
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
    const totais = await resposta.json();
    await carregarLayoutDoBanco();
    avisar(`Armazém criado: ${totais.racksCreated} prateleiras, ${totais.positionsGenerated} posições.`);
    alternarDesenho(false);
  } catch (erro) {
    avisar(`Não foi possível criar o armazém: ${erro.message}`, true);
  }
}

// Grava o layout desenhado no banco (ADM). O servidor decide o que pode mudar.
async function salvarLayoutNoBanco() {
  if (!estado.tokenPainel) {
    avisar('Abra o editor pelo painel LuRo para salvar.', true);
    return;
  }
  try {
    const resposta = await fetch('/api/v1/layout/salvar', {
      method: 'POST',
      headers: { Authorization: `Bearer ${estado.tokenPainel}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(estado.layout),
    });
    const corpo = await resposta.json().catch(() => ({}));
    if (!resposta.ok) throw new Error(corpo.detail ?? `HTTP ${resposta.status}`);
    avisar(`Layout salvo: ${corpo.racksCreated} prateleiras novas, ${corpo.racksUpdated} alteradas, ${corpo.racksRemoved} removidas.`);
  } catch (erro) {
    avisar(`Não foi possível salvar o layout: ${erro.message}`, true);
  }
}

// Baixa o layout atual como arquivo JSON (formato versao 1, o mesmo que o banco guarda).
function exportarJson() {
  const arquivo = new Blob([exportLayout(estado.layout)], { type: 'application/json' });
  const url = URL.createObjectURL(arquivo);
  const link = document.createElement('a');
  link.href = url;
  link.download = `layout-luro-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  avisar('Layout exportado em JSON.');
}

// Lê um JSON exportado e põe no editor (com Ctrl+Z). Não grava no banco: quem grava é o botão Salvar layout.
async function importarJson(evento) {
  const arquivo = evento.target.files?.[0];
  evento.target.value = '';
  if (!arquivo) return;
  if (arquivo.size > TAMANHO_MAXIMO_IMPORTACAO) {
    avisar('Arquivo grande demais (máximo de 2 MB).', true);
    return;
  }
  try {
    const layout = parseLayout(await arquivo.text());
    registrarHistorico();
    estado.selecao = null;
    aplicar(layout, { gravar: false });
    salvarAgora();
    enquadrar();
    avisar('Layout importado. Confira e clique em Salvar layout para gravar no banco.');
  } catch (erro) {
    avisar(`Não foi possível importar: ${erro.message}`, true);
  }
}

// Grava o estoque de exemplo no banco (ADM). Só cria se ainda não existir.
async function gerarEstoqueNoBanco() {
  if (!estado.tokenPainel) {
    avisar('Abra o editor pelo painel LuRo para gerar o estoque.', true);
    return;
  }
  try {
    const resposta = await fetch('/api/v1/warehouse/estoque-exemplo', {
      method: 'POST',
      headers: { Authorization: `Bearer ${estado.tokenPainel}` },
    });
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
    const totais = await resposta.json();
    await carregarEstoque();
    avisar(totais.motivo ? `Estoque não gerado: ${totais.motivo}.` : `Estoque gerado: ${totais.criadas} cargas, ${totais.reservadas} reservadas para agendamentos.`);
  } catch (erro) {
    avisar(`Não foi possível gerar o estoque: ${erro.message}`, true);
  }
}

window.addEventListener('message', async (evento) => {
  if (evento.origin !== window.location.origin || evento.data?.tipo !== 'luro:token') return;
  estado.tokenPainel = evento.data.token;
  estado.papel = evento.data.papel ?? null;
  aplicarPapel();
  await carregarLayoutDoBanco();
  await carregarEstoque();
  if (evento.data.desenhar && estado.papel === 'ADMIN' && !estado.desenhando) alternarDesenho(true); // Aberto por "Editar layout".
});

function carregarInicial() {
  const salvo = localStorage.getItem(STORAGE_KEY);
  if (!salvo) return;
  try {
    estado.layout = parseLayout(salvo);
    enquadrar();
  } catch {
    avisar('O layout salvo neste navegador está inválido e foi ignorado.', true);
  }
}

function ligarEventos() {
  canvas.addEventListener('pointerdown', aoPressionar);
  canvas.addEventListener('pointermove', aoMover);
  canvas.addEventListener('pointerup', aoSoltar);
  canvas.addEventListener('pointercancel', aoSoltar);
  canvas.addEventListener('wheel', aoRolar, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerleave', () => { estado.cursor = null; estado.hover = null; canvas.style.cursor = 'default'; agendarDesenho(); });
  window.addEventListener('keydown', aoTeclar);
  window.addEventListener('keyup', aoTeclar);
  window.addEventListener('resize', ajustarCanvas);

  document.querySelectorAll('.filtro').forEach((b) => {
    b.addEventListener('click', () => {
      estado.filtro = b.dataset.filtro;
      document.querySelectorAll('.filtro').forEach((x) => {
        x.classList.toggle('ativa', x === b);
        x.setAttribute('aria-pressed', String(x === b));
      });
      atualizarTudo();
    });
  });
  new ResizeObserver(() => ajustarCanvas()).observe(canvas);
  $('buscaCarga').addEventListener('input', renderBusca);
  $('relatorio').addEventListener('click', exportarRelatorio);
  $('resultadoBusca').addEventListener('click', (e) => {
    const botao = e.target.closest('button[data-endereco]');
    if (!botao) return;
    estado.selecao = { tipo: 'carga', id: botao.dataset.endereco };
    atualizarTudo();
  });
  $('desenhar').addEventListener('click', () => alternarDesenho(true));
  $('visualizar').addEventListener('click', () => alternarDesenho(false));
  $('criarExemplo').addEventListener('click', criarExemploNoBanco);
  $('salvarLayout').addEventListener('click', salvarLayoutNoBanco);
  $('exportarJson').addEventListener('click', exportarJson);
  $('importarJson').addEventListener('click', () => $('arquivoJson').click());
  $('arquivoJson').addEventListener('change', importarJson);
  $('gerarEstoque').addEventListener('click', gerarEstoqueNoBanco);
  document.querySelectorAll('.ferramenta').forEach((b) => {
    b.addEventListener('click', () => definirFerramenta(b.dataset.ferramenta));
  });
  document.querySelectorAll('.modo[data-modo]').forEach((b) => {
    b.addEventListener('click', () => alternarModo(b.dataset.modo));
  });

  const painel = $('propriedades');
  painel.addEventListener('change', (e) => {
    const campo = e.target.dataset.campo;
    if (campo) atualizarCampo(campo, e.target.value);
  });
  painel.addEventListener('click', (e) => {
    const botao = e.target.closest('button[data-acao]');
    if (!botao) return;
    const acao = botao.dataset.acao;
    if (acao === 'girar') girarSelecionada(Number(botao.dataset.graus));
    if (acao === 'excluir') excluirSelecionado();
    if (acao === 'ver-carga') estado.selecao = { tipo: 'carga', id: botao.dataset.id };
    if (acao === 'ver-carga') atualizarTudo();
  });
}

carregarInicial();
ligarEventos();
ajustarCanvas();
definirFerramenta('selecionar');
atualizarTudo();

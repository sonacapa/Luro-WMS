// Cena 3D do armazém: prateleiras em corredores, com a carga como blocos na cor da situação.
// As medidas são de desenho, não de escala real: o corredor é encurtado para caber inteiro e dar para ler.
import {
  Box3, BufferAttribute, BufferGeometry, BoxGeometry, Color, DoubleSide, Group, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial,
  PerspectiveCamera, PlaneGeometry, Raycaster, Scene, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { POSICOES_POR_VAO, SITUACOES, situacaoDe } from '../../utils/mapa.js';

const COMPRIMENTO = 46;
const PROFUNDIDADE = 1.15;
const RUA = 4.4;
const ENTRE = 0.35;
const NIVEL = 0.68;
const VAO_MAX = 1.7;
const CARGA_ALTURA = 0.76;
const FOV = 23.5;
const APAGADA = 0.1;
// Câmera inicial: de frente para o corredor 1, um pouco à esquerda e do alto.
const DIRECAO = new Vector3(-0.36, 0.78, 0.72).normalize();
const MARGEM = 0.95;

const MARCA = '#d3261b'; // Carga escolhida (grossa) e o resto do lote dela (fina).
const PISO = '#f1f0f5';
const RUA_COR = '#e7e6ed';
const RUA_ATUAL = '#e0daf0';
const FRENTE = '#8f89a8';
const FUNDO = '#c6c2d4';

// Caixa com três tons fixos (frente, topo e lado): dá volume sem depender de luz.
function caixa(situacao) {
  const g = new BoxGeometry(1, 1, 1);
  const { cor, topo, lado } = SITUACOES[situacao];
  const cores = [lado, lado, topo, lado, cor, lado].map((c) => new Color(c)); // +x −x +y −y +z −z
  const dados = new Float32Array(24 * 3);
  cores.forEach((c, face) => { for (let v = 0; v < 4; v += 1) c.toArray(dados, (face * 4 + v) * 3); });
  g.setAttribute('color', new BufferAttribute(dados, 3));
  return g;
}

function linhas(pontos, cor) {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pontos), 3));
  return new LineSegments(g, new LineBasicMaterial({ color: cor }));
}

function plano(x0, x1, z0, z1, y, cor) {
  const g = new PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2);
  const m = new Mesh(g, new MeshBasicMaterial({ color: cor, side: DoubleSide }));
  m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
  return m;
}

export function criarCena(caixaDom, { aoEscolher, aoEscolherCorredor, aoDesenhar }) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  caixaDom.appendChild(renderer.domElement);
  const cena = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 1, 2000);
  const controles = new OrbitControls(camera, renderer.domElement);
  controles.maxPolarAngle = Math.PI / 2.15;
  controles.minDistance = 8;
  controles.maxDistance = 160;
  controles.zoomToCursor = true;
  let conteudo = new Group();
  let cargas = [];
  let limites = null;
  let rotulos = [];
  let lugares = new Map();
  let blocos = []; // Caixa de cada corredor, para escolher também o que está vazio.
  let marca = null;
  let quadro = 0;
  let mexeu = false;
  let sobre = null; // Carga embaixo do mouse: { slot, malha, ponta }.

  function desenhar() {
    quadro = 0;
    renderer.render(cena, camera);
    const { width, height } = renderer.domElement.getBoundingClientRect();
    const naTela = (v) => { const p = v.clone().project(camera); return { x: ((p.x + 1) / 2) * width, y: ((1 - p.y) / 2) * height }; };
    // Com muitos corredores em tela pequena, os nomes que cairiam um em cima do outro não aparecem. O destacado sempre aparece.
    const visiveis = [];
    for (const r of rotulos.map((x) => ({ ...x, ...naTela(x.ponto) })).sort((a, b) => b.atual - a.atual)) {
      if (visiveis.every((v) => Math.abs(v.y - r.y) >= 15)) visiveis.push(r);
    }
    aoDesenhar({ rotulos: visiveis, marca: marca && naTela(marca), sobre: sobre && { ...naTela(sobre.ponta), slot: sobre.slot }, mexeu });
  }
  const pedir = () => { if (!quadro) quadro = requestAnimationFrame(desenhar); };
  // Só conta como mexer quando a câmera muda pela mão da pessoa. Um clique simples não conta.
  let usando = false;
  controles.addEventListener('start', () => { usando = true; });
  controles.addEventListener('end', () => { usando = false; });
  controles.addEventListener('change', () => { if (usando) mexeu = true; pedir(); });
  // No toque, o zoom no ponto dos dedos se perde quando a página está rolada: com o dedo, o zoom é no centro.
  const doDedo = (e) => { controles.zoomToCursor = e.pointerType !== 'touch'; };
  caixaDom.addEventListener('pointerdown', doDedo, true);
  renderer.domElement.addEventListener('webglcontextrestored', pedir);

  // Espaço em pixels que o nome do corredor ocupa à esquerda do ponto dele.
  const larguraDoNome = (nome) => Math.min(nome.length * 7.6 + 18, caixaDom.clientWidth * 0.4);

  // Menor distância em que tudo cabe, com o conjunto no centro, para a direção de câmera dada.
  function enquadrar(direcao = DIRECAO) {
    if (!limites) return;
    const { x0, x1, z0, z1, topo } = limites;
    const cantos = [x0, x1].flatMap((x) => [z0, z1].flatMap((z) => [0, topo].map((y) => new Vector3(x, y, z))));
    const direita = new Vector3(0, 1, 0).cross(direcao).normalize();
    const cima = direcao.clone().cross(direita);
    const alvo = new Vector3((x0 + x1) / 2, topo / 2, (z0 + z1) / 2);
    const ty = Math.tan((FOV * Math.PI) / 360) * MARGEM;
    const tx = ty * camera.aspect;
    let distancia = 10;
    for (let i = 0; i < 12; i += 1) {
      const v = cantos.map((c) => { const d = c.clone().sub(alvo); return [d.dot(direita), d.dot(cima), d.dot(direcao)]; });
      // O nome tem tamanho fixo na tela: quanto mais longe a câmera, mais lugar ele toma no desenho.
      for (const r of rotulos) {
        const d = r.ponto.clone().sub(alvo);
        const z = d.dot(direcao);
        v.push([d.dot(direita) - (larguraDoNome(r.nome) * 2 * (distancia - z) * Math.tan((FOV * Math.PI) / 360)) / caixaDom.clientHeight, d.dot(cima), z]);
      }
      distancia = Math.max(...v.map(([x, y, z]) => z + Math.max(Math.abs(x) / tx, Math.abs(y) / ty)));
      const meio = (k) => { const t = v.map((p) => p[k] / (distancia - p[2])); return (Math.min(...t) + Math.max(...t)) / 2; };
      alvo.addScaledVector(direita, meio(0) * distancia).addScaledVector(cima, meio(1) * distancia);
    }
    controles.maxDistance = Math.max(160, distancia * 1.6);
    controles.target.copy(alvo);
    camera.position.copy(alvo).addScaledVector(direcao, distancia);
    controles.update();
    mexeu = false; // Quem moveu a câmera foi o sistema, mesmo que o dedo ainda esteja na tela.
    pedir();
  }

  function ajustar() {
    const { clientWidth: w, clientHeight: h } = caixaDom;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (mexeu) pedir(); else enquadrar();
  }
  const observador = new ResizeObserver(ajustar);
  observador.observe(caixaDom);

  function limpar() {
    cena.remove(conteudo);
    conteudo.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  }

  // `nivel` nulo mostra todos os andares. `atual` é o corredor em destaque, ou a lista deles.
  function montar(corredores, { nivel, atual }) {
    const destacados = [atual].flat();
    limpar();
    conteudo = new Group(); cargas = []; rotulos = []; lugares = new Map(); blocos = []; marca = null; sobre = null;
    const maior = Math.max(1, ...corredores.flatMap((c) => c.lados.map((l) => l.posicoes)));
    const vao = Math.min(VAO_MAX, COMPRIMENTO / maior);
    const porSituacao = { avariada: [], retida: [], agendada: [], dta: [], ocupada: [] };
    const frente = []; const fundo = []; const ruas = [];
    let z = 0; let topo = 0;
    corredores.forEach((c) => {
      const inicio = z;
      c.lados.forEach((lado, n) => {
        // z cresce para longe de quem olha; no three, longe é −z.
        const [perto, longe] = [-z, -(z + PROFUNDIDADE)];
        const comprimento = lado.posicoes * vao;
        const alto = lado.niveis * NIVEL;
        topo = Math.max(topo, alto);
        for (let i = 0; i <= lado.posicoes; i += POSICOES_POR_VAO) { const x = i * vao; frente.push(x, 0, perto, x, alto + 0.08, perto); fundo.push(x, 0, longe, x, alto, longe); }
        if (lado.posicoes % POSICOES_POR_VAO) { frente.push(comprimento, 0, perto, comprimento, alto + 0.08, perto); fundo.push(comprimento, 0, longe, comprimento, alto, longe); }
        for (let l = 0; l <= lado.niveis; l += 1) { frente.push(0, l * NIVEL, perto, comprimento, l * NIVEL, perto); if (l) fundo.push(0, l * NIVEL, longe, comprimento, l * NIVEL, longe); }
        const folga = Math.min(0.09, vao * 0.1);
        // Uma carga por posição, encostada na vizinha do mesmo vão e afastada do montante.
        for (const s of lado.celulas.values()) {
          const desvio = (s.posicao % POSICOES_POR_VAO === 1 ? 1 : -1) * folga * 0.5;
          const centro = new Vector3((s.posicao - 0.5) * vao + desvio, (s.nivel - 1) * NIVEL + 0.04 + (NIVEL * CARGA_ALTURA) / 2, (perto + longe) / 2);
          const medida = new Vector3(vao - folga * 2, NIVEL * CARGA_ALTURA, PROFUNDIDADE - 0.16);
          lugares.set(s.endereco, { centro, medida });
          const situacao = situacaoDe(s);
          if (situacao !== 'livre' && (!nivel || s.nivel === nivel)) porSituacao[situacao].push({ slot: s, centro, medida });
        }
        z += PROFUNDIDADE;
        const temPar = n % 2 === 0;
        if (temPar) { ruas.push(plano(0, comprimento, -(z + RUA - 0.35), -(z + 0.35), 0.01, destacados.includes(c.codigo) ? RUA_ATUAL : RUA_COR)); z += RUA; }
        else if (n < c.lados.length - 1) z += ENTRE;
      });
      rotulos.push({ codigo: c.codigo, nome: c.nome, atual: destacados.includes(c.codigo), ponto: new Vector3(-0.7, 0, -(inicio + PROFUNDIDADE + RUA / 2)) });
      blocos.push({ codigo: c.codigo, caixa: new Box3(new Vector3(0, 0, -z), new Vector3(Math.max(...c.lados.map((l) => l.posicoes)) * vao, Math.max(...c.lados.map((l) => l.niveis)) * NIVEL, -inicio)) });
      z += ENTRE;
    });
    const antes = JSON.stringify(limites);
    const largura = maior * vao;
    limites = { x0: -1.4, x1: largura + 0.4, z0: -z, z1: 0.4, topo: topo + 1 };
    conteudo.add(plano(-1.4, largura + 1.4, -z - 0.8, 1.4, 0, PISO), ...ruas, linhas(fundo, FUNDO), linhas(frente, FRENTE));
    const matriz = new Matrix4();
    for (const [situacao, itens] of Object.entries(porSituacao)) {
      if (itens.length === 0) continue;
      const malha = new InstancedMesh(caixa(situacao), new MeshBasicMaterial({ vertexColors: true }), itens.length);
      itens.forEach(({ centro, medida }, i) => malha.setMatrixAt(i, matriz.makeScale(medida.x, medida.y, medida.z).setPosition(centro)));
      malha.userData = { situacao, itens };
      malha.computeBoundingSphere();
      cargas.push(malha);
      conteudo.add(malha);
    }
    cena.add(conteudo);
    // Só o destaque mudou: a câmera fica onde a pessoa deixou.
    if (mexeu && antes === JSON.stringify(limites)) { pedir(); return; }
    mexeu = false;
    enquadrar();
  }

  function filtrar(filtro) {
    for (const m of cargas) {
      const apagar = Boolean(filtro) && m.userData.situacao !== filtro;
      m.material.transparent = apagar;
      m.material.opacity = apagar ? APAGADA : 1;
      m.material.depthWrite = !apagar;
      m.material.needsUpdate = true;
    }
    pedir();
  }

  // Contorno nas 12 arestas da carga, um pouco para fora: aparece de qualquer lado que a pessoa olhe. Linha simples some de longe.
  function moldura({ centro: c, medida: m }, cor, e) {
    const meio = [m.x / 2 + 0.04, m.y / 2 + 0.05, m.z / 2 + 0.12];
    const malha = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: cor }), 12);
    const matriz = new Matrix4();
    let n = 0;
    for (let eixo = 0; eixo < 3; eixo += 1) {
      const [a, b] = [0, 1, 2].filter((k) => k !== eixo);
      for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
        const tamanho = [e, e, e];
        const lugar = [0, 0, 0];
        tamanho[eixo] = meio[eixo] * 2 + e;
        lugar[a] = sa * meio[a];
        lugar[b] = sb * meio[b];
        malha.setMatrixAt(n, matriz.makeScale(...tamanho).setPosition(c.x + lugar[0], c.y + lugar[1], c.z + lugar[2]));
        n += 1;
      }
    }
    malha.computeBoundingSphere();
    return { malha, ponta: new Vector3(c.x, c.y + meio[1] + e / 2, c.z) };
  }
  const tirar = (m) => { conteudo.remove(m); m.geometry.dispose(); m.material.dispose(); m.dispose(); };
  // As outras posições do mesmo lote, com a mesma cor da escolhida, mais fina.
  let doLote = [];
  function marcarLote(enderecos) {
    doLote.forEach(tirar);
    doLote = enderecos.map((e) => lugares.get(e)).filter(Boolean).map((l) => moldura(l, MARCA, 0.035).malha);
    if (doLote.length > 0) conteudo.add(...doLote);
    pedir();
  }

  let contorno = null;
  let fixa; // Endereço da posição escolhida.
  // `levar`: a câmera vai até a posição, se ela estiver fora da vista.
  function marcar(endereco, levar) {
    if (contorno) { tirar(contorno); contorno = null; }
    fixa = endereco;
    if (sobre?.slot.endereco === endereco) limparSobre();
    const lugar = lugares.get(endereco);
    marca = null;
    if (lugar) {
      const { centro: c } = lugar;
      const feita = moldura(lugar, MARCA, 0.1);
      contorno = feita.malha;
      conteudo.add(contorno);
      marca = feita.ponta;
      // Fora da vista (a pessoa deu zoom em outro lugar): a câmera vai até ela, na mesma direção e distância.
      const p = marca.clone().project(camera);
      if (levar && mexeu && (Math.abs(p.x) > 0.94 || Math.abs(p.y) > 0.94)) {
        const d = c.clone().sub(controles.target);
        controles.target.add(d); camera.position.add(d); controles.update();
      }
    }
    pedir();
  }

  const raio = new Raycaster();
  // A mesma conta serve para o mouse por cima e para o clique: o que aparece contornado é o que será escolhido.
  function naMira(x, y) {
    const r = renderer.domElement.getBoundingClientRect();
    raio.setFromCamera(new Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), camera);
    const [achou] = raio.intersectObjects(cargas.filter((m) => !m.material.transparent), false);
    return achou ? achou.object.userData.itens[achou.instanceId] : null;
  }

  // Mouse por cima: contorno fino e a etiqueta, bem discretos. No toque não existe.
  let mouse = null;
  let olhar = 0;
  function limparSobre() {
    if (!sobre) return;
    tirar(sobre.malha);
    sobre = null;
    renderer.domElement.style.cursor = '';
    pedir();
  }
  function olharMira() {
    olhar = 0;
    const item = mouse && naMira(...mouse);
    if (!item || item.slot.endereco === fixa) { limparSobre(); renderer.domElement.style.cursor = item ? 'pointer' : ''; return; }
    if (sobre?.slot.endereco === item.slot.endereco) return;
    limparSobre();
    sobre = { slot: item.slot, ...moldura(item, '#6f64a0', 0.05) };
    conteudo.add(sobre.malha);
    renderer.domElement.style.cursor = 'pointer';
    pedir();
  }
  const pedirMira = () => { if (!olhar) olhar = requestAnimationFrame(olharMira); };
  function passou(e) {
    if (aoEscolherCorredor || e.pointerType !== 'mouse') return;
    mouse = e.buttons ? null : [e.clientX, e.clientY]; // Girando o mapa, nada é destacado.
    pedirMira();
  }
  function saiu() { mouse = null; pedirMira(); }
  controles.addEventListener('change', () => { if (mouse) pedirMira(); }); // Com o zoom, muda o que está embaixo do mouse.

  // Toque sem arrastar escolhe a carga.
  let desceu = null;
  function abaixou(e) { desceu = [e.clientX, e.clientY]; }
  function soltou(e) {
    if (!desceu || Math.hypot(e.clientX - desceu[0], e.clientY - desceu[1]) > 6) return;
    const achou = naMira(e.clientX, e.clientY);
    if (aoEscolherCorredor) {
      // A carga que a pessoa vê vale mais que a caixa de um corredor vazio na frente dela.
      if (achou) { aoEscolherCorredor(achou.slot.rua); return; }
      const perto = blocos.map((b) => ({ codigo: b.codigo, d: raio.ray.intersectBox(b.caixa, new Vector3())?.distanceTo(camera.position) })).filter((b) => b.d !== undefined).sort((a, b) => a.d - b.d)[0];
      if (perto) aoEscolherCorredor(perto.codigo);
      return;
    }
    aoEscolher(achou?.slot ?? null);
  }
  renderer.domElement.addEventListener('pointerdown', abaixou);
  renderer.domElement.addEventListener('pointerup', soltou);
  renderer.domElement.addEventListener('pointermove', passou);
  renderer.domElement.addEventListener('pointerleave', saiu);

  return {
    montar, filtrar, marcar, marcarLote, enquadrar: () => { mexeu = false; enquadrar(); },
    descartar() {
      cancelAnimationFrame(quadro); cancelAnimationFrame(olhar);
      caixaDom.removeEventListener('pointerdown', doDedo, true);
      observador.disconnect(); limpar(); controles.dispose(); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
    },
  };
}

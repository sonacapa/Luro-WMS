// vista3d.js: vista 3D do layout com three.js (vendorizado em vendor/three, licença MIT).
// Só mostra e seleciona. A edição continua no plano 2D.
// Prateleiras são desenhadas com malhas instanciadas (uma por tipo de peça), para caber em milhares de posições.
import * as THREE from '../vendor/three/three.module.js';
import { cenaCarga, cenaPrateleira, cenaRua } from './cena3d.js';
import { cargaDaPosicao, casaFiltro, corDaCargaNoFiltro, corDaSituacao, corDoFiltro } from './estoque.js';

const NOME_FILTRO = { agendada: 'Agendada', retida: 'Retida', dta: 'DTA', nacional: 'Nacional', livre: 'Livre' };
import { rotatePoint, shelfCenter } from './geo.js';

const COR = {
  fundo: 0xffffff,
  grade: 0xe5e7eb,
  montante: 0x8f89a8,
  viga: 0xb4aec8,
  sapata: 0x7a7494,
  prateleiraSelecionada: 0xf59e0b,
  rua: 0xefedf5,
  ruaSelecionada: 0xfcd34d,
};
const DISTANCIA_MIN = 4;
const DISTANCIA_MAX = 600;
// Sobra um pouco de borda em volta do armazém.
const MARGEM_ENQUADRE = 0.94;
const LIMITE_INCLINACAO = { min: 0.08, max: 1.5 };
const ARRASTE_CLIQUE_PX = 5;
const GIRO_SOZINHO_RAD_S = 0.08;
const ESPERA_GIRO_MS = 8000;
const EIXO_Y = new THREE.Vector3(0, 1, 0);

function criarRotulo(texto, { corFundo = 'rgba(255,255,255,0.9)' } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const g = canvas.getContext('2d');
  g.fillStyle = corFundo;
  g.beginPath();
  g.roundRect(4, 14, 248, 68, 16);
  g.fill();
  g.fillStyle = '#26233f';
  g.font = '700 40px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(texto, 128, 48);
  const textura = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: textura, transparent: true, depthTest: false, depthWrite: false }));
  sprite.renderOrder = 10;
  return { sprite, textura };
}

export function criarVista3D(container, { aoSelecionar }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(COR.fundo, 1);
  container.appendChild(renderer.domElement);

  const cena = new THREE.Scene();
  cena.background = new THREE.Color(COR.fundo);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 4000);

  cena.add(new THREE.HemisphereLight(0xffffff, 0xe6e3f0, 2.1));
  const sol = new THREE.DirectionalLight(0xffffff, 1.6);
  sol.position.set(40, 80, 30);
  sol.castShadow = true;
  sol.shadow.mapSize.set(1024, 1024);
  Object.assign(sol.shadow.camera, { left: -200, right: 200, top: 200, bottom: -200, near: 1, far: 400 });
  cena.add(sol);

  // Piso só recebe sombra: o fundo continua branco.
  const piso = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.ShadowMaterial({ opacity: 0.12 }));
  piso.rotation.x = -Math.PI / 2;
  piso.receiveShadow = true;
  cena.add(piso);

  const conteudo = new THREE.Group();
  cena.add(conteudo);

  const aviso = document.createElement('div');
  aviso.className = 'filtro3d';
  aviso.hidden = true;
  container.appendChild(aviso);

  const materiais = {
    montante: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }),
    viga: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45 }),
    sapata: new THREE.MeshStandardMaterial({ color: COR.sapata, roughness: 0.8 }),
    carga: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }),
    marcador: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, emissive: 0x111111 }),
    rua: new THREE.MeshStandardMaterial({ color: COR.rua, roughness: 1 }),
    ruaSel: new THREE.MeshStandardMaterial({ color: COR.ruaSelecionada, roughness: 1, emissive: 0xf59e0b, emissiveIntensity: 0.25 }),
  };
  const CAIXA_UNITARIA = new THREE.BoxGeometry(1, 1, 1);
  const CILINDRO_UNITARIO = new THREE.CylinderGeometry(0.5, 0.5, 1, 18);
  const EIXO_Z = new THREE.Vector3(0, 0, 1);
  const cor = new THREE.Color();

  // Órbita: estado da câmera.
  const orbita = {
    alvo: new THREE.Vector3(0, 0, 0),
    alvoDestino: null,
    distancia: 80,
    distanciaDestino: null,
    theta: 0.42,
    phi: 0.98,
    velTheta: 0,
    velPhi: 0,
    ultimaInteracao: 0,
  };

  let ativa = false;
  let ultimoQuadro = 0;
  let rotulos = [];
  let arrastando = null;

  function limparConteudo() {
    for (const obj of conteudo.children) {
      obj.traverse((item) => {
        if (item.isInstancedMesh) item.dispose();
      });
    }
    conteudo.clear();
    for (const r of rotulos) {
      r.textura.dispose();
      r.sprite.material.dispose();
    }
    rotulos = [];
  }

  // Uma malha instanciada por tipo de peça. Cada instância guarda a prateleira a que pertence, para o clique.
  function malhaInstanciada(pecas, material, tipoSelecao, geometria = CAIXA_UNITARIA, comSombra = false) {
    const malha = new THREE.InstancedMesh(geometria, material, pecas.length);
    malha.castShadow = comSombra;
    malha.receiveShadow = true;
    const posicao = new THREE.Vector3();
    const escala = new THREE.Vector3();
    const quaternio = new THREE.Quaternion();
    const matriz = new THREE.Matrix4();
    const ids = [];
    pecas.forEach((peca, i) => {
      posicao.set(peca.x, peca.y, -peca.z);
      escala.set(peca.largura, peca.altura, peca.profundidade);
      quaternio.setFromAxisAngle(EIXO_Y, (peca.rotacao * Math.PI) / 180);
      if (peca.eixo === 'x') quaternio.multiply(new THREE.Quaternion().setFromAxisAngle(EIXO_Z, Math.PI / 2));
      matriz.compose(posicao, quaternio, escala);
      malha.setMatrixAt(i, matriz);
      malha.setColorAt(i, cor.setHex(peca.selecionada ? COR.prateleiraSelecionada : peca.corBase));
      ids.push(peca.idSelecao);
    });
    malha.instanceMatrix.needsUpdate = true;
    if (malha.instanceColor) malha.instanceColor.needsUpdate = true;
    malha.userData = { tipo: tipoSelecao, ids };
    return malha;
  }

  function adicionarPrateleiras(prateleiras, selecao, ruas, indiceEstoque, filtro) {
    let destacadas = 0;
    const pecas = { montante: [], viga: [], sapata: [], caixa: [], cilindro: [], marcador: [] };
    for (const shelf of prateleiras) {
      const selecionada = selecao?.tipo === 'prateleira' && selecao.id === shelf.id;
      const partes = cenaPrateleira(shelf);
      for (const parte of partes) {
        if (!pecas[parte.parte]) continue;
        const corBase = { montante: COR.montante, viga: COR.viga, sapata: COR.sapata }[parte.parte];
        pecas[parte.parte].push({ ...parte, idSelecao: shelf.id, selecionada, corBase });
      }
      if (indiceEstoque) {
        const rua = ruas.find((r) => r.id === shelf.ruaId);
        for (let nivel = 1; nivel <= shelf.niveis; nivel += 1) {
          for (let posicao = 1; posicao <= shelf.posicoes; posicao += 1) {
            const carga = cargaDaPosicao(shelf, rua, nivel, posicao, indiceEstoque);
            if (!carga) continue;
            const casa = filtro !== 'todas' && casaFiltro(carga, filtro);
            if (casa) destacadas += 1;
            // A forma é a da embalagem e a cor é a da situação (do filtro, quando há um); a que não bate fica mais clara.
            const partes = cenaCarga(shelf, nivel, posicao, carga.embalagem);
            for (const parte of partes) {
              const grupo = parte.tipo === 'caixa' ? pecas.caixa : pecas.cilindro;
              const cor = corDaCargaNoFiltro(casa ? corDoFiltro(filtro) : corDaSituacao(carga), carga, filtro);
              grupo.push({ ...parte, idSelecao: carga.endereco, selecionada: false,
                corBase: Number.parseInt(cor.slice(1), 16) });
            }
            // Sinal discreto: marcador na cor do filtro logo acima da carga que bate.
            if (casa) {
              const topo = Math.max(...partes.map((p) => p.y + p.altura / 2));
              pecas.marcador.push({ tipo: 'caixa', eixo: 'y', x: partes[0].x, y: topo + 0.14, z: partes[0].z,
                largura: 0.34, altura: 0.12, profundidade: 0.34, rotacao: shelf.rotacao,
                idSelecao: carga.endereco, selecionada: false,
                corBase: Number.parseInt(corDoFiltro(filtro).slice(1), 16) });
            }
          }
        }
      }
      const [cx, cz] = shelfCenter(shelf);
      const rotulo = criarRotulo(shelf.nome, selecionada ? { corFundo: '#fde68a' } : {});
      rotulo.sprite.scale.set(2.6, 1, 1);
      rotulo.sprite.position.set(cx, shelf.niveis * shelf.alturaNivel + 0.6, -cz);
      rotulos.push(rotulo);
      conteudo.add(rotulo.sprite);
    }
    conteudo.add(malhaInstanciada(pecas.montante, materiais.montante, 'prateleira'));
    conteudo.add(malhaInstanciada(pecas.viga, materiais.viga, 'prateleira'));
    conteudo.add(malhaInstanciada(pecas.sapata, materiais.sapata, 'prateleira'));
    conteudo.add(malhaInstanciada(pecas.caixa, materiais.carga, 'carga', CAIXA_UNITARIA, true));
    conteudo.add(malhaInstanciada(pecas.cilindro, materiais.carga, 'carga', CILINDRO_UNITARIO, true));
    conteudo.add(malhaInstanciada(pecas.marcador, materiais.marcador, 'carga', CAIXA_UNITARIA, false));
    return destacadas;
  }

  function adicionarRua(rua, selecionada) {
    const dados = cenaRua(rua);
    const piso2 = new THREE.Mesh(
      new THREE.BoxGeometry(dados.comprimento, 0.04, dados.largura),
      selecionada ? materiais.ruaSel : materiais.rua,
    );
    piso2.position.set(dados.x, -0.02, -dados.z);
    piso2.rotation.y = (dados.rotacao * Math.PI) / 180;
    piso2.receiveShadow = true;
    piso2.userData = { tipo: 'rua', id: rua.id };
    conteudo.add(piso2);
    const rotulo = criarRotulo(rua.nome, selecionada ? { corFundo: '#fde68a' } : {});
    rotulo.sprite.scale.set(3.2, 1.2, 1);
    rotulo.sprite.position.set(dados.x, 0.6, -dados.z);
    rotulos.push(rotulo);
    conteudo.add(rotulo.sprite);
  }

  // Aviso discreto no canto: qual filtro está ativo e quantas posições ele destaca.
  function atualizarAviso(filtro, destacadas) {
    aviso.hidden = filtro === 'todas';
    if (filtro === 'livre') aviso.textContent = 'Filtro: Livre · posições sem palete';
    else aviso.textContent = `Filtro: ${NOME_FILTRO[filtro] ?? filtro} · ${destacadas} posições`;
  }

  function atualizar(layout, selecao, indiceEstoque = null, filtro = 'todas') {
    limparConteudo();
    for (const rua of layout.ruas) {
      adicionarRua(rua, selecao?.tipo === 'rua' && selecao.id === rua.id);
    }
    const destacadas = adicionarPrateleiras(layout.prateleiras, selecao, layout.ruas, indiceEstoque, filtro);
    atualizarAviso(filtro, destacadas);
    // Os dados mudaram: pede um quadro novo, senão a cena só volta a desenhar com o movimento da câmera.
    agendarQuadro();
  }

  // Pontos dos cantos do armazém (chão e topo), já com o giro de cada prateleira.
  function cantosDoLayout(layout) {
    const pontos = [];
    for (const r of layout.ruas) pontos.push([r.x1, 0, r.y1], [r.x2, 0, r.y2]);
    for (const p of layout.prateleiras) {
      const comprimento = p.larguraPosicao * p.posicoes;
      const topo = p.niveis * p.alturaNivel;
      for (const [lx, ly] of [[0, 0], [comprimento, 0], [comprimento, p.profundidade], [0, p.profundidade]]) {
        const [dx, dy] = rotatePoint(lx, ly, p.rotacao);
        pontos.push([p.x + dx, 0, p.y + dy], [p.x + dx, topo, p.y + dy]);
      }
    }
    return pontos.map(([x, y, z]) => new THREE.Vector3(x, y, -z));
  }

  // Põe o armazém inteiro na tela, centralizado e o maior possível, no ângulo atual da câmera.
  function enquadrar(layout, { suave = true } = {}) {
    const pontos = cantosDoLayout(layout);
    if (pontos.length === 0) return;
    const direcao = new THREE.Vector3(Math.sin(orbita.phi) * Math.sin(orbita.theta), Math.cos(orbita.phi), Math.sin(orbita.phi) * Math.cos(orbita.theta));
    const direita = new THREE.Vector3().crossVectors(EIXO_Y, direcao).normalize();
    const cima = new THREE.Vector3().crossVectors(direcao, direita);
    const alvo = new THREE.Box3().setFromPoints(pontos).getCenter(new THREE.Vector3());
    const tanY = Math.tan((camera.fov * Math.PI) / 360) * MARGEM_ENQUADRE;
    const tanX = tanY * camera.aspect;
    let distancia = DISTANCIA_MIN;
    // A perspectiva desloca o centro: poucas passadas bastam para acertar alvo e distância juntos.
    for (let volta = 0; volta < 6; volta += 1) {
      const v = pontos.map((p) => { const d = p.clone().sub(alvo); return { x: d.dot(direita), y: d.dot(cima), z: d.dot(direcao) }; });
      distancia = Math.max(...v.map((p) => p.z + Math.max(Math.abs(p.x) / tanX, Math.abs(p.y) / tanY)));
      const naTela = v.map((p) => [p.x / (distancia - p.z), p.y / (distancia - p.z)]);
      const meio = (i) => (Math.min(...naTela.map((p) => p[i])) + Math.max(...naTela.map((p) => p[i]))) / 2;
      alvo.addScaledVector(direita, meio(0) * distancia).addScaledVector(cima, meio(1) * distancia);
    }
    distancia = Math.min(DISTANCIA_MAX, Math.max(DISTANCIA_MIN, distancia));
    if (suave) {
      orbita.alvoDestino = alvo;
      orbita.distanciaDestino = distancia;
    } else {
      orbita.alvo.copy(alvo);
      orbita.distancia = distancia;
    }
    agendarQuadro();
  }

  function dimensionar() {
    const largura = container.clientWidth || 1;
    const altura = container.clientHeight || 1;
    renderer.setSize(largura, altura, false);
    camera.aspect = largura / altura;
    camera.updateProjectionMatrix();
    agendarQuadro();
  }

  function posicionarCamera() {
    const sinPhi = Math.sin(orbita.phi);
    camera.position.set(
      orbita.alvo.x + orbita.distancia * sinPhi * Math.sin(orbita.theta),
      orbita.alvo.y + orbita.distancia * Math.cos(orbita.phi),
      orbita.alvo.z + orbita.distancia * sinPhi * Math.cos(orbita.theta),
    );
    camera.lookAt(orbita.alvo);
  }

  function animar(agora) {
    if (!ativa) {
      loopAtivo = false;
      return;
    }
    const dt = ultimoQuadro ? Math.min(0.05, (agora - ultimoQuadro) / 1000) : 0.016;
    ultimoQuadro = agora;

    // Inércia do giro, que vai perdendo força.
    orbita.theta += orbita.velTheta;
    orbita.phi = Math.min(LIMITE_INCLINACAO.max, Math.max(LIMITE_INCLINACAO.min, orbita.phi + orbita.velPhi));
    orbita.velTheta *= 0.9;
    orbita.velPhi *= 0.9;

    // Giro lento quando ninguém mexe: deixa a cena viva.
    if (!arrastando && agora - orbita.ultimaInteracao > ESPERA_GIRO_MS) {
      orbita.theta += GIRO_SOZINHO_RAD_S * dt;
    }

    // Transições suaves para "enquadrar".
    if (orbita.alvoDestino) {
      orbita.alvo.lerp(orbita.alvoDestino, 0.12);
      orbita.distancia += (orbita.distanciaDestino - orbita.distancia) * 0.12;
      if (orbita.alvo.distanceTo(orbita.alvoDestino) < 0.01) orbita.alvoDestino = null;
    }

    posicionarCamera();
    renderer.render(cena, camera);

    // Só continua o laço enquanto algo se move. O giro sozinho roda mais devagar (cerca de 20 quadros por segundo).
    const emMovimento = Math.abs(orbita.velTheta) > 1e-4 || Math.abs(orbita.velPhi) > 1e-4
      || !!orbita.alvoDestino || !!arrastando;
    const giroSozinho = !arrastando && agora - orbita.ultimaInteracao > ESPERA_GIRO_MS;
    if (!emMovimento && !giroSozinho) {
      loopAtivo = false;
      return;
    }
    if (giroSozinho && !emMovimento) {
      setTimeout(() => requestAnimationFrame(animar), 45);
    } else {
      requestAnimationFrame(animar);
    }
  }

  let loopAtivo = false;
  function agendarQuadro() {
    if (!ativa || loopAtivo) return;
    loopAtivo = true;
    requestAnimationFrame((t) => animar(t));
  }

  function marcarInteracao() {
    orbita.ultimaInteracao = performance.now();
    orbita.alvoDestino = null;
  }

  const raycaster = new THREE.Raycaster();
  // Caixa azul sobre o que o clique vai pegar (peça, carga ou prateleira inteira).
  const destaque = new THREE.Group();
  const preenchimento = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ color: 0x0ea5e9, transparent: true, opacity: 0.45, depthWrite: false }),
  );
  const contorno = new THREE.Box3Helper(new THREE.Box3(), new THREE.Color(0x0369a1));
  destaque.add(preenchimento, contorno);
  destaque.visible = false;
  cena.add(destaque);

  function acharHit(ponto) {
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((ponto.clientX - rect.left) / rect.width) * 2 - 1,
      -((ponto.clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, camera);
    for (const hit of raycaster.intersectObjects(conteudo.children, true)) {
      const dados = hit.object.userData;
      if (hit.object.isInstancedMesh && dados.tipo) {
        return { hit, alvo: { tipo: dados.tipo, id: dados.ids[hit.instanceId] } };
      }
      if (dados?.tipo) return { hit, alvo: { tipo: dados.tipo, id: dados.id } };
    }
    return null;
  }

  function escolherObjeto(evento) {
    return acharHit(evento)?.alvo ?? null;
  }

  // Caixa que envolve tudo do mesmo alvo: todas as instâncias de mesmo tipo e id.
  function caixaDoAlvo({ hit, alvo }) {
    const caixa = new THREE.Box3();
    if (!hit.object.isInstancedMesh) return caixa.setFromObject(hit.object);
    const matriz = new THREE.Matrix4();
    const mundo = new THREE.Box3();
    conteudo.traverse((item) => {
      if (!item.isInstancedMesh || item.userData.tipo !== alvo.tipo) return;
      if (!item.geometry.boundingBox) item.geometry.computeBoundingBox();
      for (let i = 0; i < item.count; i += 1) {
        if (item.userData.ids[i] !== alvo.id) continue;
        item.getMatrixAt(i, matriz);
        matriz.premultiply(item.matrixWorld);
        mundo.copy(item.geometry.boundingBox).applyMatrix4(matriz);
        caixa.union(mundo);
      }
    });
    return caixa;
  }

  let quadroDestaque = 0;
  let ultimoPonto = null;
  function agendarDestaque(evento) {
    ultimoPonto = { clientX: evento.clientX, clientY: evento.clientY };
    if (quadroDestaque) return;
    quadroDestaque = requestAnimationFrame(() => {
      quadroDestaque = 0;
      atualizarDestaque(ultimoPonto);
    });
  }

  function atualizarDestaque(ponto) {
    const achado = acharHit(ponto);
    renderer.domElement.style.cursor = achado ? 'pointer' : '';
    destaque.visible = Boolean(achado);
    if (!achado) return agendarQuadro();
    const caixa = caixaDoAlvo(achado);
    caixa.getCenter(preenchimento.position);
    caixa.getSize(preenchimento.scale);
    contorno.box.copy(caixa);
    agendarQuadro();
  }

  function aoPressionar(evento) {
    marcarInteracao();
    arrastando = { botao: evento.button, x: evento.clientX, y: evento.clientY, movido: 0 };
    renderer.domElement.setPointerCapture(evento.pointerId);
  }

  function aoMover(evento) {
    if (!arrastando) return agendarDestaque(evento);
    marcarInteracao();
    const dx = evento.clientX - arrastando.x;
    const dy = evento.clientY - arrastando.y;
    arrastando.movido += Math.abs(dx) + Math.abs(dy);
    arrastando.x = evento.clientX;
    arrastando.y = evento.clientY;
    if (arrastando.botao === 2 || evento.shiftKey) {
      // Deslocar: move o alvo no plano do chão, na direção da tela.
      const direita = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0);
      const frente = new THREE.Vector3(-Math.sin(orbita.theta), 0, -Math.cos(orbita.theta));
      const escala = orbita.distancia * 0.0015;
      orbita.alvo.addScaledVector(direita, -dx * escala);
      orbita.alvo.addScaledVector(frente, dy * escala);
    } else {
      // A rotação entra pela inércia em animar().
      orbita.velTheta = -dx * 0.004;
      orbita.velPhi = -dy * 0.004;
    }
    agendarQuadro();
  }

  function aoSoltar(evento) {
    const foiClique = arrastando && arrastando.botao === 0 && arrastando.movido < ARRASTE_CLIQUE_PX;
    arrastando = null;
    if (foiClique) aoSelecionar(escolherObjeto(evento));
    agendarQuadro();
  }

  function aoRolar(evento) {
    evento.preventDefault();
    marcarInteracao();
    orbita.distancia = Math.min(DISTANCIA_MAX, Math.max(DISTANCIA_MIN, orbita.distancia * Math.exp(evento.deltaY * 0.001)));
    agendarQuadro();
  }

  const dom = renderer.domElement;
  dom.addEventListener('pointerdown', aoPressionar);
  dom.addEventListener('pointermove', aoMover);
  dom.addEventListener('pointerup', aoSoltar);
  dom.addEventListener('pointercancel', () => { arrastando = null; });
  dom.addEventListener('wheel', aoRolar, { passive: false });
  dom.addEventListener('contextmenu', (e) => e.preventDefault());
  dom.addEventListener('pointerleave', () => { destaque.visible = false; dom.style.cursor = ''; agendarQuadro(); });

  const observador = new ResizeObserver(dimensionar);
  observador.observe(container);

  return {
    atualizar,
    enquadrar,
    mostrar() {
      ativa = true;
      container.hidden = false;
      dimensionar();
      ultimoQuadro = 0;
      agendarQuadro();
    },
    enquadrarInicial(layout) {
      enquadrar(layout, { suave: false });
    },
    esconder() {
      ativa = false;
      container.hidden = true;
    },
    descartar() {
      ativa = false;
      observador.disconnect();
      limparConteudo();
      CAIXA_UNITARIA.dispose();
      renderer.dispose();
      dom.remove();
    },
  };
}

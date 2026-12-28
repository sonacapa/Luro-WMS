// Onde guardar cada etiqueta. O lote fica junto: a sugestão pensa nas etiquetas que já têm lugar e nas que ainda vão chegar.
// Só entra na conta posição ativa e vazia. O plano é o mesmo para todos: cada etiqueta que espera lugar tem a sua posição, e dois coletores não recebem a mesma.
import { pool } from '../db.js';
import { CODIGO_CURTO_SQL, OCUPA_POSICAO_SQL, REGIMES_ALFANDEGADOS } from './service.js';

// Distância em metros, do ponto de vista de quem anda: ao longo da rua, atravessar para o outro lado, subir um nível, trocar de rua.
const OUTRO_LADO = 10; // A outra quadra da rua só vale a pena quando a do lote não tem vaga a até três posições.
// Subir um nível. Ao armazenar vale o mesmo que andar uma posição, e o lote novo fica compacto em vez de virar uma fileira comprida.
// Ao transferir pesa mais: primeiro a vaga encostada no lote, no mesmo nível.
const POR_NIVEL = 2.7;
const POR_NIVEL_AO_TRANSFERIR = 4;
const ENCOSTADA = 2.8;
const MESMO_GRUPO = 12; // Até quatro posições de distância, as cargas do lote contam como um grupo só.
const OUTRA_RUA = 40;
const PERTO = 3; // Suaviza a conta: a vizinha pesa muito, a de longe quase nada. Assim a carga vai para onde o lote está em maior número.
const ESPERANDO = ['DESOVA_PENDENTE', 'EM_DESOVA', 'DISPONIVEL'];
const MAX_ESPERANDO = 1500;

function agrupar(lista, chave) {
  const grupos = new Map();
  for (const x of lista) { const k = chave(x); if (grupos.has(k)) grupos.get(k).push(x); else grupos.set(k, [x]); }
  return grupos;
}

export function distancia(a, b, porNivel = POR_NIVEL) {
  const aoLongo = Math.abs(a.metro - b.metro);
  const subir = Math.abs(a.nivel - b.nivel) * porNivel;
  if (a.rua !== b.rua) return OUTRA_RUA + Math.hypot(a.ruaX - b.ruaX, a.ruaY - b.ruaY) + aoLongo + subir;
  return aoLongo + (a.rack === b.rack ? 0 : OUTRO_LADO) + subir;
}

const comparar = new Intl.Collator('pt-BR', { numeric: true }).compare;
const doCaminho = (livres) => [...livres].sort((a, b) => comparar(a.rua, b.rua) || a.metro - b.metro || ordem(a, b));
const ordem = (a, b) => a.nivel - b.nivel || a.metro - b.metro || comparar(a.lugar, b.lugar);

// Onde o lote está em maior número. Uma etiqueta perdida longe das outras não puxa a carga para lá.
function maiorGrupo(usadas) {
  let maior = [];
  const falta = new Set(usadas);
  while (falta.size > maior.length) {
    const grupo = [falta.values().next().value];
    falta.delete(grupo[0]);
    for (let i = 0; i < grupo.length; i += 1) for (const u of falta) if (distancia(grupo[i], u) <= MESMO_GRUPO) { grupo.push(u); falta.delete(u); }
    if (grupo.length > maior.length) maior = grupo;
  }
  return maior;
}

// A vaga mais perto do lote: primeiro a menor distância até uma carga dele. Empatou, a que tem mais cargas do lote em volta.
function maisPerto(livres, grupo, porNivel) {
  let melhor = null;
  for (const s of livres) {
    let perto = Infinity;
    let volta = 0;
    for (const u of grupo) { const d = distancia(s, u, porNivel); perto = Math.min(perto, d); volta += 1 / (PERTO + d); }
    const dif = melhor ? perto - melhor.perto : -1;
    if (dif < -0.05 || (dif <= 0.05 && (volta > melhor.volta + 1e-9 || (volta > melhor.volta - 1e-9 && ordem(s, melhor.s) < 0)))) melhor = { s, perto, volta };
  }
  return melhor?.s ?? null;
}

// Faz o lote crescer a partir de onde ele está: cada nova posição é a mais encostada, e entre as encostadas a mais perto do conjunto.
// Devolve as posições na ordem em que devem ser ocupadas e o quanto o grupo ficou espalhado.
const PESO_DO_CONJUNTO = 0.3;
function crescer(vagas, grupo, quantas) {
  const c = vagas.map((s) => ({ s, perto: Infinity, soma: 0 }));
  const somar = (u) => { for (const x of c) { const d = distancia(x.s, u); x.perto = Math.min(x.perto, d); x.soma += d; } };
  grupo.forEach(somar);
  const posicoes = [];
  let espalhado = 0;
  while (posicoes.length < quantas && c.length > 0) {
    const n = grupo.length + posicoes.length;
    let melhor = 0;
    let nota = Infinity;
    for (let i = 0; i < c.length; i += 1) {
      const x = c[i].perto + (c[i].soma / n) * PESO_DO_CONJUNTO;
      if (x < nota - 1e-9 || (x < nota + 1e-9 && ordem(c[i].s, c[melhor].s) < 0)) { nota = x; melhor = i; }
    }
    const [{ s, soma }] = c.splice(melhor, 1);
    espalhado += soma;
    posicoes.push(s);
    somar(s);
  }
  return { posicoes, espalhado };
}

// Lote que ainda não tem lugar: testa começar em cada vaga e fica com o grupo mais junto onde cabem todas as etiquetas.
// Primeiro numa quadra só; se nenhuma tem vagas para o lote inteiro, nos dois lados da mesma rua; por último, a rua com mais espaço.
// `livres` chega na ordem do caminho: rua e, dentro dela, metro a metro.
const VIZINHAS = 24;
const MAX_TENTATIVAS = 20_000;
function lugarParaOLote(livres, quantas) {
  let maior = [];
  for (const chave of [(s) => s.rack, (s) => s.rua]) {
    let melhor = null;
    const passo = Math.max(1, Math.ceil((livres.length * quantas) / MAX_TENTATIVAS));
    const raio = Math.max(VIZINHAS, quantas * 2);
    for (const lista of agrupar(livres, chave).values()) {
      if (lista.length > maior.length) maior = lista;
      if (lista.length < quantas) continue;
      for (let i = 0; i < lista.length; i += passo) {
        const inicio = Math.max(0, Math.min(i - raio, lista.length - quantas));
        const g = crescer(lista.slice(inicio, Math.max(i + raio, inicio + quantas)).filter((s) => s !== lista[i]), [lista[i]], quantas - 1);
        const dif = melhor ? g.espalhado - melhor.espalhado : -1;
        if (dif < -0.05 || (dif <= 0.05 && lista[i].nivel < melhor.posicoes[0].nivel)) melhor = { posicoes: [lista[i], ...g.posicoes], espalhado: g.espalhado };
      }
    }
    if (melhor) return melhor.posicoes;
  }
  if (maior.length === 0) return [];
  const meio = maior[Math.floor(maior.length / 2)];
  return [meio, ...crescer(maior.filter((s) => s !== meio), [meio], quantas - 1).posicoes];
}

// `livres`: posições vazias. `esperando`: etiquetas sem lugar. `guardadas`: onde cada lote já está, por código do lote.
// Devolve o plano: etiqueta -> posição. Lote já começado escolhe primeiro, para não perder o espaço ao lado dele.
export function planejar({ livres, esperando, guardadas }) {
  const vagas = new Set(doCaminho(livres));
  const plano = new Map();
  const lotes = [...agrupar(esperando, (e) => e.lote ?? `\u0000${e.etiqueta}`)]
    .sort(([a], [b]) => Number(guardadas.has(b)) - Number(guardadas.has(a)) || a.localeCompare(b, 'pt-BR', { numeric: true }));
  for (const [lote, etiquetas] of lotes) {
    etiquetas.sort((a, b) => comparar(a.etiqueta, b.etiqueta));
    const grupo = maiorGrupo(guardadas.get(lote) ?? []);
    // Num lote pode haver carga alfandegada e nacional: a alfandegada escolhe primeiro, porque tem menos lugares.
    for (const parte of [etiquetas.filter((e) => e.alfandegada), etiquetas.filter((e) => !e.alfandegada)]) {
      while (parte.length > 0) {
        const servem = [...vagas].filter((s) => s.alfandegada || !parte[0].alfandegada);
        const lugares = grupo.length > 0 ? crescer(servem, grupo, parte.length).posicoes : lugarParaOLote(servem, parte.length);
        if (lugares.length === 0) break;
        for (const lugar of lugares) { plano.set(parte.shift().etiqueta, lugar); grupo.push(lugar); vagas.delete(lugar); }
      }
    }
  }
  return plano;
}

// Sugestão para uma etiqueta: a do plano, ou outra quando a pessoa pediu para trocar (`fora`), ou quando ela já está guardada e vai mudar de lugar.
export function escolher({ livres, esperando, guardadas, carga, fora = [] }) {
  const recusadas = new Set(fora);
  const plano = planejar({ livres, esperando, guardadas });
  const doPlano = plano.get(carga.etiqueta);
  if (doPlano && !recusadas.has(doPlano.endereco)) return { lugar: doPlano, plano };
  const servem = livres.filter((s) => (s.alfandegada || !carga.alfandegada) && !recusadas.has(s.endereco));
  // Quem está transferindo tem a carga na mão: só respeita o lugar prometido ao próprio lote. O que outro lote esperava é replanejado depois.
  const deQuem = new Map(esperando.map((e) => [e.etiqueta, e.lote]));
  const prometidas = new Set([...plano].filter(([e]) => !carga.posicao || (carga.lote && deQuem.get(e) === carga.lote)).map(([, s]) => s));
  const soltas = servem.filter((s) => !prometidas.has(s));
  const doLote = (guardadas.get(carga.lote) ?? []).filter((s) => s.lugar !== carga.posicao?.lugar);
  const perto = doLote.length > 0 ? doLote : [carga.posicao ?? doPlano].filter(Boolean);
  // Com o armazém cheio, a posição prometida a outro lote também serve: ela está vazia agora.
  const opcoes = soltas.length > 0 ? soltas : servem;
  const lugar = perto.length > 0 ? maisPerto(opcoes, maiorGrupo(perto), carga.posicao ? POR_NIVEL_AO_TRANSFERIR : POR_NIVEL) : lugarParaOLote(doCaminho(opcoes), 1)[0] ?? null;
  return { lugar, plano };
}

const POSICAO_SQL = `s.id, ${CODIGO_CURTO_SQL} AS endereco, s.slot_code AS lugar, s.street_code AS rua, s.rack_id AS rack, s.level_no AS nivel, z.is_bonded AS alfandegada,
  ((s.position_no - 1) * r.width_m / GREATEST(r.positions_per_level, 1))::float AS metro, st.pos_x::float AS "ruaX", st.pos_y::float AS "ruaY"`;
const DE_POSICAO_SQL = `warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id JOIN warehouse_racks r ON r.id = s.rack_id JOIN warehouse_streets st ON st.id = r.street_id`;

export async function sugerirParaEtiqueta(lpn, fora = []) {
  const etiqueta = String(lpn ?? '').trim().toUpperCase();
  const { rows: [carga] } = await pool.query(
    `SELECT u.lpn AS etiqueta, u.lote_codigo AS lote, u.customs_regime::text = ANY($2::text[]) AS alfandegada, u.current_slot_id AS slot FROM inventory_units u WHERE u.lpn = $1`,
    [etiqueta, REGIMES_ALFANDEGADOS]);
  if (!carga) return null;
  const [{ rows: livres }, { rows: esperando }, { rows: ocupadas }] = await Promise.all([
    pool.query(`SELECT ${POSICAO_SQL} FROM ${DE_POSICAO_SQL}
      WHERE s.is_active AND s.slot_type = 'RACK' AND NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.current_slot_id = s.id AND ${OCUPA_POSICAO_SQL})`),
    pool.query(`SELECT u.lpn AS etiqueta, u.lote_codigo AS lote, u.customs_regime::text = ANY($2::text[]) AS alfandegada FROM inventory_units u
      WHERE u.current_slot_id IS NULL AND u.status = ANY($1::unit_status[]) ORDER BY u.lote_codigo IS NOT DISTINCT FROM $3 DESC, u.lote_codigo, u.lpn LIMIT ${MAX_ESPERANDO}`,
    [ESPERANDO, REGIMES_ALFANDEGADOS, carga.lote]),
    pool.query(`SELECT ${POSICAO_SQL}, u.lote_codigo AS lote, u.lpn AS etiqueta FROM ${DE_POSICAO_SQL} JOIN inventory_units u ON u.current_slot_id = s.id AND ${OCUPA_POSICAO_SQL}
      WHERE s.slot_type = 'RACK' AND (u.lpn = $1 OR u.lote_codigo = $3 OR u.lote_codigo IN (SELECT x.lote_codigo FROM inventory_units x WHERE x.current_slot_id IS NULL AND x.status = ANY($2::unit_status[])))`,
    [etiqueta, ESPERANDO, carga.lote]),
  ]);
  const guardadas = agrupar(ocupadas.filter((o) => o.lote), (o) => o.lote);
  const posicao = ocupadas.find((o) => o.etiqueta === etiqueta);
  const { lugar, plano } = escolher({ livres, esperando, guardadas, carga: { ...carga, posicao }, fora });
  if (!lugar) return null;
  const doLote = (guardadas.get(carga.lote) ?? []).filter((o) => o.etiqueta !== etiqueta);
  const doMesmo = esperando.filter((e) => carga.lote && e.lote === carga.lote);
  // Onde vão ficar as outras etiquetas do lote que ainda esperam, para a pessoa ver o grupo inteiro na prateleira.
  const reservadas = doMesmo.filter((e) => e.etiqueta !== etiqueta && plano.get(e.etiqueta)).map((e) => plano.get(e.etiqueta)).filter((x) => x !== lugar);
  return {
    endereco: lugar.endereco, lugar: lugar.lugar,
    encostada: doLote.some((o) => distancia(o, lugar) <= ENCOSTADA), pertoDoLote: doLote.some((o) => o.rack === lugar.rack), mesmaRua: doLote.some((o) => o.rua === lugar.rua),
    lote: carga.lote && { codigo: carga.lote, guardadas: doLote.length + Number(Boolean(posicao)), outras: doLote.length, faltam: doMesmo.length, reservadas: reservadas.map((x) => x.lugar) },
  };
}

// A prateleira vista de frente, em volta de uma posição: quatro posições de largura e todos os níveis. `lote` marca onde estão as outras do mesmo lote.
const LARGURA = 4;
// `desde`: primeira posição a mostrar, para o grupo do lote caber no desenho. A posição pedida sempre aparece.
export async function prateleiraDaPosicao(codigo, lote = null, desde = null) {
  const { rows: [alvo] } = await pool.query(
    `SELECT s.slot_code AS lugar, s.street_code AS rua, s.rack_id AS rack, r.rack_code AS quadra, s.level_no AS nivel, s.position_no AS posicao, r.positions_per_level AS total
     FROM warehouse_slots s JOIN warehouse_racks r ON r.id = s.rack_id WHERE s.is_active AND s.slot_type = 'RACK' AND (s.slot_code = $1 OR ${CODIGO_CURTO_SQL} = $1)`, [codigo]);
  if (!alvo) return null;
  const pedido = Number.isInteger(desde) ? Math.min(alvo.posicao, Math.max(desde, alvo.posicao - LARGURA + 1)) : Math.floor((alvo.posicao - 1) / 2) * 2 + 1;
  const inicio = Math.max(1, Math.min(pedido, alvo.total - LARGURA + 1));
  const [{ rows: celulas }, { rows: quadras }] = await Promise.all([
    pool.query(`SELECT s.level_no AS nivel, s.position_no AS posicao, s.slot_code AS lugar, COUNT(u.id) > 0 AS ocupada, COALESCE(BOOL_OR(u.lote_codigo = $4), FALSE) AS "mesmoLote"
      FROM warehouse_slots s LEFT JOIN inventory_units u ON u.current_slot_id = s.id AND ${OCUPA_POSICAO_SQL}
      WHERE s.rack_id = $1 AND s.is_active AND s.position_no BETWEEN $2 AND $3 GROUP BY 1, 2, 3 ORDER BY 1 DESC, 2`, [alvo.rack, inicio, inicio + LARGURA - 1, lote]),
    pool.query(`SELECT DISTINCT r.rack_code AS quadra FROM warehouse_slots s JOIN warehouse_racks r ON r.id = s.rack_id WHERE s.street_code = $1 AND s.is_active AND r.is_active ORDER BY 1`, [alvo.rua]),
  ]);
  return { lugar: alvo.lugar, quadra: alvo.quadra, quadras: quadras.map((q) => q.quadra), nivel: alvo.nivel, posicao: alvo.posicao, celulas };
}

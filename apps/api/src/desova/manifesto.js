// Manifesto do contêiner: cadastro, BLs com lote gerado pelo sistema e desconsolidação (docs/decisions/0003).
import { recusarDocaDaDesova } from '../agendamentos/docas.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { TRAVAS_SO_ADMIN } from '../travas/service.js';
import { auditar } from '../coletor/service.js';
import { invalido, lotesComProgresso, sessaoTravada, txt } from './comum.js';
import { desfazerConfirmacao } from './documento.js';
import { cancelarUnidades } from './etiquetas.js';
import { concluirTroca, trocasPendentes } from './troca.js';

const REGIMES = ['NACIONAL', 'DTA', 'IMPORTACAO', 'ENTREPOSTO', 'TRANSBORDO'];
const VALOR_LETRA = 'A10B12C13D14E15F16G17H18I19J20K21L23M24N25O26P27Q28R29S30T31U32V34W35X36Y37Z38';

const conflito = (code, title) => new DomainError({ status: 409, code, title });

function obrigatorio(v, campo, max) {
  const t = txt(v, max);
  if (!t) throw invalido(`${campo} é obrigatório.`);
  return t;
}

// Peso opcional em kg.
function peso(v, campo) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n >= 1e9) throw invalido(`${campo} deve ser um número maior que zero.`);
  return n;
}

// Número de contêiner ISO 6346: 4 letras + 6 dígitos + dígito verificador.
export function conteinerValido(codigo) {
  if (!/^[A-Z]{4}[0-9]{7}$/.test(codigo)) return false;
  let soma = 0;
  for (let i = 0; i < 10; i += 1) {
    const c = codigo[i];
    const valor = /[0-9]/.test(c) ? Number(c) : Number(VALOR_LETRA.match(new RegExp(`${c}([0-9]{2})`))[1]);
    soma += valor * 2 ** i;
  }
  return ((soma % 11) % 10) === Number(codigo[10]);
}

// Valida a lista de BLs. O número do lote não entra aqui: quem gera é o sistema.
function parseLotes(lista) {
  const lotes = Array.isArray(lista) ? lista : [];
  if (lotes.length === 0) throw invalido('Informe pelo menos um BL.');
  const vistos = new Set();
  return lotes.map((l, i) => {
    if (!l || typeof l !== 'object') throw invalido(`BL ${i + 1} inválido.`);
    const houseBl = obrigatorio(l.houseBl, `Número do BL ${i + 1}`, 40).toUpperCase();
    if (vistos.has(houseBl)) throw invalido(`BL ${houseBl} repetido.`);
    vistos.add(houseBl);
    if (!REGIMES.includes(l.regime)) throw invalido(`Regime inválido no BL ${houseBl}.`);
    const quantidade = Number(l.quantidade);
    if (!Number.isInteger(quantidade) || quantidade <= 0) throw invalido(`Quantidade de volumes inválida no BL ${houseBl}.`);
    return {
      houseBl, ceHouse: obrigatorio(l.ceHouse, `CE do BL ${houseBl}`, 30), consignatario: obrigatorio(l.consignatario, `Consignatário do BL ${houseBl}`),
      cnpj: txt(l.cnpj, 20), regime: l.regime, quantidade, especie: txt(l.especie, 30) ?? 'VOLUME', ncm: txt(l.ncm, 10), dta: txt(l.dta, 40),
      mercadoria: txt(l.mercadoria, 500), marcas: txt(l.marcas, 200), pesoBruto: peso(l.pesoBruto, `Peso bruto do BL ${houseBl}`),
      embalagemMadeira: typeof l.embalagemMadeira === 'boolean' ? l.embalagemMadeira : null, imo: txt(l.imo, 10),
    };
  });
}

// Carga não desconsolidada: um BL só, que é o próprio master.
function parseBls(body, masterBl, ceMaster) {
  if (body.desconsolidada !== false) return parseLotes(body.lotes);
  if (!Array.isArray(body.lotes) || body.lotes.length !== 1) throw invalido('Carga não desconsolidada tem um BL só, o master.');
  return parseLotes([{ ...body.lotes[0], houseBl: masterBl, ceHouse: ceMaster }]);
}

export function parseNovaDesova(body) {
  const conteiner = (txt(body?.conteiner, 11) ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!conteinerValido(conteiner)) throw invalido('Número do contêiner inválido (ex.: MSCU1234565, com dígito verificador).');
  const masterBl = obrigatorio(body?.masterBl, 'BL master', 40).toUpperCase();
  const ceMaster = obrigatorio(body?.ceMaster, 'CE master', 30);
  const lotesOk = parseBls(body, masterBl, ceMaster);
  const previsto = body.previsto ? new Date(body.previsto) : null;
  return {
    conteiner,
    masterBl,
    ceMaster,
    lacreOrigem: obrigatorio(body.lacreOrigem, 'Lacre de origem', 40).toUpperCase(),
    lacreAduaneiro: txt(body.lacreAduaneiro, 40)?.toUpperCase() ?? null,
    doca: txt(body.doca, 20)?.toUpperCase() ?? null,
    previsto: previsto && !Number.isNaN(previsto.getTime()) ? previsto : null,
    tipoConteiner: txt(body.tipoConteiner, 10)?.toUpperCase() ?? null,
    armador: txt(body.armador, 80),
    navio: txt(body.navio, 80),
    viagem: txt(body.viagem, 20),
    portoOrigem: txt(body.portoOrigem, 60),
    pesoBruto: peso(body.pesoBruto, 'Peso bruto do contêiner'),
    tara: peso(body.tara, 'Tara do contêiner'),
    lotes: lotesOk,
  };
}

// Grava os BLs, cada um com um lote novo gerado pelo banco. Devolve o par BL e lote.
async function inserirLotes(client, sessaoId, lotes, origemId = null) {
  const criados = [];
  for (const l of lotes) {
    const { rows } = await client.query(
      `INSERT INTO devanning_lots (session_id, house_bl, ce_house, consignee_name, consignee_tax_id, customs_regime, qty_declared, especie, ncm_code,
                                   dta_number, lote_codigo, cargo_description, shipping_marks, gross_weight_kg, wood_packaging, imo_class, parent_lot_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, fn_proximo_lote(), $11, $12, $13, $14, $15, $16) RETURNING house_bl AS bl, lote_codigo AS lote`,
      [sessaoId, l.houseBl, l.ceHouse, l.consignatario, l.cnpj, l.regime, l.quantidade, l.especie, l.ncm, l.dta,
        l.mercadoria, l.marcas, l.pesoBruto, l.embalagemMadeira, l.imo, origemId],
    );
    criados.push(rows[0]);
  }
  return criados;
}

// Recusa a desconsolidação quando a carga do BL já está comprometida ou ainda depende de outra troca de etiquetas.
async function exigirCargaLivre(client, original) {
  const { rows } = await client.query(
    `SELECT COUNT(*) FILTER (WHERE status NOT IN ('DESOVA_PENDENTE', 'DISPONIVEL'))::int AS comprometidas,
            COUNT(*) FILTER (WHERE aguarda_conferencia AND active_locks_count > 0)::int AS avariadas
     FROM (SELECT status, aguarda_conferencia, active_locks_count FROM inventory_units
           WHERE devanning_lot_id = $1 AND status <> 'CANCELADA' FOR UPDATE) u`,
    [original.id],
  );
  if (rows[0].comprometidas > 0) throw conflito('CARGA_COMPROMETIDA', `O BL ${original.houseBl} tem ${rows[0].comprometidas} etiqueta(s) em agendamento, carregamento ou já expedida(s) e não pode ser desconsolidado`);
  if (rows[0].avariadas > 0) throw conflito('AVARIA_SEM_REGISTRO', `O BL ${original.houseBl} tem etiqueta travada que ainda não foi registrada. Registre o volume antes de desconsolidar`);
  if (original.origemId && await trocasPendentes(client, original.origemId) > 0) {
    throw conflito('TROCA_PENDENTE', `Termine a troca das etiquetas do BL ${original.desconsolidadoDe} antes de desconsolidar o BL ${original.houseBl}`);
  }
}

// Desconsolida um BL do contêiner: sai o BL original (fica no histórico) e entram os BLs house, cada um com o seu lote.
// Etiqueta sem volume registrado é cancelada. A que já tem carga, mesmo armazenada, é trocada depois no coletor (troca.js).
export function desconsolidarBl(id, loteId, body, ator) {
  const novos = parseLotes(body?.lotes);
  return inTransaction(ator, async (client) => {
    const s = await sessaoTravada(client, id);
    const original = (await lotesComProgresso(client, id)).find((l) => l.id === loteId);
    if (!original) throw new DomainError({ status: 404, code: 'LOTE_INVALIDO', title: 'BL não encontrado nesta desova' });
    if (original.pendencias.length > 0) throw conflito('LOTE_PENDENTE', `O lote ${original.lote} está pendente. Regularize antes de desconsolidar o BL ${original.houseBl}`);
    const { rowCount: travado } = await client.query(
      'SELECT 1 FROM unit_locks k JOIN inventory_units u ON u.id = k.unit_id WHERE u.devanning_lot_id = $1 AND k.is_active AND k.lock_type::text = ANY($2) LIMIT 1', [loteId, TRAVAS_SO_ADMIN]);
    if (travado > 0) throw conflito('LOTE_TRAVADO', `O lote ${original.lote} tem trava de pagamento, frete, imposto ou abandono. O administrador precisa tirar a trava antes de desconsolidar`);
    await exigirCargaLivre(client, original);
    const soma = novos.reduce((a, l) => a + l.quantidade, 0);
    if (soma !== original.declarado) throw invalido(`Os BLs house somam ${soma} volume(s), mas o BL ${original.houseBl} tem ${original.declarado}.`);
    const { rows: repetidos } = await client.query('SELECT house_bl FROM devanning_lots WHERE session_id = $1 AND house_bl = ANY($2)', [id, novos.map((l) => l.houseBl)]);
    if (repetidos.length > 0) throw conflito('BL_JA_EXISTE', `O BL ${repetidos[0].house_bl} já existe neste contêiner`);

    const { rows: etiquetas } = await client.query("SELECT id, lpn FROM inventory_units WHERE devanning_lot_id = $1 AND aguarda_conferencia AND status <> 'CANCELADA'", [loteId]);
    await cancelarUnidades(client, etiquetas, 'BL desconsolidado', ator, { conteiner: s.container_no });
    await client.query('UPDATE devanning_lots SET deconsolidated_at = NOW(), deconsolidated_by = $2 WHERE id = $1', [loteId, ator.login]);
    // Mudou a composição dos BLs antes de abrir: a coordenação confirma a documentação de novo.
    if (!s.seal_broken_at) await desfazerConfirmacao(client, id);
    // Falta e sobra passam a ser apuradas em cada BL house.
    await client.query("UPDATE devanning_scans SET cancelada = TRUE WHERE lot_id = $1 AND divergence_type IN ('FALTA', 'SOBRA') AND NOT cancelada", [loteId]);
    const lotes = await inserirLotes(client, id, novos, loteId);
    // A carga continua sem liberação da Receita até a documentação informar cada BL house.
    await client.query(
      `INSERT INTO lot_customs (lote_codigo, situacao, documento, numero, canal, zona, contagem_desde, entreposto_ate, updated_by)
       SELECT n, c.situacao, c.documento, c.numero, c.canal, c.zona, c.contagem_desde, c.entreposto_ate, $3 FROM lot_customs c CROSS JOIN unnest($2::text[]) n WHERE c.lote_codigo = $1`,
      [original.lote, lotes.map((l) => l.lote), ator.login]);
    const etiquetasParaTrocar = await concluirTroca(client, s, loteId, ator);
    await auditar(client, 'devanning_sessions', s.container_no, 'BL_DESCONSOLIDADO', ator, null, { bl: original.houseBl, lote: original.lote, novos: lotes, etiquetasCanceladas: etiquetas.length, etiquetasParaTrocar, faltas: original.faltas, sobras: original.sobras });
    const aviso = etiquetasParaTrocar > 0 ? ` Troque ${etiquetasParaTrocar} etiqueta(s) da carga já registrada, em Coletor > Trocar etiqueta.` : '';
    return { mensagem: `BL ${original.houseBl} desconsolidado em ${lotes.length} BL(s), cada um com o seu lote.${aviso}`, lotes, etiquetasCanceladas: etiquetas.length, etiquetasParaTrocar };
  });
}

export function criarDesova(d, ator) {
  return inTransaction(ator, async (client) => {
    await recusarDocaDaDesova(client, d.doca);
    const { rows } = await client.query(
      `INSERT INTO devanning_sessions (container_no, seal_number, seal_customs_declared, master_bl, ce_master, dock_code, scheduled_at, opened_by, status,
                                       container_type, carrier_name, vessel_name, voyage, origin_port, gross_weight_kg, tare_kg)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ABERTA', $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
      [d.conteiner, d.lacreOrigem, d.lacreAduaneiro, d.masterBl, d.ceMaster, d.doca, d.previsto, ator.login,
        d.tipoConteiner, d.armador, d.navio, d.viagem, d.portoOrigem, d.pesoBruto, d.tara],
    );
    const id = rows[0].id;
    const lotes = await inserirLotes(client, id, d.lotes);
    await auditar(client, 'devanning_sessions', d.conteiner, 'DESOVA_CRIADA', ator, null, { masterBl: d.masterBl, lotes });
    return { id, conteiner: d.conteiner };
  });
}

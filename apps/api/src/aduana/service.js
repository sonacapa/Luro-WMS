// Documento aduaneiro e situação de cada lote (BL). A situação "liberada" e a "agendada" não são digitadas: o sistema calcula.
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { auditar } from '../coletor/service.js';
import { AGENDA_ATIVA_SQL } from '../coletor/agendaAtiva.js';
import { AVARIADA_SQL, TRAVADA_PARA_SAIR_SQL } from '../estoque/saidaAvariada.js';
import { prazoDeAbandono } from './prazo.js';

export const SITUACOES = ['AGUARDANDO_DESPACHO', 'EM_DESPACHO', 'EXIGENCIA', 'ENTREPOSTADA', 'DESEMBARACADA', 'TRANSITO_AUTORIZADO'];
export const DOCUMENTOS = ['DUIMP', 'DI', 'DSI', 'DUI', 'DTA', 'DTAS', 'DTC', 'DTT', 'MIC_DTA', 'TIF_DTA'];
const DECLARACOES = ['DUIMP', 'DI', 'DSI', 'DUI'];
const TRANSITOS = ['DTA', 'DTAS', 'DTC', 'DTT', 'MIC_DTA', 'TIF_DTA'];
const CANAIS = ['VERDE', 'AMARELO', 'VERMELHO', 'CINZA'];
const ZONAS = ['PRIMARIA', 'SECUNDARIA'];
// Com a situação informada, só estas duas deixam a carga sair. Sem situação informada, o lote segue como antes.
const PODE_SAIR = ['DESEMBARACADA', 'TRANSITO_AUTORIZADO'];
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const MAX_NUMERO = 40;

const invalido = (detail) => new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: detail });

function escolher(valor, lista, nome) {
  if (valor === undefined || valor === null || valor === '') return null;
  if (!lista.includes(valor)) throw invalido(`${nome} inválido.`);
  return valor;
}
function dia(valor, nome) {
  if (!valor) return null;
  const d = typeof valor === 'string' && DIA.test(valor) ? new Date(`${valor}T00:00:00Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== valor || valor < '2000-01-01' || valor > '2100-01-01') throw invalido(`${nome}: data inválida.`);
  return valor;
}

export function parseSituacao(body, agora = new Date()) {
  const situacao = escolher(body?.situacao, SITUACOES, 'Situação');
  if (!situacao) throw invalido('Escolha a situação da carga.');
  const numero = typeof body.numero === 'string' ? body.numero.trim().toUpperCase() : '';
  if (numero.length > MAX_NUMERO) throw invalido(`O número do documento passou de ${MAX_NUMERO} caracteres.`);
  const d = {
    situacao, numero: numero || null, documento: escolher(body.documento, DOCUMENTOS, 'Documento'), canal: escolher(body.canal, CANAIS, 'Canal'),
    zona: escolher(body.zona, ZONAS, 'Zona'), contagemDesde: dia(body.contagemDesde, 'Data de início'), entrepostoAte: dia(body.entrepostoAte, 'Validade do entreposto'),
  };
  if (d.numero && !d.documento) throw invalido('Escolha o tipo do documento.');
  if (d.documento && !d.numero) throw invalido('Informe o número do documento.');
  // Sem documento não há como provar a liberação.
  if (situacao === 'DESEMBARACADA' && !DECLARACOES.includes(d.documento)) throw invalido('Para marcar como desembaraçada, informe a DUIMP, a DI ou outra declaração.');
  if (situacao === 'TRANSITO_AUTORIZADO' && !TRANSITOS.includes(d.documento)) throw invalido('Para marcar trânsito autorizado, informe a DTA ou outro documento de trânsito.');
  if (['EM_DESPACHO', 'EXIGENCIA'].includes(situacao) && !DECLARACOES.includes(d.documento)) throw invalido('Informe a DUIMP, a DI ou outra declaração registrada.');
  // Canal é da declaração de importação. Datas só ficam na situação em que contam.
  if (!DECLARACOES.includes(d.documento)) d.canal = null;
  if (!['AGUARDANDO_DESPACHO', 'EXIGENCIA'].includes(situacao)) d.contagemDesde = null;
  if (situacao !== 'ENTREPOSTADA') d.entrepostoAte = null;
  if (d.contagemDesde && d.contagemDesde > agora.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })) throw invalido('A data de início não pode ser no futuro.');
  return d;
}

// Lote que ainda está no armazém e não é carga nacional.
const LOTES_SQL = `
  SELECT u.lote_codigo AS lote, COALESCE(MIN(u.customs_regime::text) FILTER (WHERE u.customs_regime <> 'NACIONAL'), 'NACIONAL') AS regime, COUNT(*)::int AS etiquetas, SUM(u.volumes)::float AS volumes,
         COUNT(*) FILTER (WHERE ${TRAVADA_PARA_SAIR_SQL})::int AS travadas, COUNT(*) FILTER (WHERE ${AVARIADA_SQL})::int AS avariadas,
         COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM appointment_items ai JOIN load_appointments la ON la.id = ai.appointment_id
                                        WHERE ai.unit_id = u.id AND ${AGENDA_ATIVA_SQL}))::int AS agendadas,
         MAX(l.house_bl) AS "houseBl", MAX(l.consignee_name) AS consignatario, MAX(s.container_no) AS conteiner, MAX(l.dta_number) AS "dtaManifesto",
         c.situacao, c.documento, c.numero, c.canal, c.zona, c.contagem_desde::text AS "contagemDesde", c.entreposto_ate::text AS "entrepostoAte",
         c.updated_by AS "alteradoPor", c.updated_at AS "alteradoEm",
         (SELECT COALESCE(json_agg(t ORDER BY t.tipo), '[]') FROM (
            SELECT k.lock_type AS tipo, COUNT(*)::int AS etiquetas, MIN(k.reason) AS motivo, MIN(k.applied_by) AS "aplicadaPor", MIN(k.applied_at) AS "aplicadaEm"
            FROM unit_locks k JOIN inventory_units x ON x.id = k.unit_id
            WHERE x.lote_codigo = u.lote_codigo AND k.is_active AND x.status NOT IN ('EXPEDIDA', 'CANCELADA') GROUP BY k.lock_type) t) AS travas
  FROM inventory_units u
  LEFT JOIN devanning_lots l ON l.id = u.devanning_lot_id
  LEFT JOIN devanning_sessions s ON s.id = l.session_id
  LEFT JOIN lot_customs c ON c.lote_codigo = u.lote_codigo
  WHERE u.lote_codigo IS NOT NULL AND u.status NOT IN ('EXPEDIDA', 'CANCELADA') AND ($1::text[] IS NULL OR u.lote_codigo = ANY($1))
  GROUP BY u.lote_codigo, c.lote_codigo
  HAVING bool_or(u.customs_regime <> 'NACIONAL') OR c.lote_codigo IS NOT NULL`;

// O que vale agora, do mais forte para o mais fraco: trava, falta de liberação da Receita, agendada, liberada.
function comCalculo(l, agora) {
  const liberadaPelaReceita = PODE_SAIR.includes(l.situacao);
  const vale = l.travadas > 0 ? 'BLOQUEADA' : !l.situacao ? 'NAO_INFORMADA' : !liberadaPelaReceita ? l.situacao : l.agendadas > 0 ? 'AGENDADA' : 'LIBERADA';
  return { ...l, vale, prazo: prazoDeAbandono(l, agora) };
}
// Prazo mais curto primeiro; quem não tem prazo vai para o fim.
const porPrazo = (a, b) => (a.prazo?.dias ?? Infinity) - (b.prazo?.dias ?? Infinity) || a.lote.localeCompare(b.lote);

export async function listarSituacoes(agora = new Date()) {
  const { rows } = await pool.query(LOTES_SQL, [null]);
  return rows.map((l) => comCalculo(l, agora)).sort((a, b) => (a.prazo?.dias === b.prazo?.dias ? a.lote.localeCompare(b.lote) : porPrazo(a, b)));
}

// Só os lotes pedidos. Carga nacional sem situação informada não vem.
export async function situacoesDosLotes(lotes, agora = new Date()) {
  if (lotes.length === 0) return [];
  const { rows } = await pool.query(LOTES_SQL, [lotes]);
  return rows.map((l) => comCalculo(l, agora));
}

export async function salvarSituacao(lote, d, ator) {
  await inTransaction(ator, async (client) => {
    const { rowCount } = await client.query("SELECT 1 FROM inventory_units WHERE lote_codigo = $1 AND status NOT IN ('EXPEDIDA', 'CANCELADA') LIMIT 1", [lote]);
    if (rowCount === 0) throw new DomainError({ status: 404, code: 'LOTE_NAO_ENCONTRADO', title: `O lote ${lote} não tem carga no armazém` });
    const { rows: [antes] } = await client.query('SELECT situacao, documento, numero FROM lot_customs WHERE lote_codigo = $1 FOR UPDATE', [lote]);
    await client.query(
      `INSERT INTO lot_customs (lote_codigo, situacao, documento, numero, canal, zona, contagem_desde, entreposto_ate, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (lote_codigo) DO UPDATE SET situacao = $2, documento = $3, numero = $4, canal = $5, zona = $6, contagem_desde = $7, entreposto_ate = $8,
         updated_by = $9, updated_at = NOW()`,
      [lote, d.situacao, d.documento, d.numero, d.canal, d.zona, d.contagemDesde, d.entrepostoAte, ator.login],
    );
    await auditar(client, 'lot_customs', lote, 'SITUACAO_ADUANEIRA', ator, null, { lote, antes: antes ?? null, ...d });
  });
  const { rows } = await pool.query(LOTES_SQL, [[lote]]);
  return comCalculo(rows[0], new Date());
}

const NOME = { AGUARDANDO_DESPACHO: 'aguardando despacho', EM_DESPACHO: 'em despacho', EXIGENCIA: 'com exigência da Receita', ENTREPOSTADA: 'em entreposto' };

// Por que o lote não pode sair, ou null. Usado ao agendar, separar e carregar.
export async function impedimentoAduaneiro(executor, lote) {
  if (!lote) return null;
  const { rows } = await executor.query('SELECT situacao FROM lot_customs WHERE lote_codigo = $1', [lote]);
  if (rows.length === 0 || PODE_SAIR.includes(rows[0].situacao)) return null;
  return `O lote ${lote} está ${NOME[rows[0].situacao]} e ainda não pode sair.`;
}
export async function impedimentoAduaneiroDaEtiqueta(executor, unidadeId) {
  const { rows } = await executor.query('SELECT lote_codigo FROM inventory_units WHERE id = $1', [unidadeId]);
  return impedimentoAduaneiro(executor, rows[0]?.lote_codigo);
}
// Para listas de lotes que podem ser agendados.
export const LIBERADO_PELA_ADUANA_SQL = `NOT EXISTS (SELECT 1 FROM lot_customs c WHERE c.lote_codigo = u.lote_codigo AND c.situacao NOT IN ('${PODE_SAIR.join("', '")}'))`;

// Lotes perto do prazo, para o "Resolver agora" do Início.
export async function prazosPerto(agora = new Date()) {
  const { rows } = await pool.query(LOTES_SQL.replace('WHERE u.lote_codigo', 'WHERE c.lote_codigo IS NOT NULL AND u.lote_codigo'), [null]);
  return rows.map((l) => comCalculo(l, agora)).filter((l) => l.prazo?.nivel && l.prazo.nivel !== 'normal').sort(porPrazo);
}

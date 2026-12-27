// Travas (bloqueios) de unidades: aplicar, listar e baixar (spec, seções 5.8, R-02 e R-05).
// O contador active_locks_count e a auditoria são mantidos por triggers do banco (V005 e V007).
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';

export const TIPOS_TRAVA = ['BLOQ_DTA', 'BLOQ_RFB', 'BLOQ_MAPA', 'BLOQ_ANVISA', 'BLOQ_AVARIA', 'BLOQ_LACRE', 'BLOQ_COMERCIAL',
  'BLOQ_PAGAMENTO', 'BLOQ_FRETE', 'BLOQ_ICMS', 'BLOQ_AFRMM', 'BLOQ_FMA'];
// Falta de pagamento, frete, impostos e abandono: só o administrador tira, com o comprovante ou o documento.
export const TRAVAS_SO_ADMIN = ['BLOQ_PAGAMENTO', 'BLOQ_FRETE', 'BLOQ_ICMS', 'BLOQ_AFRMM', 'BLOQ_FMA'];
// R-05: travas de órgão, de avaria e de lacre só podem ser baixadas por coordenador ou acima, com evidência.
export const TRAVAS_COM_EVIDENCIA = ['BLOQ_RFB', 'BLOQ_ANVISA', 'BLOQ_MAPA', 'BLOQ_AVARIA', 'BLOQ_LACRE'];
export const PAPEIS_BAIXA_CONTROLADA = ['COORDENADOR', 'ADMIN'];

const MAX_TEXTO = 500;

function invalido(detail) {
  return new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail });
}

function texto(valor, campo, obrigatorio) {
  const t = typeof valor === 'string' ? valor.trim() : '';
  if (obrigatorio && !t) throw invalido(`${campo} é obrigatório.`);
  if (t.length > MAX_TEXTO) throw invalido(`${campo} passou de ${MAX_TEXTO} caracteres.`);
  return t || null;
}

export function parseNovaTrava(body) {
  const tipo = body?.tipo;
  if (!TIPOS_TRAVA.includes(tipo)) throw invalido('Tipo de trava inválido.');
  // Avaria nunca é só uma trava: precisa de foto, motivo, peso e medidas.
  if (tipo === 'BLOQ_AVARIA') throw new DomainError({ status: 400, code: 'USE_REGISTRO_DE_AVARIA', title: 'Avaria precisa de foto, motivo, peso e medidas. Use Coletor > Registrar avaria' });
  return {
    tipo,
    referencia: texto(body.referencia, 'Referência', false),
    motivo: texto(body.motivo, 'Motivo', true),
    evidencia: texto(body.evidencia, 'Evidência', false),
  };
}

export function parseBaixa(body) {
  return { motivo: texto(body?.motivo, 'Motivo da baixa', true), evidencia: texto(body?.evidencia, 'Evidência', false) };
}

export async function aplicarTrava(lpn, dados, ator) {
  // Estas são do lote: bipar uma etiqueta trava o lote inteiro.
  if (TRAVAS_SO_ADMIN.includes(dados.tipo)) {
    const { rows } = await pool.query("SELECT lote_codigo AS lote FROM inventory_units WHERE lpn = $1 AND status NOT IN ('EXPEDIDA', 'CANCELADA')", [lpn]);
    if (rows[0]?.lote) return { lpn, ...await travarLote(rows[0].lote, dados, ator) };
  }
  return inTransaction(ator, async (client) => {
    const { rows } = await client.query('SELECT id, status FROM inventory_units WHERE lpn = $1 FOR UPDATE', [lpn]);
    if (rows.length === 0) throw new DomainError({ status: 404, code: 'LPN_DESCONHECIDO', title: 'Etiqueta não encontrada' });
    if (rows[0].status === 'CANCELADA') {
      // A trava precisa ir para a etiqueta que está na carga, senão ela ficaria livre para sair.
      const { rows: novas } = await client.query("SELECT lpn FROM inventory_units WHERE lpn_anterior = $1 AND status <> 'CANCELADA' ORDER BY lpn", [lpn]);
      const onde = novas.length > 0 ? ` e foi trocada por ${novas.map((n) => n.lpn).join(', ')}. Bloqueie a etiqueta nova` : '';
      throw new DomainError({ status: 409, code: 'ETIQUETA_CANCELADA', title: `A etiqueta ${lpn} está cancelada${onde}` });
    }
    try {
      const { rows: criada } = await client.query(
        `INSERT INTO unit_locks (unit_id, lock_type, reference_code, reason, evidence_url, applied_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [rows[0].id, dados.tipo, dados.referencia, dados.motivo, dados.evidencia, ator.login],
      );
      return { id: criada[0].id, lpn, tipo: dados.tipo };
    } catch (error) {
      if (error.code === '23505') {
        throw new DomainError({ status: 409, code: 'TRAVA_DUPLICADA', title: 'Já existe trava ativa deste tipo e referência nesta etiqueta' });
      }
      throw error;
    }
  });
}

export async function listarTravasAtivas() {
  const { rows } = await pool.query(
    `SELECT l.id, u.lpn, u.lote_codigo AS lote, s.slot_code AS endereco, l.lock_type AS tipo,
            l.reference_code AS referencia, l.reason AS motivo, l.evidence_url AS evidencia,
            l.applied_by AS "aplicadaPor", l.applied_at AS "aplicadaEm", saida.placa, saida.doca
     FROM unit_locks l
     JOIN inventory_units u ON u.id = l.unit_id
     LEFT JOIN warehouse_slots s ON s.id = u.current_slot_id
     LEFT JOIN LATERAL (SELECT la.plate AS placa, la.dock_code AS doca FROM appointment_items ai JOIN load_appointments la ON la.id = ai.appointment_id
                        WHERE ai.unit_id = u.id AND la.status NOT IN ('FINALIZADO', 'NO_SHOW', 'CANCELADO') ORDER BY la.scheduled_window_at LIMIT 1) saida ON TRUE
     WHERE l.is_active AND u.status <> 'EXPEDIDA'
     ORDER BY l.applied_at DESC`,
  );
  return rows;
}

const BAIXAR_SQL = `UPDATE unit_locks SET is_active = FALSE, released_by = $2, released_at = NOW(), unlock_reason = $3, evidence_url = COALESCE($4, evidence_url) WHERE id = ANY($1::uuid[])`;

function conferirBaixa(tipo, dados, papel) {
  if (TRAVAS_SO_ADMIN.includes(tipo) && papel !== 'ADMIN') {
    throw new DomainError({ status: 403, code: 'PERFIL_SEM_PERMISSAO', title: 'Esta trava só pode ser tirada pelo administrador' });
  }
  if (TRAVAS_COM_EVIDENCIA.includes(tipo) && !PAPEIS_BAIXA_CONTROLADA.includes(papel)) {
    throw new DomainError({ status: 403, code: 'PERFIL_SEM_PERMISSAO', title: 'Trava de órgão, avaria ou lacre só pode ser baixada por coordenador ou administrador' });
  }
  if ([...TRAVAS_SO_ADMIN, ...TRAVAS_COM_EVIDENCIA].includes(tipo) && !dados.evidencia) throw invalido('Esta trava exige evidência (link ou número do documento de liberação).');
}

export async function baixarTrava(id, dados, ator, papel) {
  const { rows: [doLote] } = await pool.query(
    `SELECT k.lock_type AS tipo, u.lote_codigo AS lote FROM unit_locks k JOIN inventory_units u ON u.id = k.unit_id
     WHERE k.id = $1 AND k.is_active AND u.lote_codigo IS NOT NULL AND k.lock_type::text = ANY($2)`, [id, TRAVAS_SO_ADMIN]);
  if (doLote) return { id, baixada: true, ...await baixarTravaDoLote(doLote.lote, doLote.tipo, dados, ator, papel) };
  return inTransaction(ator, async (client) => {
    const { rows } = await client.query('SELECT id, lock_type, is_active FROM unit_locks WHERE id = $1 FOR UPDATE', [id]);
    if (rows.length === 0) throw new DomainError({ status: 404, code: 'TRAVA_NAO_ENCONTRADA', title: 'Trava não encontrada' });
    const trava = rows[0];
    if (!trava.is_active) throw new DomainError({ status: 409, code: 'TRAVA_JA_BAIXADA', title: 'Esta trava já foi baixada' });
    conferirBaixa(trava.lock_type, dados, papel);
    await client.query(BAIXAR_SQL, [[id], ator.login, dados.motivo, dados.evidencia]);
    return { id, baixada: true };
  });
}

// Falta de pagamento, impostos e abandono são do lote inteiro: trava e baixa todas as etiquetas dele de uma vez.
const NO_ARMAZEM = "status NOT IN ('EXPEDIDA', 'CANCELADA')";

export async function travarLote(lote, dados, ator) {
  return inTransaction(ator, async (client) => {
    const { rows: unidades } = await client.query(`SELECT id FROM inventory_units WHERE lote_codigo = $1 AND ${NO_ARMAZEM} ORDER BY id FOR UPDATE`, [lote]);
    if (unidades.length === 0) throw new DomainError({ status: 404, code: 'LOTE_NAO_ENCONTRADO', title: `O lote ${lote} não tem carga no armazém` });
    const { rowCount } = await client.query(
      `INSERT INTO unit_locks (unit_id, lock_type, reference_code, reason, evidence_url, applied_by)
       SELECT x, $2::lock_type, $3, $4, $5, $6 FROM unnest($1::uuid[]) x
       WHERE NOT EXISTS (SELECT 1 FROM unit_locks k WHERE k.unit_id = x AND k.is_active AND k.lock_type = $2::lock_type)`,
      [unidades.map((u) => u.id), dados.tipo, dados.referencia, dados.motivo, dados.evidencia, ator.login],
    );
    if (rowCount === 0) throw new DomainError({ status: 409, code: 'TRAVA_DUPLICADA', title: `O lote ${lote} já está com esta trava` });
    return { lote, tipo: dados.tipo, etiquetas: rowCount };
  });
}

export async function baixarTravaDoLote(lote, tipo, dados, ator, papel) {
  // Avaria é conferida etiqueta por etiqueta, com as fotos.
  if (!TIPOS_TRAVA.includes(tipo) || tipo === 'BLOQ_AVARIA') throw invalido('Tipo de trava inválido.');
  conferirBaixa(tipo, dados, papel);
  return inTransaction(ator, async (client) => {
    const { rows } = await client.query(
      `SELECT k.id FROM unit_locks k JOIN inventory_units u ON u.id = k.unit_id WHERE u.lote_codigo = $1 AND k.lock_type = $2::lock_type AND k.is_active ORDER BY k.id FOR UPDATE OF k`, [lote, tipo]);
    if (rows.length === 0) throw new DomainError({ status: 409, code: 'TRAVA_JA_BAIXADA', title: 'Esta trava já foi baixada' });
    await client.query(BAIXAR_SQL, [rows.map((t) => t.id), ator.login, dados.motivo, dados.evidencia]);
    return { lote, tipo, etiquetas: rows.length };
  });
}

// Travas (bloqueios) de unidades: aplicar, listar e baixar (spec, seções 5.8, R-02 e R-05).
// O contador active_locks_count e a auditoria são mantidos por triggers do banco (V005 e V007).
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';

export const TIPOS_TRAVA = ['BLOQ_DTA', 'BLOQ_RFB', 'BLOQ_MAPA', 'BLOQ_ANVISA', 'BLOQ_AVARIA', 'BLOQ_LACRE', 'BLOQ_COMERCIAL'];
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
     WHERE l.is_active
     ORDER BY l.applied_at DESC`,
  );
  return rows;
}

export async function baixarTrava(id, dados, ator, papel) {
  return inTransaction(ator, async (client) => {
    const { rows } = await client.query('SELECT id, lock_type, is_active FROM unit_locks WHERE id = $1 FOR UPDATE', [id]);
    if (rows.length === 0) throw new DomainError({ status: 404, code: 'TRAVA_NAO_ENCONTRADA', title: 'Trava não encontrada' });
    const trava = rows[0];
    if (!trava.is_active) throw new DomainError({ status: 409, code: 'TRAVA_JA_BAIXADA', title: 'Esta trava já foi baixada' });
    if (TRAVAS_COM_EVIDENCIA.includes(trava.lock_type)) {
      if (!PAPEIS_BAIXA_CONTROLADA.includes(papel)) {
        throw new DomainError({ status: 403, code: 'PERFIL_SEM_PERMISSAO', title: 'Trava de órgão, avaria ou lacre só pode ser baixada por coordenador ou administrador' });
      }
      if (!dados.evidencia) throw invalido('Esta trava exige evidência (link ou número do documento de liberação).');
    }
    await client.query(
      `UPDATE unit_locks
       SET is_active = FALSE, released_by = $2, released_at = NOW(), unlock_reason = $3,
           evidence_url = COALESCE($4, evidence_url)
       WHERE id = $1`,
      [id, ator.login, dados.motivo, dados.evidencia],
    );
    return { id, baixada: true };
  });
}

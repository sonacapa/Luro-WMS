// Consulta do registro de ações, da mais recente para a mais antiga, em páginas.
import { pool } from '../db.js';

const POR_PAGINA = 100;

// Grupos do filtro de ação. Acessos: entrar, sair e senha. Negadas: o que o sistema recusou.
const ACESSOS = "(a.action LIKE 'LOGIN%' OR a.action IN ('LOGOUT', 'SENHA_TROCADA', 'SENHA_REDEFINIDA'))";
const NEGADAS = "a.action IN ('OPERACAO_NEGADA', 'LOGIN_FAILED', 'LOGIN_BLOQUEADO', 'RETIDO_POR_TRAVA')";
const GRUPOS = { operacoes: `NOT ${ACESSOS} AND NOT ${NEGADAS}`, negadas: NEGADAS, acessos: ACESSOS, posicoes: "a.action = 'POSICAO_COM_MAIS_DE_UMA_ETIQUETA'" };

export async function listarAcoes({ busca, antes, acao, de, ate }) {
  const filtro = busca ? `%${busca.replace(/[\\%_]/g, '\\$&')}%` : null;
  const { rows } = await pool.query(
    `SELECT a.id::text AS id, a.occurred_at AS quando, a.actor_user AS quem, a.actor_name AS nome, a.device_id AS dispositivo,
            a.action AS acao, a.details AS detalhes,
            CASE a.entity WHEN 'unit_locks' THEN u.lpn WHEN 'app_users' THEN COALESCE(p.login, a.entity_id) WHEN 'collector_operations' THEN NULL
                 ELSE COALESCE(a.details->>'lpn', a.entity_id) END AS item
     FROM audit_logs a
     LEFT JOIN inventory_units u ON u.id = CASE WHEN a.entity = 'unit_locks' THEN (a.details->>'unit_id')::uuid END
     LEFT JOIN app_users p ON a.entity = 'app_users' AND p.id::text = a.entity_id
     WHERE ($1::bigint IS NULL OR a.id < $1)
       AND ($2::text IS NULL OR a.actor_user ILIKE $2 OR a.actor_name ILIKE $2 OR a.entity_id ILIKE $2 OR u.lpn ILIKE $2 OR a.details::text ILIKE $2)
       AND ($3::date IS NULL OR a.occurred_at >= $3::date::timestamp AT TIME ZONE 'America/Sao_Paulo')
       AND ($4::date IS NULL OR a.occurred_at < ($4::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')
       ${Object.hasOwn(GRUPOS, acao ?? '') ? `AND ${GRUPOS[acao]}` : ''}
     ORDER BY a.id DESC LIMIT ${POR_PAGINA + 1}`,
    [antes, filtro, de ?? null, ate ?? null],
  );
  return { acoes: rows.slice(0, POR_PAGINA), temMais: rows.length > POR_PAGINA };
}

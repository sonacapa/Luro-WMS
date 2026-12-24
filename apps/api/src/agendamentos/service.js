// Agendamentos (painel): criar, listar, chamar para doca, marcar não comparecimento e fechar (spec, seções 7 e R-04).
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { OCUPA_POSICAO_SQL, auditar } from '../coletor/service.js';
import { lotePendente } from '../desova/pendencias.js';

const PLACA_PATTERN = /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/;
const MAX_TEXTO = 80;

function invalido(detail) {
  return new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail });
}
function naoEncontrado(codigo) {
  return new DomainError({ status: 404, code: 'AGENDAMENTO_NAO_ENCONTRADO', title: 'Agendamento não encontrado', detail: codigo });
}
function texto(v, max = MAX_TEXTO) {
  const t = typeof v === 'string' ? v.trim() : '';
  return t ? t.slice(0, max) : null;
}

export function parseNovoAgendamento(body) {
  const placa = (texto(body?.placa, 10) ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!PLACA_PATTERN.test(placa)) throw invalido('Placa inválida (ex.: ABC1D23 ou ABC1234).');
  const quando = new Date(body?.agendadoPara);
  if (Number.isNaN(quando.getTime())) throw invalido('Informe a data e a hora do agendamento.');
  const lotes = Array.isArray(body?.lotes) ? body.lotes.map((l) => texto(l, 40)).filter(Boolean) : [];
  return {
    placa, quando,
    transportadora: texto(body.transportadora), veiculo: texto(body.veiculo, 30), doca: texto(body.doca, 20)?.toUpperCase() ?? null,
    lotes,
  };
}

// Cria o agendamento e reserva as etiquetas disponíveis dos lotes informados (sem passar das que existem).
export function criarAgendamento(dados, ator) {
  return inTransaction(ator, async (client) => {
    // Próximo número do ano: maior já usado + 1 (não repete mesmo que algum agendamento seja apagado).
    const ano = new Date().getFullYear();
    await client.query("SELECT pg_advisory_xact_lock(hashtext('agendamento-sequencia'))");
    const { rows: seq } = await client.query(
      `SELECT COALESCE(MAX(substring(appointment_code FROM '^AGD-[0-9]{4}-([0-9]+)$')::int), 0) + 1 AS n
       FROM load_appointments WHERE appointment_code LIKE $1`,
      [`AGD-${ano}-%`],
    );
    const codigo = `AGD-${ano}-${String(seq[0].n).padStart(5, '0')}`;
    const { rows } = await client.query(
      `INSERT INTO load_appointments (appointment_code, plate, dock_code, status, scheduled_window_at, transportadora, veiculo)
       VALUES ($1, $2, $3, 'AGENDADO', $4, $5, $6) RETURNING id`,
      [codigo, dados.placa, dados.doca, dados.quando, dados.transportadora, dados.veiculo],
    );
    let etiquetas = 0;
    for (const lote of dados.lotes) {
      const { rows: unidades } = await client.query(
        `SELECT u.id FROM inventory_units u
         WHERE u.lote_codigo = $1 AND u.status = 'DISPONIVEL' AND u.active_locks_count = 0
           AND NOT EXISTS (SELECT 1 FROM appointment_items ai WHERE ai.unit_id = u.id)
         FOR UPDATE`,
        [lote],
      );
      // Depois de travar as etiquetas: enxerga a desconsolidação que terminou enquanto este pedido esperava.
      const { rowCount: desconsolidado } = await client.query('SELECT 1 FROM devanning_lots WHERE lote_codigo = $1 AND deconsolidated_at IS NOT NULL', [lote]);
      if (desconsolidado > 0) throw invalido(`O lote ${lote} foi desconsolidado. Agende pelos lotes dos BLs house.`);
      if (await lotePendente(client, lote)) throw invalido(`O lote ${lote} está pendente de regularização e não pode sair.`);
      if (unidades.length === 0) throw invalido(`Lote ${lote} não tem etiquetas disponíveis.`);
      for (const u of unidades) {
        await client.query("UPDATE inventory_units SET status = 'RESERVADA_CARGA', updated_at = NOW() WHERE id = $1", [u.id]);
        await client.query('INSERT INTO appointment_items (appointment_id, unit_id, expected_qty, picked_qty) VALUES ($1, $2, 1, 0)', [rows[0].id, u.id]);
        etiquetas += 1;
      }
    }
    await auditar(client, 'load_appointments', codigo, 'AGENDAMENTO_CRIADO', ator, null, { placa: dados.placa, lotes: dados.lotes, etiquetas });
    return { agendamento: codigo, etiquetas };
  });
}

// O que pode ser escolhido ao agendar: lotes com etiqueta livre para sair (mesmas regras da criação) e docas já usadas.
export async function opcoesDeAgendamento() {
  const [lotes, docas] = await Promise.all([
    pool.query(
      `SELECT u.lote_codigo AS lote, COUNT(*)::int AS etiquetas, MIN(l.consignee_name) AS consignatario
       FROM inventory_units u LEFT JOIN devanning_lots l ON l.lote_codigo = u.lote_codigo
       WHERE u.lote_codigo IS NOT NULL AND u.status = 'DISPONIVEL' AND u.active_locks_count = 0
         AND NOT EXISTS (SELECT 1 FROM appointment_items ai WHERE ai.unit_id = u.id)
         AND NOT EXISTS (SELECT 1 FROM devanning_lots d WHERE d.lote_codigo = u.lote_codigo AND d.deconsolidated_at IS NOT NULL)
         AND NOT EXISTS (SELECT 1 FROM devanning_requests p JOIN devanning_lots d ON d.id = p.lot_id WHERE d.lote_codigo = u.lote_codigo AND p.status = 'ABERTA')
       GROUP BY u.lote_codigo ORDER BY u.lote_codigo`,
    ),
    pool.query('SELECT DISTINCT dock_code AS doca FROM load_appointments WHERE dock_code IS NOT NULL ORDER BY 1'),
  ]);
  return { lotes: lotes.rows, docas: docas.rows.map((d) => d.doca) };
}

export async function listarAgendamentos() {
  const { rows } = await pool.query(
    `SELECT la.appointment_code AS agendamento, la.plate AS placa, la.transportadora, la.veiculo, la.dock_code AS doca,
            la.status, la.scheduled_window_at AS "agendadoPara", la.loading_started_by AS "iniciadoPor",
            COUNT(ai.id)::int AS etiquetas,
            COUNT(ai.id) FILTER (WHERE ai.picked_qty >= ai.expected_qty)::int AS coletadas,
            COUNT(ai.id) FILTER (WHERE u.active_locks_count > 0)::int AS travadas
     FROM load_appointments la
     LEFT JOIN appointment_items ai ON ai.appointment_id = la.id
     LEFT JOIN inventory_units u ON u.id = ai.unit_id
     WHERE la.status <> 'CANCELADO'
       AND (la.status <> 'FINALIZADO' OR (la.loading_finished_at AT TIME ZONE 'America/Sao_Paulo')::date = (NOW() AT TIME ZONE 'America/Sao_Paulo')::date)
     GROUP BY la.id ORDER BY la.scheduled_window_at`,
  );
  return rows;
}

async function agenda(client, codigo) {
  const { rows } = await client.query('SELECT id, status, plate FROM load_appointments WHERE appointment_code = $1 FOR UPDATE', [codigo]);
  if (rows.length === 0) throw naoEncontrado(codigo);
  return rows[0];
}

function statusErrado(atual, esperado) {
  return new DomainError({ status: 409, code: 'STATUS_INVALIDO', title: `O agendamento está ${atual}; esta ação exige ${esperado}.` });
}

export function chamarParaDoca(codigo, doca, ator) {
  return inTransaction(ator, async (client) => {
    const a = await agenda(client, codigo);
    if (a.status !== 'NO_PATIO') throw statusErrado(a.status, 'NO_PATIO');
    await client.query(
      "UPDATE load_appointments SET status = 'EM_DOCA', called_to_dock_at = NOW(), dock_code = COALESCE($2, dock_code), updated_at = NOW() WHERE id = $1",
      [a.id, doca],
    );
    await auditar(client, 'load_appointments', codigo, 'CHAMADO_PARA_DOCA', ator, null, { doca });
    return { agendamento: codigo, status: 'EM_DOCA' };
  });
}

export function marcarNoShow(codigo, ator) {
  return inTransaction(ator, async (client) => {
    const a = await agenda(client, codigo);
    if (a.status !== 'AGENDADO') throw statusErrado(a.status, 'AGENDADO');
    await client.query("UPDATE load_appointments SET status = 'NO_SHOW', updated_at = NOW() WHERE id = $1", [a.id]);
    // Libera as etiquetas reservadas que ainda não foram carregadas.
    await client.query(
      `UPDATE inventory_units SET status = 'DISPONIVEL', updated_at = NOW()
       WHERE status = 'RESERVADA_CARGA' AND id IN (SELECT unit_id FROM appointment_items WHERE appointment_id = $1)`,
      [a.id],
    );
    await auditar(client, 'load_appointments', codigo, 'NAO_COMPARECEU', ator, null, {});
    return { agendamento: codigo, status: 'NO_SHOW' };
  });
}

// R-04 (regra de ouro): só fecha com 0 etiquetas pendentes e 0 travas. Com trava, o agendamento fica RETIDO.
export function fecharAgendamento(codigo, ator) {
  return inTransaction(ator, async (client) => {
    const a = await agenda(client, codigo);
    if (!['CARREGANDO', 'CONFERIDO', 'RETIDO_BLOQUEIO'].includes(a.status)) throw statusErrado(a.status, 'carregamento iniciado');
    const { rows } = await client.query(
      `SELECT COUNT(*) FILTER (WHERE ai.picked_qty < ai.expected_qty)::int AS pendentes,
              COUNT(*) FILTER (WHERE u.active_locks_count > 0)::int AS travadas
       FROM appointment_items ai JOIN inventory_units u ON u.id = ai.unit_id WHERE ai.appointment_id = $1`,
      [a.id],
    );
    const { pendentes, travadas } = rows[0];
    if (travadas > 0) {
      await client.query("UPDATE load_appointments SET status = 'RETIDO_BLOQUEIO', updated_at = NOW() WHERE id = $1", [a.id]);
      await auditar(client, 'load_appointments', codigo, 'RETIDO_POR_TRAVA', ator, null, { travadas });
      return { agendamento: codigo, resultado: 'DENY', motivo: 'TRAVA_ATIVA', mensagem: `${travadas} etiqueta(s) com trava ativa. Agendamento retido.` };
    }
    if (pendentes > 0) {
      return { agendamento: codigo, resultado: 'DENY', motivo: 'ETIQUETAS_PENDENTES', mensagem: `Faltam ${pendentes} etiqueta(s) para carregar.` };
    }
    await client.query(
      "UPDATE load_appointments SET status = 'FINALIZADO', loading_finished_at = COALESCE(loading_finished_at, NOW()), updated_at = NOW() WHERE id = $1",
      [a.id],
    );
    const { rowCount } = await client.query(
      `UPDATE inventory_units SET status = 'EXPEDIDA', current_slot_id = NULL, last_movement_at = NOW(), updated_at = NOW()
       WHERE status = 'CARREGADA' AND id IN (SELECT unit_id FROM appointment_items WHERE appointment_id = $1)`,
      [a.id],
    );
    await auditar(client, 'load_appointments', codigo, 'AGENDAMENTO_FECHADO', ator, null, { expedidas: rowCount });
    return { agendamento: codigo, resultado: 'ALLOW', mensagem: `Agendamento fechado. ${rowCount} etiqueta(s) expedida(s).` };
  });
}

// Voltar ao status anterior (teste e correção; só administrador). Uma etapa por vez, tudo registrado na auditoria.
// Etiqueta trocada ou de BL desconsolidado não volta a ser reservada: o agendamento ficaria preso.
async function recusarItensDesconsolidados(client, agendamentoId) {
  await client.query('SELECT id FROM inventory_units WHERE id IN (SELECT unit_id FROM appointment_items WHERE appointment_id = $1) ORDER BY id FOR UPDATE', [agendamentoId]);
  const { rowCount } = await client.query(
    `SELECT 1 FROM appointment_items ai JOIN inventory_units u ON u.id = ai.unit_id LEFT JOIN devanning_lots l ON l.id = u.devanning_lot_id
     WHERE ai.appointment_id = $1 AND (u.status = 'CANCELADA' OR l.deconsolidated_at IS NOT NULL)`,
    [agendamentoId],
  );
  if (rowCount > 0) throw new DomainError({ status: 409, code: 'CARGA_DESCONSOLIDADA', title: 'A carga deste agendamento foi desconsolidada depois. Crie outro agendamento com os lotes dos BLs house.' });
}

export function reverterAgendamento(codigo, ator) {
  return inTransaction(ator, async (client) => {
    const { rows } = await client.query(
      'SELECT id, status, called_to_dock_at FROM load_appointments WHERE appointment_code = $1 FOR UPDATE', [codigo]);
    if (rows.length === 0) throw naoEncontrado(codigo);
    const a = rows[0];
    const itens = 'SELECT unit_id FROM appointment_items WHERE appointment_id = $1';
    let para;
    switch (a.status) {
      case 'FINALIZADO':
        para = 'CONFERIDO';
        // Volta para a posição de onde saiu no carregamento.
        await client.query(
          `UPDATE inventory_units u SET status = 'CARREGADA', updated_at = NOW(),
                  current_slot_id = (SELECT m.from_slot_id FROM unit_movements m WHERE m.unit_id = u.id AND m.movement_type = 'CARGA' ORDER BY m.id DESC LIMIT 1)
           WHERE u.status = 'EXPEDIDA' AND u.id IN (${itens})`, [a.id]);
        break;
      case 'CONFERIDO':
        para = 'CARREGANDO';
        await client.query('UPDATE load_appointments SET loading_finished_at = NULL WHERE id = $1', [a.id]);
        break;
      case 'CARREGANDO':
        para = a.called_to_dock_at ? 'EM_DOCA' : 'NO_PATIO';
        await client.query('UPDATE appointment_items SET picked_qty = 0, picked_by = NULL, picked_at = NULL WHERE appointment_id = $1', [a.id]);
        // Se outro lote já ocupou a posição, a etiqueta volta sem endereço e precisa ser separada de novo.
        await client.query(
          `UPDATE inventory_units c SET current_slot_id = NULL
           FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id
           WHERE s.id = c.current_slot_id AND NOT z.sem_limite_posicao AND c.status = 'CARREGADA' AND c.id IN (${itens})
             AND EXISTS (SELECT 1 FROM inventory_units u WHERE u.current_slot_id = c.current_slot_id AND u.id <> c.id AND ${OCUPA_POSICAO_SQL} AND u.lote_codigo IS DISTINCT FROM c.lote_codigo)`, [a.id]);
        await client.query(`UPDATE inventory_units SET status = 'RESERVADA_CARGA', updated_at = NOW() WHERE status = 'CARREGADA' AND id IN (${itens})`, [a.id]);
        await client.query('UPDATE load_appointments SET loading_started_at = NULL, loading_started_by = NULL, loading_finished_at = NULL WHERE id = $1', [a.id]);
        break;
      case 'EM_DOCA':
        para = 'NO_PATIO';
        await client.query('UPDATE load_appointments SET called_to_dock_at = NULL WHERE id = $1', [a.id]);
        break;
      case 'NO_PATIO':
        para = 'AGENDADO';
        await client.query('UPDATE load_appointments SET arrived_at = NULL WHERE id = $1', [a.id]);
        break;
      case 'NO_SHOW':
        para = 'AGENDADO';
        await recusarItensDesconsolidados(client, a.id);
        await client.query(`UPDATE inventory_units SET status = 'RESERVADA_CARGA', updated_at = NOW() WHERE status = 'DISPONIVEL' AND id IN (${itens})`, [a.id]);
        break;
      case 'RETIDO_BLOQUEIO': {
        const { rows: p } = await client.query('SELECT COUNT(*) FILTER (WHERE picked_qty < expected_qty)::int AS n FROM appointment_items WHERE appointment_id = $1', [a.id]);
        para = p[0].n > 0 ? 'CARREGANDO' : 'CONFERIDO';
        break;
      }
      default:
        throw new DomainError({ status: 409, code: 'SEM_STATUS_ANTERIOR', title: `O agendamento está ${a.status} e não tem status anterior.` });
    }
    await client.query('UPDATE load_appointments SET status = $2, updated_at = NOW() WHERE id = $1', [a.id, para]);
    await auditar(client, 'load_appointments', codigo, 'AGENDAMENTO_STATUS_REVERTIDO', ator, null, { de: a.status, para });
    return { agendamento: codigo, status: para, mensagem: `Agendamento voltou de ${a.status} para ${para}.` };
  });
}

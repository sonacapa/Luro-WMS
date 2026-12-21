// Regras do coletor (spec, seção 10 e 11). A validação roda no servidor, com travas de linha (FOR UPDATE),
// para que o coletor não consiga contornar as regras. Cada resposta de bipagem é ALLOW ou DENY com motivo.
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';

const RESULTADO_PERMITIDO = 'ALLOW';
// Regimes que só podem ficar em zona alfandegada (R-03). Mesma lista do trigger do banco.
const REGIMES_ALFANDEGADOS = ['DTA', 'IMPORTACAO', 'ENTREPOSTO', 'TRANSBORDO'];
// Status em que a unidade pode ser endereçada ou transferida.
const STATUS_PARA_ENDERECAR = ['DESOVA_PENDENTE', 'DISPONIVEL'];
const STATUS_PARA_TRANSFERIR = ['DISPONIVEL', 'RESERVADA_CARGA'];
const RESULTADO_NEGADO = 'DENY';

function negado(motivo, campo, mensagem) {
  return { resultado: RESULTADO_NEGADO, motivo, campo, mensagem };
}

function permitido(mensagem, extra = {}) {
  return { resultado: RESULTADO_PERMITIDO, mensagem, ...extra };
}

function normalizar(texto) {
  return typeof texto === 'string' ? texto.trim().toUpperCase() : '';
}

// Operação já feita com esta chave: devolve o resultado guardado (replay seguro).
async function resultadoGuardado(client, chave) {
  const { rows } = await client.query('SELECT result FROM collector_operations WHERE idempotency_key = $1', [chave]);
  return rows[0]?.result ?? null;
}

async function guardarResultado(client, chave, operacao, ator, dispositivo, resultado) {
  await client.query(
    `INSERT INTO collector_operations (idempotency_key, operation, actor_user, device_id, result)
     VALUES ($1, $2, $3, $4, $5)`,
    [chave, operacao, ator.login, dispositivo, JSON.stringify(resultado)],
  );
}

async function unidadePorLpn(client, lpn) {
  const { rows } = await client.query(
    `SELECT u.id, u.lpn, u.status, u.active_locks_count, u.customs_regime AS regime, u.current_slot_id,
            s.slot_code AS endereco
     FROM inventory_units u
     LEFT JOIN warehouse_slots s ON s.id = u.current_slot_id
     WHERE u.lpn = $1
     FOR UPDATE OF u`,
    [lpn],
  );
  return rows[0] ?? null;
}

async function posicaoPorCodigo(client, endereco) {
  const { rows } = await client.query(
    'SELECT id, slot_code, is_active FROM warehouse_slots WHERE slot_code = $1',
    [endereco],
  );
  return rows[0] ?? null;
}

async function zonaAlfandegada(client, slotId) {
  const { rows } = await client.query(
    'SELECT z.is_bonded FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id WHERE s.id = $1',
    [slotId],
  );
  return rows[0]?.is_bonded === true;
}

async function posicaoOcupada(client, slotId) {
  const { rowCount } = await client.query('SELECT 1 FROM inventory_units WHERE current_slot_id = $1', [slotId]);
  return rowCount > 0;
}

// Carregamento 3-way: doca, LPN e endereço precisam bater, em qualquer ordem de bipagem.
export function carregamento({ doca, lpn, endereco }, ator, chave, dispositivo) {
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;

    const resultado = await validarCarregamento(client, { doca: normalizar(doca), lpn: normalizar(lpn), endereco: normalizar(endereco) });
    if (resultado.resultado === RESULTADO_PERMITIDO) {
      await registrarCarregamento(client, resultado.agendamentoId, resultado.unidadeId, ator);
    }
    const { agendamentoId, unidadeId, ...publico } = resultado;
    await guardarResultado(client, chave, 'CARREGAMENTO', ator, dispositivo, publico);
    return publico;
  });
}

async function validarCarregamento(client, { doca, lpn, endereco }) {
  if (!doca || !lpn || !endereco) return negado('CAMPOS_VAZIOS', null, 'Bipe a doca, o LPN e o endereço.');

  const { rows: agendas } = await client.query(
    `SELECT id FROM load_appointments
     WHERE UPPER(dock_code) = $1 AND status IN ('EM_DOCA', 'CARREGANDO')
     FOR UPDATE`,
    [doca],
  );
  if (agendas.length === 0) return negado('SEM_AGENDAMENTO_NA_DOCA', 'doca', 'Não há carregamento em andamento nesta doca.');
  const agendamentoId = agendas[0].id;

  const unidade = await unidadePorLpn(client, lpn);
  if (!unidade) return negado('LPN_DESCONHECIDO', 'lpn', 'LPN não encontrado no sistema.');

  const { rows: itens } = await client.query(
    'SELECT expected_qty, picked_qty FROM appointment_items WHERE appointment_id = $1 AND unit_id = $2',
    [agendamentoId, unidade.id],
  );
  if (itens.length === 0) return negado('LPN_FORA_DO_AGENDAMENTO', 'lpn', 'Este LPN não está neste carregamento.');
  if (Number(itens[0].picked_qty) >= Number(itens[0].expected_qty)) {
    return negado('JA_CARREGADO', 'lpn', 'Este LPN já foi carregado.');
  }
  if (Number(unidade.active_locks_count) > 0) {
    return negado('UNIDADE_BLOQUEADA', 'lpn', 'LPN bloqueado. Não pode ser carregado.');
  }
  if (unidade.endereco === null) return negado('SEM_ENDERECO', 'endereco', 'LPN sem endereço no estoque.');
  if (normalizar(unidade.endereco) !== endereco) {
    return negado('ENDERECO_DIVERGENTE', 'endereco', `O LPN está em ${unidade.endereco}, não em ${endereco}.`);
  }

  return { ...permitido(`LPN ${lpn} carregado.`), agendamentoId, unidadeId: unidade.id };
}

async function registrarCarregamento(client, agendamentoId, unidadeId, ator) {
  await client.query(
    `UPDATE appointment_items SET picked_qty = expected_qty
     WHERE appointment_id = $1 AND unit_id = $2`,
    [agendamentoId, unidadeId],
  );
  await client.query(
    `UPDATE inventory_units SET status = 'CARREGADA', last_movement_at = NOW(), updated_at = NOW()
     WHERE id = $1`,
    [unidadeId],
  );
  await client.query(
    `UPDATE load_appointments
     SET status = 'CARREGANDO',
         loading_started_at = COALESCE(loading_started_at, NOW()),
         updated_at = NOW()
     WHERE id = $1 AND status = 'EM_DOCA'`,
    [agendamentoId],
  );
  const { rows } = await client.query(
    `SELECT COUNT(*) FILTER (WHERE picked_qty < expected_qty)::int AS faltando
     FROM appointment_items WHERE appointment_id = $1`,
    [agendamentoId],
  );
  if (rows[0].faltando === 0) {
    await client.query(
      `UPDATE load_appointments
       SET status = 'CONFERIDO', loading_finished_at = NOW(), updated_at = NOW()
       WHERE id = $1`,
      [agendamentoId],
    );
  }
  await client.query(
    `INSERT INTO unit_movements (unit_id, from_slot_id, to_slot_id, movement_type, actor_user)
     SELECT $1, current_slot_id, current_slot_id, 'CARGA', $2 FROM inventory_units WHERE id = $1`,
    [unidadeId, ator.login],
  );
}

// Sugestão de posição para endereçar: a primeira posição ativa e vazia, na ordem do código.
export async function sugerirPosicao() {
  const { rows } = await pool.query(
    `SELECT s.slot_code AS endereco
     FROM warehouse_slots s
     WHERE s.is_active AND s.slot_type = 'RACK'
       AND NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.current_slot_id = s.id)
     ORDER BY s.slot_code
     LIMIT 1`,
  );
  return rows[0]?.endereco ?? null;
}

// Endereçamento: unidade sem posição vai para uma posição vazia. A regra do alfandegado fica no banco (R-03).
export function enderecamento({ lpn, destino }, ator, chave, dispositivo) {
  return moverUnidade('ENDERECAMENTO', { lpn: normalizar(lpn), destino: normalizar(destino) }, ator, chave, dispositivo, {
    origemObrigatoria: false,
    movimento: 'PUTAWAY',
  });
}

// Transferência: a unidade sai da origem bipada e vai para uma posição vazia.
export function transferencia({ lpn, origem, destino }, ator, chave, dispositivo) {
  return moverUnidade('TRANSFERENCIA', {
    lpn: normalizar(lpn), origem: normalizar(origem), destino: normalizar(destino),
  }, ator, chave, dispositivo, { origemObrigatoria: true, movimento: 'TRANSFERENCIA' });
}

async function moverUnidade(operacao, entrada, ator, chave, dispositivo, { origemObrigatoria, movimento }) {
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;

    const resultado = await validarMovimento(client, entrada, origemObrigatoria);
    if (resultado.resultado === RESULTADO_PERMITIDO) {
      const ehEnderecamento = movimento === 'PUTAWAY';
      await client.query(
        `UPDATE inventory_units
         SET current_slot_id = $2,
             status = CASE WHEN $3 THEN 'DISPONIVEL' ELSE status END,
             last_movement_at = NOW(), updated_at = NOW()
         WHERE id = $1`,
        [resultado.unidadeId, resultado.destinoId, ehEnderecamento],
      );
      await client.query(
        `INSERT INTO unit_movements (unit_id, from_slot_id, to_slot_id, movement_type, idempotency_key, actor_user, device_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [resultado.unidadeId, resultado.origemId, resultado.destinoId, movimento, chave, ator.login, dispositivo],
      );
    }
    const { unidadeId, origemId, destinoId, ...publico } = resultado;
    await guardarResultado(client, chave, operacao, ator, dispositivo, publico);
    return publico;
  });
}

async function validarMovimento(client, { lpn, origem, destino }, origemObrigatoria) {
  if (!lpn || !destino || (origemObrigatoria && !origem)) {
    return negado('CAMPOS_VAZIOS', null, origemObrigatoria ? 'Bipe a origem, o LPN e o destino.' : 'Bipe o LPN e o destino.');
  }
  const unidade = await unidadePorLpn(client, lpn);
  if (!unidade) return negado('LPN_DESCONHECIDO', 'lpn', 'LPN não encontrado no sistema.');
  if (Number(unidade.active_locks_count) > 0) return negado('UNIDADE_BLOQUEADA', 'lpn', 'LPN bloqueado. Não pode ser movido.');
  const statusPermitidos = origemObrigatoria ? STATUS_PARA_TRANSFERIR : STATUS_PARA_ENDERECAR;
  if (!statusPermitidos.includes(unidade.status)) {
    return negado('STATUS_INVALIDO', 'lpn', `LPN com status ${unidade.status} não pode ser movido agora.`);
  }

  if (origemObrigatoria) {
    if (unidade.endereco === null) return negado('SEM_ENDERECO', 'origem', 'O LPN não está em nenhuma posição.');
    if (normalizar(unidade.endereco) !== origem) {
      return negado('ORIGEM_DIVERGENTE', 'origem', `O LPN está em ${unidade.endereco}, não em ${origem}.`);
    }
  } else if (unidade.endereco !== null) {
    return negado('JA_ENDERECADO', 'lpn', `Este LPN já está em ${unidade.endereco}.`);
  }

  const destinoPosicao = await posicaoPorCodigo(client, destino);
  if (!destinoPosicao || !destinoPosicao.is_active) return negado('DESTINO_INVALIDO', 'destino', 'Posição de destino não existe.');
  if (destinoPosicao.slot_code === unidade.endereco) return negado('MESMO_ENDERECO', 'destino', 'O destino é a própria posição do LPN.');
  if (await posicaoOcupada(client, destinoPosicao.id)) return negado('DESTINO_OCUPADO', 'destino', 'Esta posição já tem carga.');
  if (REGIMES_ALFANDEGADOS.includes(unidade.regime) && !(await zonaAlfandegada(client, destinoPosicao.id))) {
    return negado('REGIME_EXIGE_ZONA_ALFANDEGADA', 'destino', 'Carga alfandegada só pode ir para zona alfandegada.');
  }

  return {
    ...permitido(`LPN ${lpn} movido para ${destinoPosicao.slot_code}.`),
    unidadeId: unidade.id,
    origemId: unidade.current_slot_id,
    destinoId: destinoPosicao.id,
  };
}

// Busca: LPN mostra a posição; endereço mostra o que está nela.
export async function buscar(termo) {
  const t = normalizar(termo);
  if (!t) throw new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail: 'Informe um LPN ou endereço.' });
  const { rows: porLpn } = await pool.query(
    `SELECT u.lpn, u.status, u.customs_regime AS regime, u.lote_codigo AS lote, s.slot_code AS endereco
     FROM inventory_units u LEFT JOIN warehouse_slots s ON s.id = u.current_slot_id
     WHERE u.lpn = $1`,
    [t],
  );
  if (porLpn.length > 0) return { tipo: 'LPN', itens: porLpn };
  const { rows: porEndereco } = await pool.query(
    `SELECT u.lpn, u.status, u.customs_regime AS regime, u.lote_codigo AS lote, s.slot_code AS endereco
     FROM warehouse_slots s JOIN inventory_units u ON u.current_slot_id = s.id
     WHERE s.slot_code = $1`,
    [t],
  );
  return { tipo: 'ENDERECO', itens: porEndereco };
}

// Início: carregamentos de hoje que estão na doca ou ainda vão chegar.
export async function inicio() {
  const { rows } = await pool.query(
    `SELECT appointment_code AS agendamento, dock_code AS doca, plate AS placa,
            transportadora, veiculo, status, scheduled_window_at AS "agendadoPara"
     FROM load_appointments
     WHERE status NOT IN ('FINALIZADO', 'CANCELADO')
       AND (scheduled_window_at AT TIME ZONE 'America/Sao_Paulo')::date
           = (NOW() AT TIME ZONE 'America/Sao_Paulo')::date
     ORDER BY scheduled_window_at`,
  );
  return rows;
}

export { RESULTADO_PERMITIDO, RESULTADO_NEGADO };

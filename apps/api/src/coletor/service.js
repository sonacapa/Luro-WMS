// Regras do coletor (spec, seção 10 e 11). A validação roda no servidor, com travas de linha (FOR UPDATE),
// para que o coletor não consiga contornar as regras. Cada resposta de bipagem é ALLOW ou DENY com motivo.
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { AGENDA_ATIVA_SQL } from './agendaAtiva.js';
import { impedimentoDaTrava } from './avariada.js';

export const RESULTADO_PERMITIDO = 'ALLOW';
// Regimes que só podem ficar em zona alfandegada (R-03). Mesma lista do trigger do banco.
export const REGIMES_ALFANDEGADOS = ['DTA', 'IMPORTACAO', 'ENTREPOSTO', 'TRANSBORDO'];
// Código curto da posição, como no mapa: prateleira + posição (2 dígitos) + nível (2 dígitos). Ex.: A-0102.
// Prateleira que saiu do layout fica desativada por causa do histórico: ela usa o endereço completo e não tira o código curto da que está em uso.
export const CODIGO_CURTO_SQL = "CASE WHEN r.id IS NULL OR NOT r.is_active OR (SELECT COUNT(*) FROM warehouse_racks r2 WHERE r2.rack_code = r.rack_code AND r2.is_active) > 1 THEN s.slot_code ELSE r.rack_code || '-' || (CASE WHEN s.position_no < 10 THEN '0' || s.position_no ELSE s.position_no::text END) || LPAD(s.level_no::text, 2, '0') END";
const STATUS_PARA_ENDERECAR = ['DESOVA_PENDENTE', 'DISPONIVEL'];
const STATUS_PARA_TRANSFERIR = ['DISPONIVEL', 'RESERVADA_CARGA'];
const RESULTADO_NEGADO = 'DENY';
export const RESULTADO_CONFIRMAR = 'CONFIRMAR'; // Nada foi gravado: falta a pessoa dizer que quer continuar.
// Carga já embarcada não ocupa mais a posição, mesmo antes de o agendamento ser fechado.
export const OCUPA_POSICAO_SQL = "u.status NOT IN ('CARREGADA', 'EXPEDIDA', 'CANCELADA')";

export function negado(motivo, campo, mensagem) {
  return { resultado: RESULTADO_NEGADO, motivo, campo, mensagem };
}

export function permitido(mensagem, extra = {}) {
  return { resultado: RESULTADO_PERMITIDO, mensagem, ...extra };
}

function normalizar(texto) {
  return typeof texto === 'string' ? texto.trim().toUpperCase() : '';
}

// Operação já feita com esta chave: devolve o resultado guardado (replay seguro).
export async function resultadoGuardado(client, chave) {
  const { rows } = await client.query('SELECT result FROM collector_operations WHERE idempotency_key = $1', [chave]);
  return rows[0]?.result ?? null;
}

export async function guardarResultado(client, chave, operacao, ator, dispositivo, resultado) {
  await client.query(
    `INSERT INTO collector_operations (idempotency_key, operation, actor_user, device_id, result)
     VALUES ($1, $2, $3, $4, $5)`,
    [chave, operacao, ator.login, dispositivo, JSON.stringify(resultado)],
  );
  // O que foi negado também fica no registro: quem tentou, o quê e por que não pôde.
  if (resultado.resultado === 'DENY') {
    await auditar(client, 'collector_operations', chave, 'OPERACAO_NEGADA', ator, dispositivo, { operacao, motivo: resultado.motivo, mensagem: resultado.mensagem });
  }
}

export async function unidadePorLpn(client, lpn) {
  const { rows } = await client.query(
    `SELECT u.id, u.lpn, u.status, u.active_locks_count, u.aguarda_conferencia, u.customs_regime AS regime, u.current_slot_id, u.lote_codigo AS lote,
            ${CODIGO_CURTO_SQL} AS endereco
     FROM inventory_units u
     LEFT JOIN warehouse_slots s ON s.id = u.current_slot_id
     LEFT JOIN warehouse_racks r ON r.id = s.rack_id
     WHERE u.lpn = $1
     FOR UPDATE OF u`,
    [lpn],
  );
  return rows[0] ?? null;
}

export async function posicaoPorCodigo(client, endereco) {
  const { rows } = await client.query(
    `SELECT s.id, s.slot_code, ${CODIGO_CURTO_SQL} AS codigo_curto, s.is_active
     FROM warehouse_slots s LEFT JOIN warehouse_racks r ON r.id = s.rack_id
     WHERE s.slot_code = $1 OR ${CODIGO_CURTO_SQL} = $1`,
    [endereco],
  );
  return rows[0] ?? null;
}

export async function zonaAlfandegada(client, slotId) {
  const { rows } = await client.query(
    'SELECT z.is_bonded FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id WHERE s.id = $1',
    [slotId],
  );
  return rows[0]?.is_bonded === true;
}

// Registro de auditoria da operação: quem, quando (data e hora), o quê e de qual dispositivo.
export async function auditar(client, entidade, entidadeId, acao, ator, dispositivo, detalhes = {}) {
  await client.query(
    `INSERT INTO audit_logs (entity, entity_id, action, actor_user, actor_name, device_id, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [entidade, entidadeId, acao, ator.login, ator.name, dispositivo, JSON.stringify(detalhes)],
  );
}

const quantos = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const descrever = (jaTem) => jaTem.map((g) => `${quantos(g.etiquetas, 'etiqueta', 'etiquetas')} ${g.lote ? `do lote ${g.lote}` : 'sem lote'}${g.volumes ? ` (${quantos(g.volumes, 'volume', 'volumes')})` : ''}`).join(' e ');

// O que falta para a posição receber esta carga. O normal é uma etiqueta por posição. Se já há carga, a pessoa vê o lote e a quantidade
// e decide se continua: `confirmado` é quantas etiquetas ela viu, e se mudou nesse meio-tempo a pergunta volta. Área sem limite (Heap) não pergunta.
// Devolve { recusa } para negar ou perguntar, ou { jaTem } com o que a pessoa aceitou.
// A trava na posição faz dois coletores passarem um de cada vez, e impede guardar numa posição que o layout acabou de tirar.
export async function conferirPosicao(client, posicao, lote, confirmado = null) {
  const { rows: zona } = await client.query(
    'SELECT z.sem_limite_posicao, s.is_active FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id WHERE s.id = $1 FOR NO KEY UPDATE OF s',
    [posicao.id],
  );
  if (!zona[0]?.is_active) return { recusa: negado('DESTINO_INVALIDO', 'destino', 'Posição de destino não existe.') };
  if (zona[0].sem_limite_posicao) return { jaTem: [] };
  const { rows: jaTem } = await client.query(
    `SELECT u.lote_codigo AS lote, COUNT(*)::int AS etiquetas, SUM(u.volumes)::float AS volumes
     FROM inventory_units u WHERE u.current_slot_id = $1 AND ${OCUPA_POSICAO_SQL} GROUP BY u.lote_codigo ORDER BY u.lote_codigo NULLS LAST`,
    [posicao.id],
  );
  const etiquetas = jaTem.reduce((soma, g) => soma + g.etiquetas, 0);
  if (etiquetas === 0 || confirmado === etiquetas) return { jaTem };
  const outroLote = jaTem.some((g) => g.lote !== (lote ?? null));
  return {
    recusa: {
      resultado: RESULTADO_CONFIRMAR, motivo: 'POSICAO_COM_CARGA', campo: 'destino', etiquetas, jaTem, outroLote,
      mensagem: `A posição ${posicao.codigo_curto} já tem ${descrever(jaTem)}.${outroLote ? ` Vai misturar lotes: esta carga é ${lote ? `do lote ${lote}` : 'sem lote'}.` : ''} Quer guardar aqui mesmo assim?`,
    },
  };
}

// Fica no registro de ações e na trilha da etiqueta quem guardou numa posição que já tinha carga, e o que havia nela.
export async function registrarPosicaoDividida(client, { lpn, lote, posicao, jaTem }, ator, dispositivo) {
  if (jaTem.length === 0) return;
  await auditar(client, 'inventory_units', lpn, 'POSICAO_COM_MAIS_DE_UMA_ETIQUETA', ator, dispositivo, {
    posicao: posicao.codigo_curto, lote, jaTinha: descrever(jaTem), outroLote: jaTem.some((g) => g.lote !== (lote ?? null)) ? 'sim' : 'não',
  });
}

// Sugestões de posição: até `limite` posições livres do tipo pedido, na ordem do código.
// Zona sem limite (ex.: Heap) aparece sempre, porque recebe quantos itens forem preciso.
export async function sugerirPosicoes(tipo = 'RACK', limite = 5, rack = null) {
  const { rows } = await pool.query(
    `SELECT ${CODIGO_CURTO_SQL} AS endereco
     FROM warehouse_slots s
     JOIN warehouse_zones z ON z.id = s.zone_id
     LEFT JOIN warehouse_racks r ON r.id = s.rack_id
     WHERE s.is_active AND s.slot_type = $1
       AND (z.sem_limite_posicao OR NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.current_slot_id = s.id AND ${OCUPA_POSICAO_SQL}))
       AND ($3::text IS NULL OR r.rack_code = $3)
     ORDER BY s.level_no, s.position_no, s.slot_code
     LIMIT $2`,
    [tipo, limite, rack],
  );
  return rows.map((r) => r.endereco);
}

// Carga conferida que ainda não tem posição. Lote que ficou pela metade vem primeiro: alguém guardou uma parte e esqueceu o resto.
const LIMITE_SEM_POSICAO = 30;
export async function semPosicao() {
  const { rows } = await pool.query(
    `WITH falta AS (
       SELECT u.lpn, u.lote_codigo AS lote, ds.dock_code AS doca, u.volumes::float AS volumes, u.embalagem
       FROM inventory_units u LEFT JOIN devanning_sessions ds ON ds.id = u.devanning_session_id
       WHERE u.current_slot_id IS NULL AND NOT u.aguarda_conferencia AND u.active_locks_count = 0 AND u.status = ANY($1::unit_status[]))
     SELECT f.lpn AS etiqueta, f.lote, f.doca, f.volumes, f.embalagem, COALESCE(l.guardadas, 0) AS guardadas, COALESCE(l.total, 1) AS "totalDoLote"
     FROM falta f LEFT JOIN LATERAL (
       SELECT COUNT(*) FILTER (WHERE x.current_slot_id IS NOT NULL AND x.status NOT IN ('CARREGADA', 'EXPEDIDA'))::int AS guardadas, COUNT(*)::int AS total
       FROM inventory_units x WHERE x.lote_codigo = f.lote AND x.status <> 'CANCELADA') l ON TRUE
     ORDER BY COALESCE(l.guardadas, 0) > 0 DESC, f.lote NULLS LAST, f.lpn LIMIT ${LIMITE_SEM_POSICAO}`,
    [STATUS_PARA_ENDERECAR],
  );
  return rows;
}

// Consulta de posição: existe? em que tipo de área está? (usado para o ✓ do coletor)
export async function consultarPosicao(codigo) {
  const { rows } = await pool.query(
    `SELECT ${CODIGO_CURTO_SQL} AS "codigoCurto", s.slot_type AS "tipo", z.sem_limite_posicao AS "semLimite", s.is_active AS ativa
     FROM warehouse_slots s
     JOIN warehouse_zones z ON z.id = s.zone_id
     LEFT JOIN warehouse_racks r ON r.id = s.rack_id
     WHERE s.slot_code = $1 OR ${CODIGO_CURTO_SQL} = $1`,
    [codigo],
  );
  return rows[0] ? { existe: rows[0].ativa, ...rows[0] } : { existe: false };
}
// Endereçamento: unidade sem posição vai para uma posição vazia. A regra do alfandegado fica no banco (R-03).
// `semBipe`: a pessoa confirmou a posição sugerida na tela, sem ler a etiqueta da prateleira. Fica no registro de ações.
export function enderecamento({ lpn, destino, confirmado, semBipe = false }, ator, chave, dispositivo) {
  return moverUnidade('ENDERECAMENTO', { lpn: normalizar(lpn), destino: normalizar(destino), confirmado, semBipe }, ator, chave, dispositivo, {
    origemObrigatoria: false,
    movimento: 'PUTAWAY',
  });
}

// Transferência: a unidade sai da origem bipada e vai para uma posição vazia.
export function transferencia({ lpn, origem, destino, confirmado, semBipe = false }, ator, chave, dispositivo) {
  return moverUnidade('TRANSFERENCIA', {
    lpn: normalizar(lpn), origem: normalizar(origem), destino: normalizar(destino), confirmado, semBipe,
  }, ator, chave, dispositivo, { origemObrigatoria: true, movimento: 'TRANSFERENCIA' });
}

async function moverUnidade(operacao, entrada, ator, chave, dispositivo, { origemObrigatoria, movimento }) {
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;

    const resultado = await validarMovimento(client, entrada, origemObrigatoria);
    if (resultado.resultado === RESULTADO_CONFIRMAR) return resultado;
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
      await auditar(client, 'inventory_units', entrada.lpn, movimento === 'PUTAWAY' ? 'ENDERECADA' : 'TRANSFERIDA', ator, dispositivo, { destino: entrada.destino, ...(entrada.semBipe ? { posicao: 'confirmada na tela, sem bipe' } : {}) });
      await registrarPosicaoDividida(client, { lpn: entrada.lpn, ...resultado.divisao }, ator, dispositivo);
    }
    const { unidadeId, origemId, destinoId, divisao, ...publico } = resultado;
    await guardarResultado(client, chave, operacao, ator, dispositivo, publico);
    return publico;
  });
}

async function validarMovimento(client, { lpn, origem, destino, confirmado }, origemObrigatoria) {
  if (!lpn || !destino || (origemObrigatoria && !origem)) {
    return negado('CAMPOS_VAZIOS', null, origemObrigatoria ? 'Bipe a origem, o LPN e o destino.' : 'Bipe o LPN e o destino.');
  }
  const unidade = await unidadePorLpn(client, lpn);
  if (!unidade) return negado('LPN_DESCONHECIDO', 'lpn', 'LPN não encontrado no sistema.');
  if (unidade.aguarda_conferencia && unidade.status === 'DESOVA_PENDENTE') return negado('DESOVA_NAO_CONFERIDA', 'lpn', 'Etiqueta ainda não conferida na desova. Bipe na desova antes de endereçar.');
  const trava = await impedimentoDaTrava(client, unidade);
  if (trava) return negado(trava.motivo, 'lpn', trava.mensagem);
  const statusPermitidos = origemObrigatoria ? STATUS_PARA_TRANSFERIR : STATUS_PARA_ENDERECAR;
  if (!statusPermitidos.includes(unidade.status)) {
    return negado('STATUS_INVALIDO', 'lpn', `LPN com status ${unidade.status} não pode ser movido agora.`);
  }

  if (origemObrigatoria) {
    if (unidade.endereco === null) return negado('SEM_ENDERECO', 'origem', 'O LPN não está em nenhuma posição.');
    const origemPosicao = await posicaoPorCodigo(client, origem);
    if (!origemPosicao || origemPosicao.id !== unidade.current_slot_id) {
      return negado('ORIGEM_DIVERGENTE', 'origem', `O LPN está em ${unidade.endereco}, não em ${origem}.`);
    }
  } else if (unidade.endereco !== null) {
    return negado('JA_ENDERECADO', 'lpn', `Este LPN já está em ${unidade.endereco}.`);
  }

  const destinoPosicao = await posicaoPorCodigo(client, destino);
  if (!destinoPosicao || !destinoPosicao.is_active) return negado('DESTINO_INVALIDO', 'destino', 'Posição de destino não existe.');
  // A HEAP é só de quem separa: carga guardada lá pareceria pronta para o veículo sem estar.
  const { rowCount: deSeparacao } = await client.query("SELECT 1 FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id WHERE s.id = $1 AND z.zone_type = 'SEPARACAO'", [destinoPosicao.id]);
  if (deSeparacao > 0) return negado('SO_PARA_SEPARAR', 'destino', `${destinoPosicao.codigo_curto} é a área de separação. Só recebe carga pela tarefa Separar.`);
  if (destinoPosicao.id === unidade.current_slot_id) return negado('MESMO_ENDERECO', 'destino', 'O destino é a própria posição do LPN.');
  if (REGIMES_ALFANDEGADOS.includes(unidade.regime) && !(await zonaAlfandegada(client, destinoPosicao.id))) {
    return negado('REGIME_EXIGE_ZONA_ALFANDEGADA', 'destino', 'Carga alfandegada só pode ir para zona alfandegada.');
  }
  const { recusa, jaTem } = await conferirPosicao(client, destinoPosicao, unidade.lote, confirmado);
  if (recusa) return recusa;

  return {
    ...permitido(`LPN ${lpn} movido para ${destinoPosicao.codigo_curto}.`),
    unidadeId: unidade.id,
    origemId: unidade.current_slot_id,
    destinoId: destinoPosicao.id,
    divisao: { lote: unidade.lote, posicao: destinoPosicao, jaTem },
  };
}

const CARGA_SQL = `u.lpn, u.status, u.customs_regime AS regime, u.lote_codigo AS lote, ${CODIGO_CURTO_SQL} AS endereco, s.slot_code AS lugar, u.volumes::float AS volumes, u.embalagem,
            u.bl_number AS "houseBl", dl.consignee_name AS consignatario, u.aguarda_conferencia AS aguarda, u.active_locks_count AS travas,
            EXISTS (SELECT 1 FROM unit_locks k WHERE k.unit_id = u.id AND k.is_active AND k.lock_type <> 'BLOQ_AVARIA') AS "travaDeSaida",
            (SELECT json_build_object('volumes', SUM(x.volumes), 'etiquetas', COUNT(*)) FROM inventory_units x WHERE x.lote_codigo = u.lote_codigo AND x.status <> 'CANCELADA') AS "totalDoLote",
            (SELECT json_build_object('agendamento', la.appointment_code, 'placa', la.plate, 'doca', la.dock_code) FROM appointment_items ai JOIN load_appointments la ON la.id = ai.appointment_id
             WHERE ai.unit_id = u.id AND ${AGENDA_ATIVA_SQL} ORDER BY la.scheduled_window_at LIMIT 1) AS saida`;

// Números dos cards do coletor: carga conferida sem posição, veículos esperados hoje e veículos no terminal.
export async function resumoDoColetor() {
  const { rows } = await pool.query(
    `SELECT (SELECT COUNT(*) FROM inventory_units WHERE current_slot_id IS NULL AND NOT aguarda_conferencia AND status = ANY($1::unit_status[]))::int AS "semPosicao",
            (SELECT COUNT(*) FROM load_appointments WHERE status = 'AGENDADO'
               AND (scheduled_window_at AT TIME ZONE 'America/Sao_Paulo')::date = (NOW() AT TIME ZONE 'America/Sao_Paulo')::date)::int AS "aguardandoHoje"`,
    [STATUS_PARA_ENDERECAR],
  );
  return rows[0];
}

// Busca: LPN mostra a posição; endereço mostra o que está nela.
export async function buscar(termo) {
  const t = normalizar(termo);
  if (!t) throw new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail: 'Informe um LPN ou endereço.' });
  const { rows: porLpn } = await pool.query(
    `SELECT ${CARGA_SQL}, u.id, u.active_locks_count, ds.dta_expires_at AS "dtaVence",
            (ds.dta_expires_at IS NOT NULL AND ds.dta_expires_at < (NOW() AT TIME ZONE 'America/Sao_Paulo')::date) AS "dtaVencida"
     FROM inventory_units u LEFT JOIN warehouse_slots s ON s.id = u.current_slot_id
     LEFT JOIN warehouse_racks r ON r.id = s.rack_id
     LEFT JOIN devanning_sessions ds ON ds.id = u.devanning_session_id
     LEFT JOIN devanning_lots dl ON dl.id = u.devanning_lot_id
     WHERE u.lpn = $1`,
    [t],
  );
  if (porLpn.length > 0) {
    const [{ id, active_locks_count: travas, ...carga }] = porLpn;
    const impedimento = await impedimentoDaTrava(pool, { id, active_locks_count: travas });
    return { tipo: 'LPN', itens: [{ ...carga, impedimento: impedimento?.mensagem ?? null }] };
  }
  const { rows: porEndereco } = await pool.query(
    `SELECT ${CARGA_SQL}
     FROM warehouse_slots s JOIN inventory_units u ON u.current_slot_id = s.id
     LEFT JOIN devanning_lots dl ON dl.id = u.devanning_lot_id
     LEFT JOIN warehouse_racks r ON r.id = s.rack_id
     WHERE s.slot_code = $1 OR ${CODIGO_CURTO_SQL} = $1`,
    [t],
  );
  return { tipo: 'ENDERECO', itens: porEndereco };
}


// Quadras (prateleiras) com quantas posições livres cada uma tem, para o coletor escolher onde começar.
export async function listarQuadras() {
  const { rows } = await pool.query(
    `SELECT r.rack_code AS quadra,
            COUNT(s.id) FILTER (WHERE NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.current_slot_id = s.id AND ${OCUPA_POSICAO_SQL}))::int AS livres
     FROM warehouse_racks r JOIN warehouse_slots s ON s.rack_id = r.id
     WHERE r.is_active AND s.is_active
     GROUP BY r.rack_code ORDER BY r.rack_code`,
  );
  return rows;
}

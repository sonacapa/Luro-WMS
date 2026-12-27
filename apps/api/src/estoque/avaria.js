// Avaria encontrada no armazém (carga que já saiu da desova): registro completo de uma vez só, com foto, motivo, peso e medidas.
// A etiqueta fica marcada como avariada: pode mudar de posição e sai com o lote, com o termo de avaria. Se só parte está avariada, essa parte ganha outra etiqueta.
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { CODIGO_CURTO_SQL, auditar, guardarResultado, negado, permitido, resultadoGuardado } from '../coletor/service.js';
import { AGENDA_ATIVA_SQL } from '../coletor/agendaAtiva.js';
import { lerMedidas, recusaDaAvaria, separarAvariados } from '../desova/avaria.js';
import { deBase64, ehJpeg, miniaturaValida, txt } from '../desova/comum.js';

async function etiquetaDoEstoque(executor, lpn, travar = false) {
  const { rows } = await executor.query(
    `SELECT u.id, u.lpn, u.status, COALESCE(u.volumes, 1)::int AS volumes, u.current_slot_id AS "slotId", ${CODIGO_CURTO_SQL} AS endereco,
            u.lote_codigo AS lote, u.bl_number AS "houseBl", u.customs_regime AS regime, u.aguarda_conferencia AS aguarda, u.active_locks_count AS travas,
            l.consignee_name AS consignatario, d.container_no AS conteiner, d.status AS "statusDesova",
            EXISTS (SELECT 1 FROM unit_locks t WHERE t.unit_id = u.id AND t.is_active AND t.lock_type = 'BLOQ_AVARIA') AS "travadaPorAvaria"
     FROM inventory_units u
     LEFT JOIN devanning_lots l ON l.id = u.devanning_lot_id
     LEFT JOIN devanning_sessions d ON d.id = u.devanning_session_id
     LEFT JOIN warehouse_slots s ON s.id = u.current_slot_id
     LEFT JOIN warehouse_racks r ON r.id = s.rack_id
     WHERE u.lpn = $1 ${travar ? 'FOR UPDATE OF u' : ''}`,
    [lpn],
  );
  return rows[0] ?? null;
}

// Por que a avaria desta etiqueta não pode ser registrada aqui. Null quando pode.
function recusaDaEtiqueta(u, lpn) {
  if (!u) return negado('LPN_DESCONHECIDO', 'etiqueta', `Etiqueta ${lpn} não existe no sistema.`);
  if (u.status === 'CANCELADA') return negado('ETIQUETA_CANCELADA', 'etiqueta', `Etiqueta ${lpn} está cancelada. Bipe a etiqueta que está na carga.`);
  if (['CARREGADA', 'EXPEDIDA'].includes(u.status)) return negado('CARGA_JA_SAIU', 'etiqueta', `A carga da etiqueta ${lpn} já foi carregada.`);
  if (u.aguarda || (u.status === 'DESOVA_PENDENTE' && u.statusDesova === 'EM_ANDAMENTO')) {
    return negado('NA_DESOVA', 'etiqueta', `A etiqueta ${lpn} ainda está na desova. Registre a avaria na tela Desova.`);
  }
  return null;
}

function recusaDosDados(dados, foto, u) {
  if (!dados.tipoAvaria) return negado('TIPO_AVARIA_INVALIDO', 'tipoAvaria', 'Escolha o tipo de avaria.');
  const recusa = recusaDaAvaria(dados, u.volumes);
  if (recusa) return recusa;
  if (Object.values(lerMedidas(dados)).some((m) => m === null)) return negado('MEDIDAS_OBRIGATORIAS', 'peso', 'Informe o peso em kg e comprimento, largura e altura em cm.');
  if (!ehJpeg(foto)) return negado('FOTO_OBRIGATORIA', 'foto', 'Tire a foto da carga avariada.');
  if (u.travadaPorAvaria && Number(dados.quantidade) < u.volumes) {
    return negado('ETIQUETA_TRAVADA', 'quantidade', 'Esta etiqueta já está travada por avaria. Registre a etiqueta inteira ou peça para a coordenação liberar.');
  }
  return null;
}

export function registrarAvariaNoArmazem(codigo, dados, ator, chave, dispositivo) {
  const lpn = txt(codigo, 64)?.toUpperCase();
  const foto = deBase64(dados.foto);
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;
    const u = await etiquetaDoEstoque(client, lpn, true);
    const resultado = recusaDaEtiqueta(u, lpn) ?? recusaDosDados(dados, foto, u) ?? await gravar(client, u, dados, foto, ator, dispositivo);
    await guardarResultado(client, chave, 'AVARIA_ESTOQUE', ator, dispositivo, resultado);
    return resultado;
  });
}

async function gravar(client, u, dados, foto, ator, dispositivo) {
  const quantidade = Number(dados.quantidade);
  const motivo = txt(dados.observacao, 500);
  const separar = quantidade < u.volumes;
  // O lote sai inteiro: a parte avariada continua no mesmo agendamento da etiqueta original.
  const alvo = separar ? await separarAvariados(client, u, quantidade, { conteiner: u.conteiner, status: u.status, slotId: u.slotId }, ator, dispositivo) : u;
  if (separar) {
    await client.query(
      `INSERT INTO appointment_items (appointment_id, unit_id, expected_qty, picked_qty)
       SELECT ai.appointment_id, $2, 1, 0 FROM appointment_items ai JOIN load_appointments la ON la.id = ai.appointment_id WHERE ai.unit_id = $1 AND ${AGENDA_ATIVA_SQL}`, [u.id, alvo.id]);
  }
  const m = lerMedidas(dados);
  await client.query(
    `INSERT INTO unit_damages (unit_id, slot_id, damage_type, qty, notes, weight_kg, length_cm, width_cm, height_cm, photo_jpeg, reported_by, device_id, thumb_jpeg)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [alvo.id, u.slotId, dados.tipoAvaria, quantidade, motivo, m.peso, m.comprimento, m.largura, m.altura, foto, ator.login, dispositivo, miniaturaValida(deBase64(dados.miniatura))],
  );
  if (!u.travadaPorAvaria) {
    await client.query("INSERT INTO unit_locks (unit_id, lock_type, reason, applied_by) VALUES ($1, 'BLOQ_AVARIA', $2, $3)", [alvo.id, `Avaria no armazém: ${motivo}`, ator.login]);
  }
  await auditar(client, 'inventory_units', alvo.lpn, 'AVARIA_NO_ARMAZEM', ator, dispositivo, { tipo: dados.tipoAvaria, volumes: quantidade, motivo, endereco: u.endereco, ...m });
  const agendada = u.status === 'RESERVADA_CARGA' ? ' Ela continua no carregamento: entregue ao motorista o termo de avaria.' : '';
  return permitido(separar
    ? `Cole a etiqueta ${alvo.lpn} em ${quantidade} volume(s) avariado(s). Os outros ${u.volumes - quantidade} continuam na ${u.lpn}.${agendada}`
    : `Avaria registrada. A etiqueta ${u.lpn} só sai com o termo de avaria.${agendada}`, {
    etiquetaAvariada: alvo.lpn, etiquetaNova: separar, conteiner: u.conteiner,
    ...(separar ? { nova: { etiqueta: alvo.lpn, lote: u.lote, houseBl: u.houseBl, consignatario: u.consignatario, regime: u.regime, volumes: quantidade, aguardaConferencia: false, geradaEm: alvo.created_at } } : {}),
  });
}

// Antes de preencher: o que a etiqueta tem e, se não puder registrar aqui, o motivo.
export async function consultarParaAvaria(codigo) {
  const lpn = txt(codigo, 64)?.toUpperCase();
  const u = await etiquetaDoEstoque(pool, lpn);
  const motivo = recusaDaEtiqueta(u, lpn);
  if (motivo) throw new DomainError({ status: 409, code: motivo.motivo, title: motivo.mensagem });
  return { etiqueta: u.lpn, volumes: u.volumes, endereco: u.endereco, lote: u.lote, houseBl: u.houseBl, consignatario: u.consignatario, agendada: u.status === 'RESERVADA_CARGA' };
}

// Avarias da etiqueta, da desova e do armazém, para a coordenação conferir antes de tirar a trava.
export async function avariasDaEtiqueta(lpn) {
  const { rows } = await pool.query(
    `SELECT 'DESOVA' AS origem, d.damage_type AS tipo, d.qty_counted::float AS quantidade, d.notes AS motivo, d.weight_kg::float AS peso, d.length_cm::float AS comprimento,
            d.width_cm::float AS largura, d.height_cm::float AS altura, d.scanned_by AS "registradaPor", d.scanned_at AS "registradaEm",
            COALESCE((SELECT json_agg('/devanning/' || f.session_id || '/fotos/' || f.id ORDER BY f.taken_at) FROM devanning_photos f WHERE f.unit_id = u.id AND f.kind = 'AVARIA' AND NOT f.cancelada), '[]') AS fotos
     FROM devanning_scans d JOIN inventory_units u ON u.id = d.unit_id WHERE u.lpn = $1 AND d.divergence_type = 'AVARIA' AND NOT d.cancelada
     UNION ALL
     SELECT 'ARMAZEM', a.damage_type, a.qty, a.notes, a.weight_kg::float, a.length_cm::float, a.width_cm::float, a.height_cm::float, a.reported_by, a.reported_at,
            json_build_array('/avarias/' || a.id || '/foto')
     FROM unit_damages a JOIN inventory_units u ON u.id = a.unit_id WHERE u.lpn = $1
     ORDER BY "registradaEm" DESC`,
    [lpn],
  );
  return rows;
}

export async function fotoDaAvaria(id, pequena = false) {
  const { rows } = await pool.query(`SELECT ${pequena ? 'COALESCE(thumb_jpeg, photo_jpeg)' : 'photo_jpeg'} AS photo_jpeg FROM unit_damages WHERE id = $1`, [id]);
  if (rows.length === 0) throw new DomainError({ status: 404, code: 'FOTO_NAO_ENCONTRADA', title: 'Foto não encontrada' });
  return rows[0].photo_jpeg;
}

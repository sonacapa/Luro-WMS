// Troca de etiqueta da carga já registrada quando o BL é desconsolidado (docs/decisions/0003).
// A etiqueta antiga continua no BL original até ser bipada; a nova nasce no lote do BL house, com outro código.
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import {
  CODIGO_CURTO_SQL, REGIMES_ALFANDEGADOS, auditar, guardarResultado, negado, permitido, resultadoGuardado, zonaAlfandegada,
} from '../coletor/service.js';
import { lotesComProgresso, sessaoTravada, txt } from './comum.js';
import { cancelarUnidades } from './etiquetas.js';

const EM_ESTOQUE = ['DESOVA_PENDENTE', 'DISPONIVEL'];

async function etiquetaComLote(executor, lpn, travar = false) {
  const { rows } = await executor.query(
    `SELECT u.id, u.lpn, u.status, COALESCE(u.volumes, 1)::float AS volumes,
            (SELECT string_agg(n.lpn, ', ' ORDER BY n.lpn) FROM inventory_units n WHERE n.lpn_anterior = u.lpn) AS novas, u.active_locks_count AS travas, u.current_slot_id, u.aguarda_conferencia,
            ${CODIGO_CURTO_SQL} AS endereco, l.id AS lote_id, l.session_id, l.house_bl, l.lote_codigo, l.deconsolidated_at
     FROM inventory_units u
     LEFT JOIN devanning_lots l ON l.id = u.devanning_lot_id
     LEFT JOIN warehouse_slots s ON s.id = u.current_slot_id
     LEFT JOIN warehouse_racks r ON r.id = s.rack_id
     WHERE u.lpn = $1 ${travar ? 'FOR UPDATE OF u' : ''}`,
    [lpn],
  );
  return rows[0] ?? null;
}

// Por que esta etiqueta não pode ser trocada. Null quando pode.
function recusa(u, lpn) {
  if (!u) return negado('LPN_DESCONHECIDO', 'etiqueta', `Etiqueta ${lpn} não existe no sistema.`);
  if (u.status === 'CANCELADA') return negado('ETIQUETA_CANCELADA', 'etiqueta', u.novas ? `Etiqueta ${lpn} já foi trocada por ${u.novas}. Descarte a antiga.` : `Etiqueta ${lpn} está cancelada. Descarte.`);
  if (!u.deconsolidated_at) return negado('SEM_TROCA_PENDENTE', 'etiqueta', `Etiqueta ${lpn} é do lote ${u.lote_codigo ?? 'sem número'} e não precisa ser trocada.`);
  if (!EM_ESTOQUE.includes(u.status)) return negado('STATUS_INVALIDO', 'etiqueta', `Etiqueta ${lpn} está com status ${u.status} e não pode ser trocada agora.`);
  return null;
}

const casasDe = async (executor, u) => (await lotesComProgresso(executor, u.session_id)).filter((l) => l.origemId === u.lote_id);

// Dados para a tela: o que está na etiqueta antiga e os BLs house que podem recebê-la.
export async function consultarTroca(codigo) {
  const lpn = txt(codigo, 64)?.toUpperCase();
  const u = await etiquetaComLote(pool, lpn);
  const motivo = recusa(u, lpn);
  if (motivo) throw new DomainError({ status: 409, code: motivo.motivo, title: motivo.mensagem });
  const lotes = await casasDe(pool, u);
  return {
    etiqueta: u.lpn, volumes: u.volumes, endereco: u.endereco, travas: u.travas, lote: u.lote_codigo, houseBl: u.house_bl,
    lotes: lotes.map(({ id, lote, houseBl, consignatario, mercadoria, marcas, declarado, contado }) => ({ id, lote, houseBl, consignatario, mercadoria, marcas, declarado, contado })),
  };
}

export function trocarEtiqueta({ etiqueta, loteId, volumes, volumesNaEtiqueta, sobra }, ator, chave, dispositivo) {
  const lpn = txt(etiqueta, 64)?.toUpperCase();
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;
    // A desova é travada antes da etiqueta, na mesma ordem da conferência.
    const previa = await etiquetaComLote(client, lpn);
    const s = previa?.session_id ? await sessaoTravada(client, previa.session_id) : null;
    const u = await etiquetaComLote(client, lpn, true);
    const resultado = recusa(u, lpn) ?? await validarETrocar(client, s, u, { loteId, volumes, volumesNaEtiqueta, sobra: sobra === true }, ator, dispositivo);
    await guardarResultado(client, chave, 'DESOVA_TROCA_ETIQUETA', ator, dispositivo, resultado);
    return resultado;
  });
}

async function validarETrocar(client, s, u, { loteId, volumes, volumesNaEtiqueta, sobra }, ator, dispositivo) {
  // Reenvio depois de queda de rede: a primeira divisão já valeu, então a segunda é recusada.
  if (volumesNaEtiqueta !== undefined && Number(volumesNaEtiqueta) !== u.volumes) {
    return negado('ETIQUETA_MUDOU', 'etiqueta', `A etiqueta ${u.lpn} agora tem ${u.volumes} volume(s)${u.novas ? ` e já gerou ${u.novas}` : ''}. Bipe de novo para continuar.`);
  }
  const casa = (await casasDe(client, u)).find((l) => l.id === loteId);
  if (!casa) return negado('LOTE_INVALIDO', 'lote', `Escolha um dos BLs em que o BL ${u.house_bl} foi desconsolidado.`);
  const qtd = volumes === undefined || volumes === null || volumes === '' ? u.volumes : Number(volumes);
  if (qtd !== u.volumes && (!Number.isInteger(qtd) || qtd < 1 || qtd > u.volumes)) return negado('VOLUMES_INVALIDOS', 'volumes', `A etiqueta tem ${u.volumes} volume(s). Informe de 1 a ${u.volumes}.`);
  const parcial = qtd < u.volumes;
  if (parcial && u.travas > 0) return negado('ETIQUETA_TRAVADA', 'etiqueta', 'Etiqueta travada não pode ser dividida. Libere a trava ou troque a etiqueta inteira.');
  if (!parcial && u.current_slot_id && REGIMES_ALFANDEGADOS.includes(casa.regime) && !(await zonaAlfandegada(client, u.current_slot_id))) {
    return negado('REGIME_EXIGE_ZONA_ALFANDEGADA', 'lote', `O BL ${casa.houseBl} é ${casa.regime} e a carga está fora da zona alfandegada. Transfira antes de trocar.`);
  }
  const excesso = casa.contado + qtd - casa.declarado;
  if (excesso > 0 && !sobra) return negado('ACIMA_DO_MANIFESTADO', 'volumes', `BL ${casa.houseBl}: falta receber ${Math.max(casa.declarado - casa.contado, 0)} de ${casa.declarado} volume(s). Confira o BL ou confirme como sobra.`);

  if (!parcial) await client.query('UPDATE inventory_units SET current_slot_id = NULL WHERE id = $1', [u.id]);
  const nova = await criarNova(client, u, casa, qtd, parcial);
  const detalhes = { conteiner: s.container_no, de: u.lpn, para: nova.lpn, houseBl: casa.houseBl, lote: casa.lote, volumes: qtd };
  if (parcial) {
    await client.query('UPDATE inventory_units SET net_weight_kg = round(net_weight_kg * $2::numeric / $3::numeric, 3), volumes = $2, updated_at = NOW() WHERE id = $1', [u.id, u.volumes - qtd, u.volumes]);
    await auditar(client, 'inventory_units', u.lpn, 'ETIQUETA_DIVIDIDA_NA_TROCA', ator, dispositivo, { ...detalhes, restam: u.volumes - qtd });
  } else {
    await levarTravasEAvarias(client, u, nova, casa, ator, dispositivo);
    await cancelarUnidades(client, [u], 'Etiqueta trocada na desconsolidação', ator, detalhes);
  }
  await auditar(client, 'inventory_units', nova.lpn, 'ETIQUETA_GERADA_NA_TROCA', ator, dispositivo, detalhes);
  if (excesso > casa.sobras) await registrarDiferenca(client, s.id, casa.id, 'SOBRA', excesso - casa.sobras, 'Confirmada na troca de etiqueta', ator, { id: nova.id, lpn: nova.lpn });
  const pendentes = await concluirTroca(client, s, u.lote_id, ator);
  return permitido(mensagemDaTroca(u, nova, casa, qtd, parcial), {
    conteiner: s.container_no, pendentes, restam: parcial ? u.volumes - qtd : 0,
    nova: { etiqueta: nova.lpn, lote: casa.lote, houseBl: casa.houseBl, consignatario: casa.consignatario, regime: casa.regime, volumes: qtd, aguardaConferencia: false, geradaEm: nova.created_at },
  });
}

function mensagemDaTroca(u, nova, casa, qtd, parcial) {
  if (parcial) return `Cole a etiqueta ${nova.lpn} em ${qtd} volume(s) do BL ${casa.houseBl} e leve para Endereçar. Restam ${u.volumes - qtd} na etiqueta ${u.lpn}.`;
  return `Cole a etiqueta ${nova.lpn} no lugar da ${u.lpn}. ${u.endereco ? `A carga continua em ${u.endereco}.` : 'A carga ainda não tem posição.'}`;
}

// Etiqueta inteira: a nova fica na mesma posição. Parte dela: a nova sai sem posição e segue para o endereçamento.
async function criarNova(client, u, casa, qtd, parcial) {
  const { rows } = await client.query(
    `INSERT INTO inventory_units (customs_regime, dta_number, devanning_session_id, devanning_lot_id, status, lote_codigo, volumes, bl_number, ncm_code,
                                  aguarda_conferencia, conferida_em, conferida_por, client_id, embalagem, uom, net_weight_kg, current_slot_id,
                                  last_movement_at, dados_exemplo, lpn_anterior)
     SELECT l.customs_regime, l.dta_number, l.session_id, l.id, CASE WHEN $4 THEN 'DESOVA_PENDENTE'::unit_status ELSE u.status END, l.lote_codigo, $3, l.house_bl, l.ncm_code,
            FALSE, u.conferida_em, u.conferida_por, u.client_id, u.embalagem, u.uom, round(u.net_weight_kg * $3::numeric / COALESCE(u.volumes, 1), 3), $5,
            u.last_movement_at, u.dados_exemplo, u.lpn
     FROM inventory_units u JOIN devanning_lots l ON l.id = $2 WHERE u.id = $1
     RETURNING id, lpn, created_at`,
    [u.id, casa.id, qtd, parcial, parcial ? null : u.current_slot_id],
  );
  return rows[0];
}

// As travas ativas e as avarias acompanham a carga: a etiqueta nova nasce travada como a antiga.
async function levarTravasEAvarias(client, u, nova, casa, ator, dispositivo) {
  await client.query(
    `INSERT INTO unit_locks (unit_id, lock_type, reference_code, reason, evidence_url, applied_by, applied_at)
     SELECT $2, lock_type, reference_code, reason, evidence_url, applied_by, applied_at FROM unit_locks WHERE unit_id = $1 AND is_active
     ON CONFLICT DO NOTHING`,
    [u.id, nova.id],
  );
  const { rows } = await client.query(
    `INSERT INTO devanning_scans (session_id, lot_id, unit_id, lpn, divergence_type, damage_type, qty_counted, notes, idempotency_key, scanned_by, device_id,
                                  weight_kg, length_cm, width_cm, height_cm, measured_by, measured_at)
     SELECT session_id, $2, $3, $4, divergence_type, damage_type, qty_counted, notes, gen_random_uuid(), $5, $6,
            weight_kg, length_cm, width_cm, height_cm, measured_by, measured_at
     FROM devanning_scans WHERE unit_id = $1 AND divergence_type IN ('AVARIA', 'DIVERGENCIA') AND NOT cancelada RETURNING id`,
    [u.id, casa.id, nova.id, nova.lpn, ator.login, dispositivo],
  );
  if (rows.length > 0) {
    await client.query("UPDATE devanning_scans SET cancelada = TRUE WHERE unit_id = $1 AND divergence_type IN ('AVARIA', 'DIVERGENCIA') AND NOT cancelada", [u.id]);
  }
  await client.query('UPDATE devanning_photos SET unit_id = $2 WHERE unit_id = $1', [u.id, nova.id]);
  await client.query('UPDATE unit_damages SET unit_id = $2 WHERE unit_id = $1', [u.id, nova.id]);
}

async function registrarDiferenca(client, sessaoId, loteId, tipo, quantidade, nota, ator, unidade = null) {
  await client.query(
    `INSERT INTO devanning_scans (session_id, lot_id, unit_id, lpn, divergence_type, qty_counted, notes, idempotency_key, scanned_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, gen_random_uuid(), $8)`,
    [sessaoId, loteId, unidade?.id ?? null, unidade?.lpn ?? '-', tipo, quantidade, nota, ator.login],
  );
}

// Quantas etiquetas ainda precisam ser trocadas no BL original.
export async function trocasPendentes(executor, loteId) {
  const { rows } = await executor.query("SELECT COUNT(*)::int AS n FROM inventory_units WHERE devanning_lot_id = $1 AND status <> 'CANCELADA'", [loteId]);
  return rows[0].n;
}

// Última etiqueta trocada numa desova já fechada: o volume que faltou no BL original passa a constar no BL house onde faltou.
export async function concluirTroca(client, s, loteOrigemId, ator) {
  const pendentes = await trocasPendentes(client, loteOrigemId);
  if (pendentes > 0 || s.status !== 'CONCLUIDA') return pendentes;
  const casas = (await lotesComProgresso(client, s.id)).filter((l) => l.origemId === loteOrigemId);
  for (const l of casas) {
    const falta = -l.diferenca - l.faltas;
    if (falta > 0) await registrarDiferenca(client, s.id, l.id, 'FALTA', falta, 'Apurada na desconsolidação', ator);
  }
  return 0;
}

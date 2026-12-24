// Etiquetas (LPN) da desova. São geradas antes de abrir o contêiner e só contam quando o conferente bipa o volume.
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { auditar, guardarResultado, negado, permitido, resultadoGuardado } from '../coletor/service.js';
import { invalido, lotesComProgresso, sessaoTravada, txt } from './comum.js';

const MAX_VOLUMES_ETIQUETA = 9999;
const MAX_ETIQUETAS_POR_PEDIDO = 2000;

const volumesValidos = (n) => Number.isInteger(n) && n >= 1 && n <= MAX_VOLUMES_ETIQUETA;

// Cria as etiquetas de um lote (uma por item de `volumes`), herdando regime, BL house, lote e DTA. Devolve os códigos.
async function criarEtiquetas(client, sessao, loteId, volumes, ator, dispositivo) {
  const { rows } = await client.query(
    `WITH novas AS (
       INSERT INTO inventory_units (customs_regime, dta_number, devanning_session_id, devanning_lot_id, status, lote_codigo,
                                    volumes, bl_number, ncm_code, aguarda_conferencia)
       SELECT l.customs_regime, l.dta_number, l.session_id, l.id, 'DESOVA_PENDENTE', l.lote_codigo, v.qtd, l.house_bl, l.ncm_code, TRUE
       FROM devanning_lots l CROSS JOIN unnest($2::int[]) WITH ORDINALITY AS v(qtd, ordem)
       WHERE l.id = $1 ORDER BY v.ordem
       RETURNING lpn, volumes, bl_number),
     trilha AS (
       INSERT INTO audit_logs (entity, entity_id, action, actor_user, actor_name, device_id, details)
       SELECT 'inventory_units', lpn, 'ETIQUETA_GERADA_DESOVA', $3, $4, $5,
              jsonb_build_object('conteiner', $6::text, 'houseBl', bl_number, 'volumes', volumes)
       FROM novas)
     SELECT lpn FROM novas ORDER BY lpn`,
    [loteId, volumes, ator.login, ator.name, dispositivo, sessao.container_no],
  );
  return rows.map((r) => r.lpn);
}

// BL house com carga ainda na etiqueta do BL original: etiqueta nova contaria os mesmos volumes duas vezes.
async function trocaPendenteNaOrigem(client, lote) {
  if (!lote.origemId) return false;
  const { rowCount } = await client.query("SELECT 1 FROM inventory_units WHERE devanning_lot_id = $1 AND status <> 'CANCELADA' LIMIT 1", [lote.origemId]);
  return rowCount > 0;
}
const negarPorTroca = (lote) => negado('TROCA_PENDENTE', 'lote', `Termine a troca das etiquetas do BL ${lote.desconsolidadoDe} antes de gerar etiquetas do BL ${lote.houseBl}.`);

// Divide a quantidade que falta etiquetar em etiquetas de até `porEtiqueta` volumes (a última leva o resto).
export function dividirVolumes(quantidade, porEtiqueta) {
  const cheias = Math.floor(quantidade / porEtiqueta);
  const resto = quantidade % porEtiqueta;
  return [...Array(cheias).fill(porEtiqueta), ...(resto ? [resto] : [])];
}

// Gera de uma vez as etiquetas que faltam em cada lote até cobrir o manifestado. Repetir não duplica.
export function gerarEtiquetasDosLotes(id, { lotes: pedidos }, ator, chave, dispositivo) {
  if (!Array.isArray(pedidos) || pedidos.length === 0) throw invalido('Informe os lotes e os volumes por etiqueta.');
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;
    const s = await sessaoTravada(client, id);
    const resultado = await gerarFaltantes(client, s, pedidos, ator, dispositivo);
    await guardarResultado(client, chave, 'DESOVA_ETIQUETAS_LOTE', ator, dispositivo, resultado);
    return resultado;
  });
}

async function gerarFaltantes(client, s, pedidos, ator, dispositivo) {
  if (s.status === 'CONCLUIDA') return negado('DESOVA_FECHADA', null, 'Desova fechada: não gera mais etiquetas.');
  const porId = new Map((await lotesComProgresso(client, s.id)).map((l) => [l.id, l]));
  const plano = new Map();
  for (const p of pedidos) {
    const lote = porId.get(p?.loteId);
    const porEtiqueta = Number(p?.volumesPorEtiqueta ?? 1);
    if (!lote) return negado('LOTE_INVALIDO', 'lote', 'Lote não pertence a esta desova.');
    if (!volumesValidos(porEtiqueta)) return negado('VOLUMES_INVALIDOS', 'volumes', `Volumes por etiqueta do BL ${lote.houseBl} deve ser um número inteiro de 1 a ${MAX_VOLUMES_ETIQUETA}.`);
    if (await trocaPendenteNaOrigem(client, lote)) return negarPorTroca(lote);
    const faltam = lote.declarado - lote.faltas - lote.etiquetado;
    if (faltam <= 0) continue;
    if (Math.ceil(faltam / porEtiqueta) > MAX_ETIQUETAS_POR_PEDIDO) return negado('ETIQUETAS_DEMAIS', 'volumes', `O BL ${lote.houseBl} passaria de ${MAX_ETIQUETAS_POR_PEDIDO} etiquetas. Aumente os volumes por etiqueta.`);
    plano.set(lote.id, dividirVolumes(faltam, porEtiqueta));
  }
  const total = [...plano.values()].reduce((a, v) => a + v.length, 0);
  if (total === 0) return negado('SEM_ETIQUETAS_A_GERAR', null, 'Todos os volumes manifestados já têm etiqueta.');
  if (total > MAX_ETIQUETAS_POR_PEDIDO) return negado('ETIQUETAS_DEMAIS', null, `Gere até ${MAX_ETIQUETAS_POR_PEDIDO} etiquetas por vez, um BL de cada vez.`);
  const etiquetas = [];
  for (const [loteId, volumes] of plano) {
    etiquetas.push(...await criarEtiquetas(client, s, loteId, volumes, ator, dispositivo));
  }
  return permitido(`${total} etiqueta(s) gerada(s). Imprima e deixe na doca antes de abrir o contêiner.`, { etiquetas });
}

// Etiqueta avulsa. Passar do manifestado só depois do contêiner aberto (volume a mais encontrado na desova).
export function gerarEtiqueta(id, { loteId, volumes }, ator, chave, dispositivo) {
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;
    const s = await sessaoTravada(client, id);
    const resultado = await gerarAvulsa(client, s, loteId, Number(volumes ?? 1), ator, dispositivo);
    await guardarResultado(client, chave, 'DESOVA_ETIQUETA', ator, dispositivo, resultado);
    return resultado;
  });
}

async function gerarAvulsa(client, s, loteId, qtd, ator, dispositivo) {
  if (s.status === 'CONCLUIDA') return negado('DESOVA_FECHADA', null, 'Desova fechada: não gera mais etiquetas.');
  if (!volumesValidos(qtd)) return negado('VOLUMES_INVALIDOS', 'volumes', `Volumes por etiqueta deve ser um número inteiro de 1 a ${MAX_VOLUMES_ETIQUETA}.`);
  const lote = (await lotesComProgresso(client, s.id)).find((l) => l.id === loteId);
  if (!lote) return negado('LOTE_INVALIDO', 'lote', 'Lote não pertence a esta desova.');
  if (await trocaPendenteNaOrigem(client, lote)) return negarPorTroca(lote);
  if (!s.seal_broken_at && lote.etiquetado + qtd > lote.declarado) {
    return negado('ACIMA_DO_MANIFESTADO', 'volumes', `O BL ${lote.houseBl} tem ${lote.declarado} volume(s) manifestado(s). Etiqueta a mais só com o contêiner aberto.`);
  }
  const [etiqueta] = await criarEtiquetas(client, s, loteId, [qtd], ator, dispositivo);
  return permitido(`Etiqueta ${etiqueta} gerada: ${qtd} volume(s) do BL ${lote.houseBl}.`, {
    etiqueta, contado: lote.contado, declarado: lote.declarado, houseBl: lote.houseBl, lote: lote.lote, regime: lote.regime,
  });
}

// Registro do volume: bipa a etiqueta colada e informa quantos volumes ficam amarrados nela (padrão: o da etiqueta, 1).
// O BL e o lote vêm da própria etiqueta. Passar do manifestado só com `sobra` confirmada, que já fica registrada.
export function conferirEtiqueta(id, { etiqueta, volumes, sobra }, ator, chave, dispositivo) {
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;
    const s = await sessaoTravada(client, id);
    const resultado = await validarEConferir(client, s, { lpn: txt(etiqueta, 64)?.toUpperCase(), volumes, sobra: sobra === true, chave }, ator, dispositivo);
    await guardarResultado(client, chave, 'DESOVA_CONFERENCIA', ator, dispositivo, resultado);
    return resultado;
  });
}

async function validarEConferir(client, s, { lpn, volumes, sobra, chave }, ator, dispositivo) {
  if (s.status !== 'EM_ANDAMENTO') return negado('DESOVA_NAO_LIBERADA', null, s.status === 'ABERTA' ? 'Confira o lacre antes de desovar.' : 'Desova travada ou fechada.');
  if (!s.seal_broken_at) return negado('LACRE_NAO_ROMPIDO', null, 'Registre o rompimento do lacre antes de desovar.');
  if (!lpn) return negado('CAMPOS_VAZIOS', 'etiqueta', 'Bipe a etiqueta do volume.');
  const { rows } = await client.query(
    `SELECT u.id, u.devanning_session_id, u.devanning_lot_id, u.status, u.volumes::int AS volumes, u.aguarda_conferencia, u.bl_number
     FROM inventory_units u WHERE u.lpn = $1 FOR UPDATE`,
    [lpn],
  );
  const u = rows[0];
  if (!u) return negado('LPN_DESCONHECIDO', 'etiqueta', `Etiqueta ${lpn} não existe no sistema.`);
  if (u.devanning_session_id !== s.id) return negado('ETIQUETA_DE_OUTRO_CONTEINER', 'etiqueta', `Etiqueta ${lpn} é de outro contêiner (BL ${u.bl_number ?? 'sem BL'}).`);
  if (u.status === 'CANCELADA') return negado('ETIQUETA_CANCELADA', 'etiqueta', `Etiqueta ${lpn} está cancelada. Não use.`);
  if (!u.aguarda_conferencia) return negado('ETIQUETA_JA_CONFERIDA', 'etiqueta', `Etiqueta ${lpn} já foi conferida.`);
  const qtd = volumes === undefined || volumes === null || volumes === '' ? u.volumes : Number(volumes);
  if (!volumesValidos(qtd)) return negado('VOLUMES_INVALIDOS', 'volumes', `Informe de 1 a ${MAX_VOLUMES_ETIQUETA} volumes.`);
  const antes = (await lotesComProgresso(client, s.id)).find((l) => l.id === u.devanning_lot_id);
  const excesso = antes.contado + qtd - antes.declarado;
  if (excesso > 0 && !sobra) return negado('ACIMA_DO_MANIFESTADO', 'volumes', `BL ${antes.houseBl}: falta registrar ${Math.max(antes.declarado - antes.contado, 0)} de ${antes.declarado} volume(s). Se veio a mais, confirme como sobra.`);

  await client.query(
    `UPDATE inventory_units SET aguarda_conferencia = FALSE, volumes = $2, conferida_em = NOW(), conferida_por = $3, updated_at = NOW() WHERE id = $1`,
    [u.id, qtd, ator.login],
  );
  if (excesso > antes.sobras) {
    await client.query(
      `INSERT INTO devanning_scans (session_id, lot_id, unit_id, lpn, divergence_type, qty_counted, idempotency_key, scanned_by, device_id)
       VALUES ($1, $2, $3, $4, 'SOBRA', $5, $6, $7, $8)`,
      [s.id, u.devanning_lot_id, u.id, lpn, excesso - antes.sobras, chave, ator.login, dispositivo],
    );
  }
  if (s.seal_condition !== 'INTEGRO') {
    await client.query(
      `INSERT INTO unit_locks (unit_id, lock_type, reference_code, reason, applied_by)
       VALUES ($1, 'BLOQ_LACRE', $2, 'Lacre não íntegro na desova (aguarda vistoria)', $3) ON CONFLICT DO NOTHING`,
      [u.id, s.container_no, ator.login],
    );
  }
  await auditar(client, 'inventory_units', lpn, 'ETIQUETA_CONFERIDA_DESOVA', ator, dispositivo, { conteiner: s.container_no, houseBl: u.bl_number, volumes: qtd, volumesNaEtiqueta: u.volumes });
  const lote = (await lotesComProgresso(client, s.id)).find((l) => l.id === u.devanning_lot_id);
  return permitido(`${lpn} com ${qtd} volume(s). Lote ${lote.lote}: ${lote.contado} de ${lote.declarado}.`, {
    etiqueta: lpn, loteId: lote.id, houseBl: lote.houseBl, lote: lote.lote, contado: lote.contado, declarado: lote.declarado,
  });
}

// Baixa as travas ativas e marca as etiquetas como CANCELADA. Nada é apagado.
export async function cancelarUnidades(client, unidades, motivo, ator, detalhes) {
  const ids = unidades.map((u) => u.id);
  await client.query(
    `UPDATE unit_locks SET is_active = FALSE, released_by = $2, released_at = NOW(), unlock_reason = $3
     WHERE unit_id = ANY($1) AND is_active`,
    [ids, ator.login, motivo],
  );
  await client.query("UPDATE inventory_units SET status = 'CANCELADA', updated_at = NOW() WHERE id = ANY($1)", [ids]);
  for (const u of unidades) {
    await auditar(client, 'inventory_units', u.lpn, 'ETIQUETA_CANCELADA_DESOVA', ator, null, { ...detalhes, motivo });
  }
}

// Cancela uma etiqueta gerada por engano (ainda sem posição e com a desova aberta).
// Etiqueta já conferida ou travada só a coordenação cancela: cancelar baixa a trava de avaria ou de lacre.
export function cancelarEtiqueta(id, lpn, ator, coordenacao) {
  return inTransaction(ator, async (client) => {
    const s = await sessaoTravada(client, id);
    if (s.status === 'CONCLUIDA') throw new DomainError({ status: 409, code: 'DESOVA_FECHADA', title: 'Desova fechada: etiqueta não pode ser cancelada' });
    const { rows } = await client.query(
      "SELECT id, lpn, aguarda_conferencia, active_locks_count FROM inventory_units WHERE lpn = $1 AND devanning_session_id = $2 AND current_slot_id IS NULL AND status = 'DESOVA_PENDENTE' FOR UPDATE",
      [lpn, id],
    );
    if (rows.length === 0) throw new DomainError({ status: 409, code: 'ETIQUETA_NAO_CANCELAVEL', title: 'Etiqueta não encontrada nesta desova ou já endereçada' });
    if (!coordenacao && (!rows[0].aguarda_conferencia || rows[0].active_locks_count > 0)) {
      throw new DomainError({ status: 403, code: 'SO_COORDENACAO_CANCELA', title: 'Etiqueta já conferida ou travada: só a coordenação cancela' });
    }
    await cancelarUnidades(client, rows, 'Etiqueta cancelada na desova', ator, { conteiner: s.container_no });
    return { etiqueta: lpn, cancelada: true };
  });
}

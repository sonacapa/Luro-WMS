// Ficha do marcante: o conferente bipa a etiqueta colada, aponta a embalagem e a quantidade (padrão: a da etiqueta, 1).
// Situação NORMAL é o padrão: considera que veio tudo. Só muda quando há falta, avaria, sobra ou divergência.
import { inTransaction } from '../layout/service.js';
import { auditar, guardarResultado, negado, permitido, resultadoGuardado } from '../coletor/service.js';
import { lotesComProgresso, sessaoTravada, txt } from './comum.js';
import { MAX_VOLUMES_ETIQUETA, cancelarUnidades, volumesValidos } from './etiquetas.js';
import { inserirOcorrencia, recusaDaAvaria, registrarAvaria } from './avaria.js';
import { TIPOS_PEDIDO, abrirPedido } from './pendencias.js';

const EMBALAGENS = ['CAIXA', 'CAIXA_MADEIRA', 'PALETE', 'PALETE_MADEIRA', 'TAMBOR', 'SACO', 'FARDO', 'ENGRADADO', 'BOBINA', 'ROLO', 'OUTRA'];
const SITUACOES = ['NORMAL', 'FALTA', 'AVARIA', 'SOBRA', 'DIVERGENCIA'];

export function conferirEtiqueta(id, dados, ator, chave, dispositivo) {
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;
    const s = await sessaoTravada(client, id);
    const lpn = txt(dados.etiqueta, 64)?.toUpperCase();
    const u = lpn ? await etiquetaTravada(client, lpn) : null;
    let resultado = await recusaDaDesova(client, s) ?? recusaDaEtiqueta(s, u, lpn);
    if (!resultado) {
      const lote = (await lotesComProgresso(client, s.id)).find((l) => l.id === u.loteId);
      const ficha = lerFicha(dados, u);
      resultado = recusaDaFicha(ficha, u, lote) ?? await gravar(client, s, u, lote, ficha, ator, dispositivo);
    }
    await guardarResultado(client, chave, 'DESOVA_CONFERENCIA', ator, dispositivo, resultado);
    return resultado;
  });
}

async function etiquetaTravada(client, lpn) {
  const { rows } = await client.query(
    `SELECT u.id, u.lpn, u.devanning_session_id AS "sessaoId", u.devanning_lot_id AS "loteId", u.status, u.volumes::int AS volumes,
            u.aguarda_conferencia AS aguarda, u.bl_number AS bl, u.active_locks_count AS travas
     FROM inventory_units u WHERE u.lpn = $1 FOR UPDATE`,
    [lpn],
  );
  return rows[0] ?? null;
}

async function recusaDaDesova(client, s) {
  if (s.status !== 'EM_ANDAMENTO') return negado('DESOVA_NAO_LIBERADA', null, s.status === 'ABERTA' ? 'Confira o lacre antes de desovar.' : 'Desova travada ou fechada.');
  if (!s.seal_broken_at) return negado('LACRE_NAO_ROMPIDO', null, 'Registre o rompimento do lacre antes de desovar.');
  const { rowCount } = await client.query("SELECT 1 FROM devanning_photos WHERE session_id = $1 AND kind = 'DESOVA' AND NOT cancelada LIMIT 1", [s.id]);
  return rowCount > 0 ? null : negado('FOTO_DESOVA_PENDENTE', null, 'Tire a foto da desova (contêiner aberto) antes de coletar o primeiro marcante.');
}

function recusaDaEtiqueta(s, u, lpn) {
  if (!lpn) return negado('CAMPOS_VAZIOS', 'etiqueta', 'Bipe a etiqueta do volume.');
  if (!u) return negado('LPN_DESCONHECIDO', 'etiqueta', `Etiqueta ${lpn} não existe no sistema.`);
  if (u.sessaoId !== s.id) return negado('ETIQUETA_DE_OUTRO_CONTEINER', 'etiqueta', `Etiqueta ${lpn} é de outro contêiner (BL ${u.bl ?? 'sem BL'}).`);
  if (u.status === 'CANCELADA') return negado('ETIQUETA_CANCELADA', 'etiqueta', `Etiqueta ${lpn} está cancelada. Não use.`);
  if (!u.aguarda) return negado('ETIQUETA_JA_CONFERIDA', 'etiqueta', `Etiqueta ${lpn} já foi conferida.`);
  return null;
}

const vazio = (v) => v === undefined || v === null || v === '';

function lerFicha(d, u) {
  const situacao = vazio(d.situacao) ? 'NORMAL' : d.situacao;
  const volumes = vazio(d.volumes) ? u.volumes : Number(d.volumes);
  return {
    situacao, volumes, embalagem: d.embalagem, sobra: d.sobra === true || situacao === 'SOBRA', faltam: vazio(d.faltam) ? 1 : Number(d.faltam),
    observacao: txt(d.observacao, 500), pedido: vazio(d.solicitacao) ? null : d.solicitacao,
    avaria: { ...d, quantidade: vazio(d.avariados) ? volumes : d.avariados },
  };
}

// Tudo é validado antes de gravar: resposta negada não deixa registro pela metade.
function recusaDaFicha(f, u, lote) {
  if (!SITUACOES.includes(f.situacao)) return negado('SITUACAO_INVALIDA', 'situacao', 'Situação da carga inválida.');
  const nadaVeio = f.situacao === 'FALTA' && f.volumes === 0;
  if (!nadaVeio && !volumesValidos(f.volumes)) return negado('VOLUMES_INVALIDOS', 'volumes', `Informe de 1 a ${MAX_VOLUMES_ETIQUETA} volumes.`);
  if (!nadaVeio && !EMBALAGENS.includes(f.embalagem)) return negado('EMBALAGEM_OBRIGATORIA', 'embalagem', 'Aponte o tipo de embalagem.');
  if (nadaVeio && u.travas > 0) return negado('ETIQUETA_TRAVADA', 'etiqueta', 'Etiqueta com avaria registrada não pode ser dada como falta.');
  if (f.pedido && (nadaVeio || !TIPOS_PEDIDO.includes(f.pedido))) return negado('PEDIDO_INVALIDO', 'solicitacao', 'Escolha solicitar despachante ou packing list/BL.');
  if (f.situacao === 'DIVERGENCIA' && !f.observacao) return negado('OBSERVACAO_OBRIGATORIA', 'observacao', 'Descreva o que está diferente do manifesto.');
  if (f.situacao === 'AVARIA') { const motivo = recusaDaAvaria(f.avaria, f.volumes); if (motivo) return motivo; }
  const saldo = lote.declarado - lote.contado - f.volumes;
  if (saldo < 0 && !f.sobra) return negado('ACIMA_DO_MANIFESTADO', 'volumes', `BL ${lote.houseBl}: falta registrar ${Math.max(lote.declarado - lote.contado, 0)} de ${lote.declarado} volume(s). Se veio a mais, confirme como sobra.`);
  if (f.situacao === 'FALTA' && (!Number.isInteger(f.faltam) || f.faltam < 1 || f.faltam > saldo - lote.faltas)) {
    return negado('QUANTIDADE_ACIMA_DA_DIFERENCA', 'faltam', `BL ${lote.houseBl}: a falta pode ser de até ${Math.max(saldo - lote.faltas, 0)} volume(s).`);
  }
  return null;
}

async function gravar(client, s, u, antes, f, ator, dispositivo) {
  const ocorrencia = (tipo, quantidade) => inserirOcorrencia(client, s, { loteId: u.loteId, unidade: u, tipo, quantidade, observacao: f.observacao }, ator, dispositivo);
  if (f.situacao === 'FALTA') await ocorrencia('FALTA', f.faltam);
  if (f.volumes === 0) {
    await cancelarUnidades(client, [u], 'Volume não veio no contêiner', ator, { conteiner: s.container_no });
    return resposta(client, s, u, `Falta de ${f.faltam} volume(s) registrada. Descarte a etiqueta ${u.lpn}.`);
  }
  await client.query(
    `UPDATE inventory_units SET aguarda_conferencia = FALSE, volumes = $2, embalagem = $3, conferida_em = NOW(), conferida_por = $4, updated_at = NOW() WHERE id = $1`,
    [u.id, f.volumes, f.embalagem, ator.login],
  );
  const excesso = antes.contado + f.volumes - antes.declarado;
  if (excesso > antes.sobras) await ocorrencia('SOBRA', excesso - antes.sobras);
  if (f.situacao === 'DIVERGENCIA') await ocorrencia('DIVERGENCIA', f.volumes);
  if (s.seal_condition !== 'INTEGRO') {
    await client.query(
      `INSERT INTO unit_locks (unit_id, lock_type, reference_code, reason, applied_by)
       VALUES ($1, 'BLOQ_LACRE', $2, 'Lacre não íntegro na desova (aguarda vistoria)', $3) ON CONFLICT DO NOTHING`,
      [u.id, s.container_no, ator.login],
    );
  }
  await auditar(client, 'inventory_units', u.lpn, 'ETIQUETA_CONFERIDA_DESOVA', ator, dispositivo,
    { conteiner: s.container_no, houseBl: u.bl, volumes: f.volumes, volumesNaEtiqueta: u.volumes, embalagem: f.embalagem, situacao: f.situacao });
  if (f.pedido) await abrirPedido(client, s, { loteId: u.loteId, unidadeId: u.id, tipo: f.pedido, observacao: f.observacao }, ator, dispositivo);
  let aviso = f.pedido ? ' O lote ficou pendente até regularizar.' : '';
  let avaria = null;
  if (f.situacao === 'AVARIA') {
    avaria = await registrarAvaria(client, s, { ...u, volumes: f.volumes, aguarda: false }, f.avaria, ator, dispositivo);
    if (avaria.separada) aviso += ` Cole a etiqueta ${avaria.etiqueta} nos volumes avariados.`;
  }
  return resposta(client, s, u, `${u.lpn} com ${f.volumes} volume(s).${aviso}`, avaria);
}

async function resposta(client, s, u, mensagem, avaria = null) {
  const lote = (await lotesComProgresso(client, s.id)).find((l) => l.id === u.loteId);
  return permitido(`${mensagem} Lote ${lote.lote}: ${lote.contado} de ${lote.declarado}.`, {
    etiqueta: u.lpn, loteId: lote.id, houseBl: lote.houseBl, lote: lote.lote, contado: lote.contado, declarado: lote.declarado,
    ...(avaria ? { etiquetaAvariada: avaria.etiqueta, etiquetaNova: avaria.separada } : {}),
  });
}

// O que ainda impede o fechamento: foto da carga de cada BL e avaria sem peso, medidas ou foto.
export async function faltaRegistrar(client, sessaoId) {
  const { rows: semFoto } = await client.query(
    `WITH RECURSIVE cadeia AS (
       SELECT id AS bl, house_bl, id, parent_lot_id FROM devanning_lots WHERE session_id = $1 AND deconsolidated_at IS NULL
       UNION ALL SELECT c.bl, c.house_bl, p.id, p.parent_lot_id FROM cadeia c JOIN devanning_lots p ON p.id = c.parent_lot_id)
     SELECT c.house_bl FROM cadeia c GROUP BY c.bl, c.house_bl
     HAVING EXISTS (SELECT 1 FROM inventory_units u WHERE u.devanning_lot_id = c.bl AND u.status <> 'CANCELADA' AND NOT u.aguarda_conferencia)
        AND NOT EXISTS (SELECT 1 FROM devanning_photos f WHERE f.kind = 'CARGA' AND NOT f.cancelada AND f.lot_id = ANY(array_agg(c.id)))
     ORDER BY c.house_bl`,
    [sessaoId],
  );
  if (semFoto.length > 0) return negado('FOTO_CARGA_PENDENTE', null, `Falta a foto da carga em: ${semFoto.map((l) => l.house_bl).join(', ')}.`);
  const { rows: avarias } = await client.query(
    `SELECT DISTINCT d.lpn FROM devanning_scans d JOIN inventory_units u ON u.id = d.unit_id AND u.status <> 'CANCELADA'
     WHERE d.session_id = $1 AND d.divergence_type = 'AVARIA' AND NOT d.cancelada
       AND (d.weight_kg IS NULL OR d.length_cm IS NULL OR d.width_cm IS NULL OR d.height_cm IS NULL
            OR NOT EXISTS (SELECT 1 FROM devanning_photos f WHERE f.unit_id = d.unit_id AND f.kind = 'AVARIA' AND NOT f.cancelada))
     ORDER BY d.lpn`,
    [sessaoId],
  );
  if (avarias.length > 0) return negado('AVARIA_INCOMPLETA', null, `Falta peso, medidas ou foto da avaria em: ${avarias.map((a) => a.lpn).join(', ')}.`);
  return null;
}

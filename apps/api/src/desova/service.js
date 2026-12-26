// Desova de contêiner por lote (BL house). Regras do piloto, definidas com especialistas em alfândega e operação:
// - Contêiner com BL master, CE master e lacre(s) declarado(s); lote = BL house com regime próprio e volumes declarados.
// - Lacre conferido no coletor: divergente/rompido trava a desova até o coordenador liberar com o nome do fiscal,
//   e as etiquetas daquele contêiner nascem com trava de lacre.
// - Etiquetas (LPN) geradas antes de abrir o contêiner (etiquetas.js); contam quando o conferente bipa. Avaria trava a etiqueta.
// - O lacre só é rompido com todos os BLs etiquetados. Fecha com contado = declarado (ou falta/sobra registrada, com
//   justificativa) e com a vistoria de 7 pontos completa, com foto de cada ponto (vistoria.js).
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { CODIGO_CURTO_SQL, auditar, guardarResultado, negado, permitido, resultadoGuardado } from '../coletor/service.js';
import { invalido, lotesComProgresso, naoEncontrada, sessaoTravada, txt } from './comum.js';
import { recusaSemLiberacao } from './documento.js';
import { cancelarUnidades } from './etiquetas.js';
import { inserirOcorrencia, podeSeparar, recusaDaAvaria, registrarAvaria } from './avaria.js';
import { faltaRegistrar } from './ficha.js';
import { fotoVazioPendente, pontosPendentes, vistoriaDaDesova } from './vistoria.js';

const TIPOS_DIVERGENCIA = ['SOBRA', 'FALTA', 'AVARIA'];

const STATUS_SESSAO = `CASE s.status WHEN 'ABERTA' THEN 'AGUARDANDO_LACRE' WHEN 'DIVERGENCIA' THEN 'LACRE_DIVERGENTE'
                         WHEN 'EM_ANDAMENTO' THEN 'EM_ANDAMENTO' WHEN 'CONCLUIDA' THEN 'FECHADA' ELSE s.status::text END`;

const ABERTAS = "AND s.status IN ('ABERTA', 'EM_ANDAMENTO', 'DIVERGENCIA')";
// O conferente (pendentes) só vê o que a documentação liberou. A documentação vê o que falta liberar e o que liberou e ainda não abriu.
const FILTROS = {
  pendentes: `${ABERTAS} AND (s.customs_checked_at IS NOT NULL OR s.seal_broken_at IS NOT NULL)`,
  documentacao: `${ABERTAS} AND s.customs_checked_at IS NULL AND s.seal_broken_at IS NULL`,
  liberadas: `${ABERTAS} AND s.customs_checked_at IS NOT NULL AND s.seal_broken_at IS NULL`,
  // Finalizado sai da lista em 48 horas. Nada é apagado: buscando o número do contêiner, ele aparece.
  fechadas: "AND s.status = 'CONCLUIDA' AND s.closed_at >= NOW() - INTERVAL '48 hours'",
};

export async function listarDesovas({ abertas = false, filtro = null, conteiner = null } = {}) {
  const chave = abertas ? 'pendentes' : filtro;
  const situacao = conteiner && filtro === 'fechadas' ? "AND s.status = 'CONCLUIDA' AND s.container_no = $1" : Object.hasOwn(FILTROS, chave ?? '') ? FILTROS[chave] : '';
  // Agenda: a próxima desova primeiro. Histórico: a mais recente primeiro.
  const ordem = situacao.startsWith(ABERTAS) ? 'ASC' : 'DESC';
  const { rows } = await pool.query(
    `SELECT s.id, s.container_no AS conteiner, s.master_bl AS "masterBl", s.dock_code AS doca, s.scheduled_at AS previsto,
            s.opened_at AS "criadaEm", ${STATUS_SESSAO} AS status, s.seal_condition AS "condicaoLacre", s.seal_broken_at IS NOT NULL AS "lacreRompido",
            (SELECT COUNT(*) FROM devanning_lots l WHERE l.session_id = s.id AND l.deconsolidated_at IS NULL)::int AS lotes,
            COALESCE((SELECT SUM(qty_declared) FROM devanning_lots l WHERE l.session_id = s.id AND l.deconsolidated_at IS NULL), 0)::float AS declarado,
            COALESCE((SELECT SUM(u.volumes) FROM inventory_units u WHERE u.devanning_session_id = s.id AND u.devanning_lot_id IS NOT NULL AND u.status <> 'CANCELADA' AND NOT u.aguarda_conferencia), 0)::float AS contado,
            COALESCE((SELECT SUM(u.volumes) FROM inventory_units u WHERE u.devanning_session_id = s.id AND u.devanning_lot_id IS NOT NULL AND u.status <> 'CANCELADA'), 0)::float AS etiquetado,
            (SELECT COUNT(*) FROM devanning_scans d WHERE d.session_id = s.id AND NOT d.cancelada)::int AS divergencias
     FROM devanning_sessions s
     WHERE s.master_bl IS NOT NULL ${situacao}
     ORDER BY COALESCE(s.scheduled_at, s.opened_at) ${ordem}
     LIMIT 200`,
    situacao.includes('$1') ? [conteiner] : [],
  );
  return rows;
}

export async function detalheDesova(id) {
  const { rows } = await pool.query(
    `SELECT s.id, s.container_no AS conteiner, s.master_bl AS "masterBl", s.ce_master AS "ceMaster",
            s.seal_number AS "lacreOrigem", s.seal_customs_declared AS "lacreAduaneiro", s.seal_found AS "lacreEncontrado",
            s.seal_customs_found AS "lacreAduaneiroEncontrado", s.seal_broken_at AS "lacreRompidoEm", s.seal_broken_by AS "lacreRompidoPor",
            s.container_type AS "tipoConteiner", s.carrier_name AS armador, s.vessel_name AS navio, s.voyage AS viagem,
            s.origin_port AS "portoOrigem", s.gross_weight_kg::float AS "pesoBruto", s.tare_kg::float AS tara,
            s.seal_condition AS "condicaoLacre", s.seal_fiscal AS fiscal, s.seal_release_reason AS "motivoLiberacao",
            s.customs_check_type AS "documentoTipo", s.customs_check_reference AS "documentoReferencia", s.customs_checked_by AS "documentoPor", s.customs_checked_at AS "documentoEm",
            s.dock_code AS doca, s.scheduled_at AS previsto, ${STATUS_SESSAO} AS status, s.closed_at AS "fechadaEm",
            s.closed_by AS "fechadaPor", s.close_justification AS justificativa
     FROM devanning_sessions s WHERE s.id = $1 AND s.master_bl IS NOT NULL`,
    [id],
  );
  if (rows.length === 0) throw naoEncontrada();
  const [lotes, { rows: divergencias }, { rows: etiquetas }, { pontos, fotos }] = await Promise.all([lotesComProgresso(pool, id), pool.query(
    `SELECT d.id, l.house_bl AS "houseBl", d.divergence_type AS tipo, d.damage_type AS "tipoAvaria", d.qty_counted::float AS quantidade, d.notes AS observacao,
            NULLIF(d.lpn, '-') AS etiqueta, d.weight_kg::float AS peso, d.length_cm::float AS comprimento, d.width_cm::float AS largura, d.height_cm::float AS altura, d.scanned_by AS "registradaPor", d.scanned_at AS "registradaEm"
     FROM devanning_scans d LEFT JOIN devanning_lots l ON l.id = d.lot_id WHERE d.session_id = $1 AND NOT d.cancelada ORDER BY d.scanned_at DESC`,
    [id],
  ), pool.query(
    `SELECT u.lpn AS etiqueta, l.id AS "loteId", l.house_bl AS "houseBl", l.lote_codigo AS lote, l.consignee_name AS consignatario,
            u.aguarda_conferencia AS "aguardaConferencia", u.conferida_em AS "conferidaEm", u.conferida_por AS "conferidaPor", u.volumes::float AS volumes, u.embalagem, u.customs_regime AS regime,
            u.active_locks_count AS travas, u.status, u.created_at AS "geradaEm", ${CODIGO_CURTO_SQL} AS endereco,
            (l.deconsolidated_at IS NOT NULL AND u.status <> 'CANCELADA') AS "trocaPendente"
     FROM inventory_units u JOIN devanning_lots l ON l.id = u.devanning_lot_id
     LEFT JOIN warehouse_slots s ON s.id = u.current_slot_id LEFT JOIN warehouse_racks r ON r.id = s.rack_id
     WHERE u.devanning_session_id = $1 ORDER BY u.lpn`,
    [id],
  ), vistoriaDaDesova(pool, id)]);
  return { ...rows[0], documentoPendente: !rows[0].documentoEm && !rows[0].lacreRompidoEm, lotes, divergencias, etiquetas, pontos, fotos, temLacreAduaneiro: Boolean(rows[0].lacreAduaneiro) };
}

// Conferência às cegas: até o lacre ser conferido, quem confere não recebe os números manifestados, só sabe se há lacre aduaneiro.
export function esconderLacres(d) {
  const temLacreAduaneiro = Boolean(d.lacreAduaneiro);
  return { ...d, lacreOrigem: null, lacreAduaneiro: null, lacreOculto: true, temLacreAduaneiro };
}

// Condição do lacre: os dois lacres manifestados (origem e aduaneiro, se houver) precisam bater com os encontrados.
function condicaoDoLacre(s, encontrado, aduaneiro, rompido) {
  if (rompido) return 'ROMPIDO';
  if (!encontrado || (s.seal_customs_declared && !aduaneiro)) return 'AUSENTE';
  const confere = encontrado === s.seal_number.toUpperCase() && aduaneiro === (s.seal_customs_declared ?? '').toUpperCase();
  return confere ? 'INTEGRO' : 'DIVERGENTE';
}

// A recusa não mostra o número manifestado: a coordenação compara os dois na tela dela.
const RECUSA_LACRE = {
  DIVERGENTE: 'O lacre não confere com o manifesto.', AUSENTE: 'Falta lacre no contêiner.', ROMPIDO: 'O lacre já estava rompido.',
};

// Conferência do lacre antes de abrir: igual ao manifestado libera; diferente, rompido ou ausente trava a desova.
export function conferirLacre(id, { lacre, lacreAduaneiro, rompido }, ator, chave, dispositivo) {
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;
    const s = await sessaoTravada(client, id);
    let resultado;
    if (recusaSemLiberacao(s)) {
      resultado = recusaSemLiberacao(s);
    } else if (s.status !== 'ABERTA') {
      resultado = negado('LACRE_JA_CONFERIDO', null, 'O lacre desta desova já foi conferido.');
    } else {
      const encontrado = (txt(lacre, 40) ?? '').toUpperCase();
      const aduaneiro = (txt(lacreAduaneiro, 40) ?? '').toUpperCase();
      const condicao = condicaoDoLacre(s, encontrado, aduaneiro, rompido);
      const novoStatus = condicao === 'INTEGRO' ? 'EM_ANDAMENTO' : 'DIVERGENCIA';
      await client.query(
        'UPDATE devanning_sessions SET seal_found = $2, seal_condition = $3, status = $4, seal_customs_found = $5 WHERE id = $1',
        [id, encontrado || null, condicao, novoStatus, aduaneiro || null],
      );
      await registrarEventoDeLacre(client, id, encontrado || s.seal_number, condicao === 'ROMPIDO' ? 'ROMPIDO' : 'VERIFICADO', ator, dispositivo);
      if (aduaneiro) await registrarEventoDeLacre(client, id, aduaneiro, 'VERIFICADO', ator, dispositivo);
      const declarado = [s.seal_number, s.seal_customs_declared].filter(Boolean).join(' e ');
      await auditar(client, 'devanning_sessions', s.container_no, `LACRE_${condicao}`, ator, dispositivo, { declarado, encontrado, aduaneiro });
      resultado = condicao === 'INTEGRO'
        ? permitido(`Lacre ${declarado} confere com o manifesto. Pode romper.`)
        : negado(`LACRE_${condicao}`, 'lacre', `${RECUSA_LACRE[condicao]} Desova travada: não abra o contêiner, avise o coordenador e o fiscal.`);
    }
    await guardarResultado(client, chave, 'DESOVA_LACRE', ator, dispositivo, resultado);
    return resultado;
  });
}

async function registrarEventoDeLacre(client, id, numero, tipo, ator, dispositivo) {
  await client.query(
    'INSERT INTO seal_events (seal_number, session_id, event_type, actor_user, device_id) VALUES ($1, $2, $3, $4, $5)',
    [numero, id, tipo, ator.login, dispositivo],
  );
}

// Rompimento do lacre: abre o contêiner e inicia a desova. Exige lacre conferido (ou liberado) e todos os BLs etiquetados.
export function romperLacre(id, ator, chave, dispositivo) {
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;
    const s = await sessaoTravada(client, id);
    const lotes = await lotesComProgresso(client, id);
    const semEtiqueta = lotes.filter((l) => l.etiquetado < l.declarado - l.faltas);
    let resultado;
    if (s.status !== 'EM_ANDAMENTO') {
      resultado = negado('DESOVA_NAO_LIBERADA', null, s.status === 'ABERTA' ? 'Confira o lacre antes de romper.' : 'Desova travada ou fechada: não rompa o lacre.');
    } else if (s.seal_broken_at) {
      resultado = negado('LACRE_JA_ROMPIDO', null, 'O rompimento do lacre já foi registrado.');
    } else if (semEtiqueta.length > 0) {
      resultado = negado('ETIQUETAS_PENDENTES', null, `Gere as etiquetas antes de abrir o contêiner. Falta etiqueta em: ${semEtiqueta.map((l) => l.houseBl).join(', ')}.`);
    } else if (recusaSemLiberacao(s)) {
      resultado = recusaSemLiberacao(s);
    } else {
      await client.query('UPDATE devanning_sessions SET seal_broken_at = NOW(), seal_broken_by = $2 WHERE id = $1', [id, ator.login]);
      if (s.seal_condition !== 'ROMPIDO') await registrarEventoDeLacre(client, id, s.seal_number, 'ROMPIDO', ator, dispositivo);
      if (s.seal_customs_declared) await registrarEventoDeLacre(client, id, s.seal_customs_declared, 'ROMPIDO', ator, dispositivo);
      await auditar(client, 'devanning_sessions', s.container_no, 'LACRE_ROMPIDO_PARA_DESOVA', ator, dispositivo, { lacre: s.seal_number, aduaneiro: s.seal_customs_declared });
      resultado = permitido('Contêiner aberto. Cole a etiqueta em cada volume e bipe.');
    }
    await guardarResultado(client, chave, 'DESOVA_ROMPER_LACRE', ator, dispositivo, resultado);
    return resultado;
  });
}

export function liberarLacre(id, { fiscal, motivo }, ator) {
  return inTransaction(ator, async (client) => {
    const s = await sessaoTravada(client, id);
    if (s.status !== 'DIVERGENCIA') throw new DomainError({ status: 409, code: 'STATUS_INVALIDO', title: 'A desova não está travada por lacre' });
    if (!txt(fiscal) || !txt(motivo)) throw invalido('Informe o fiscal ciente e o motivo da liberação.');
    await client.query(
      "UPDATE devanning_sessions SET status = 'EM_ANDAMENTO', seal_released_by = $2, seal_fiscal = $3, seal_release_reason = $4 WHERE id = $1",
      [id, ator.login, txt(fiscal), txt(motivo, 500)],
    );
    await auditar(client, 'devanning_sessions', s.container_no, 'LACRE_LIBERADO', ator, null, { fiscal: txt(fiscal), motivo: txt(motivo, 500) });
    return { id, status: 'EM_ANDAMENTO' };
  });
}

async function etiquetaDoLote(client, lpn, loteId) {
  const { rows } = await client.query(
    `SELECT id, lpn, status, volumes::int AS volumes, aguarda_conferencia AS aguarda, devanning_lot_id AS "loteId"
     FROM inventory_units WHERE lpn = $1 AND devanning_lot_id = $2 AND status <> 'CANCELADA' FOR UPDATE`, [lpn, loteId]);
  return rows[0] ?? null;
}

export function registrarDivergencia(id, dados, ator, chave, dispositivo) {
  const { loteId, tipo, quantidade, observacao, etiqueta } = dados;
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;
    const s = await sessaoTravada(client, id);
    const qtd = Number(quantidade);
    const obs = txt(observacao, 500);
    let resultado;
    if (s.status !== 'EM_ANDAMENTO' || !s.seal_broken_at) {
      resultado = negado('DESOVA_NAO_LIBERADA', null, 'A desova precisa estar em andamento, com o lacre rompido.');
    } else if (!TIPOS_DIVERGENCIA.includes(tipo)) {
      resultado = negado('TIPO_INVALIDO', 'tipo', 'Tipo de divergência inválido.');
    } else if (!Number.isInteger(qtd) || qtd < 1) {
      resultado = negado('QUANTIDADE_INVALIDA', 'quantidade', 'Quantidade deve ser um número inteiro maior que zero.');
    } else if (tipo === 'AVARIA' && recusaDaAvaria(dados, null)) {
      resultado = recusaDaAvaria(dados, null);
    } else {
      const lote = (await lotesComProgresso(client, id)).find((l) => l.id === loteId);
      const limite = lote && { FALTA: -lote.diferenca - lote.faltas, SOBRA: lote.diferenca - lote.sobras }[tipo];
      if (!lote) {
        resultado = negado('LOTE_INVALIDO', 'lote', 'Lote não pertence a esta desova.');
      } else if (tipo !== 'AVARIA' && qtd > limite) {
        resultado = negado('QUANTIDADE_ACIMA_DA_DIFERENCA', 'quantidade', `BL ${lote.houseBl}: contado ${lote.contado} de ${lote.declarado}. ${tipo === 'FALTA' ? 'Falta' : 'Sobra'} a registrar: ${Math.max(limite, 0)}.`);
      } else if (tipo === 'AVARIA' && !txt(etiqueta)) {
        resultado = negado('ETIQUETA_OBRIGATORIA', 'etiqueta', 'Bipe a etiqueta do volume avariado para ele ficar travado.');
      } else {
        const lpn = txt(etiqueta, 64)?.toUpperCase() ?? null;
        const u = lpn ? await etiquetaDoLote(client, lpn, loteId) : null;
        // Sem esta recusa, a avaria seria registrada sem travar a etiqueta e o conferente não saberia.
        const recusa = lpn && !u ? negado('ETIQUETA_INVALIDA', 'etiqueta', `A etiqueta ${lpn} não é do BL ${lote.houseBl}.`)
          : tipo !== 'AVARIA' ? null
            : recusaDaAvaria(dados, u.aguarda ? null : u.volumes)
              ?? (!u.aguarda && qtd < u.volumes && !podeSeparar(u.status) ? negado('STATUS_INVALIDO', 'etiqueta', `Etiqueta ${lpn} está com status ${u.status} e não pode ser separada.`) : null);
        if (recusa) {
          await guardarResultado(client, chave, 'DESOVA_DIVERGENCIA', ator, dispositivo, recusa);
          return recusa;
        }
        const avaria = tipo === 'AVARIA' ? await registrarAvaria(client, s, u, dados, ator, dispositivo) : null;
        if (!avaria) await inserirOcorrencia(client, s, { loteId, unidade: u, tipo, quantidade: qtd, observacao: obs }, ator, dispositivo);
        await auditar(client, 'devanning_sessions', s.container_no, `DIVERGENCIA_${tipo}`, ator, dispositivo, { houseBl: lote.houseBl, quantidade: qtd, etiqueta: lpn });
        resultado = permitido(`${tipo.charAt(0) + tipo.slice(1).toLowerCase()} de ${qtd} volume(s) registrada no BL ${lote.houseBl}.${avaria?.separada ? ` Cole a etiqueta ${avaria.etiqueta} nos volumes avariados.` : ''}`,
          avaria ? { etiquetaAvariada: avaria.etiqueta, etiquetaNova: avaria.separada } : {});
      }
    }
    await guardarResultado(client, chave, 'DESOVA_DIVERGENCIA', ator, dispositivo, resultado);
    return resultado;
  });
}

// Desfaz um registro de falta, sobra ou avaria lançado por engano. Não apaga; a trava de avaria sai pela tela de Travas.
export function cancelarDivergencia(id, divergenciaId, ator, coordenacao) {
  return inTransaction(ator, async (client) => {
    const s = await sessaoTravada(client, id);
    if (s.status !== 'EM_ANDAMENTO') throw new DomainError({ status: 409, code: 'STATUS_INVALIDO', title: 'A desova não está em andamento' });
    const { rowCount: avaria } = await client.query("SELECT 1 FROM devanning_scans WHERE id = $1 AND session_id = $2 AND divergence_type = 'AVARIA'", [divergenciaId, id]);
    if (avaria > 0 && !coordenacao) throw new DomainError({ status: 403, code: 'SO_COORDENACAO_DESFAZ', title: 'Avaria registrada: só a coordenação desfaz' });
    const { rows } = await client.query(
      'UPDATE devanning_scans SET cancelada = TRUE WHERE id = $1 AND session_id = $2 AND NOT cancelada RETURNING divergence_type AS tipo, qty_counted::float AS quantidade',
      [divergenciaId, id],
    );
    if (rows.length === 0) throw new DomainError({ status: 404, code: 'DIVERGENCIA_NAO_ENCONTRADA', title: 'Registro não encontrado ou já desfeito' });
    await auditar(client, 'devanning_sessions', s.container_no, 'DIVERGENCIA_CANCELADA', ator, null, { ...rows[0], registro: divergenciaId });
    return { id: divergenciaId, cancelada: true };
  });
}

export function fecharDesova(id, { justificativa }, ator) {
  return inTransaction(ator, async (client) => {
    const s = await sessaoTravada(client, id);
    if (s.status !== 'EM_ANDAMENTO') throw new DomainError({ status: 409, code: 'STATUS_INVALIDO', title: 'Só fecha desova em andamento (lacre conferido ou liberado)' });
    if (!s.seal_broken_at) return negado('LACRE_NAO_ROMPIDO', null, 'O contêiner ainda não foi aberto.');
    const { rows: trocas } = await client.query(
      `SELECT u.lpn FROM inventory_units u JOIN devanning_lots l ON l.id = u.devanning_lot_id
       WHERE l.session_id = $1 AND l.deconsolidated_at IS NOT NULL AND u.status <> 'CANCELADA' ORDER BY u.lpn`, [id]);
    if (trocas.length > 0) return negado('TROCA_PENDENTE', null, `BL desconsolidado: falta trocar ${trocas.length} etiqueta(s), a partir da ${trocas[0].lpn}. Use Coletor > Trocar etiqueta.`);
    const lotes = await lotesComProgresso(client, id);
    const pendentes = lotes.filter((l) => !l.conferido);
    if (pendentes.length > 0) {
      const lista = pendentes.map((l) => `${l.houseBl}: contado ${l.contado} de ${l.declarado}`).join('; ');
      return negado('LOTES_NAO_CONFERIDOS', null, `Diferença sem falta/sobra registrada — ${lista}.`);
    }
    const falta = await faltaRegistrar(client, id);
    if (falta) return falta;
    const pontos = await pontosPendentes(client, id);
    if (pontos.length > 0) return negado('VISTORIA_PENDENTE', null, `Vistoria de 7 pontos incompleta. Falta resposta ou foto em: ${pontos.join(', ')}.`);
    if (await fotoVazioPendente(client, id)) return negado('FOTO_VAZIO_PENDENTE', null, 'Falta a foto do contêiner vazio.');
    const { pontos: respostas } = await vistoriaDaDesova(client, id);
    const temDivergencia = respostas.some((p) => !p.ok) || lotes.some((l) => l.faltas > 0 || l.sobras > 0 || l.avarias > 0 || l.divergentes > 0 || l.pendencias.length > 0) || s.seal_condition !== 'INTEGRO';
    const just = txt(justificativa, 1000);
    if (temDivergencia && !just) return negado('JUSTIFICATIVA_OBRIGATORIA', 'justificativa', 'Há ocorrência, lote pendente, problema na vistoria ou lacre não íntegro: informe a justificativa.');
    await client.query(
      "UPDATE devanning_sessions SET status = 'CONCLUIDA', closed_at = NOW(), closed_by = $2, close_justification = $3 WHERE id = $1",
      [id, ator.login, just],
    );
    // Etiqueta que sobrou (volume que não veio, ou mais de um volume amarrado noutra etiqueta) sai de uso.
    const { rows: semVolume } = await client.query(
      "SELECT id, lpn FROM inventory_units WHERE devanning_session_id = $1 AND aguarda_conferencia AND status <> 'CANCELADA'", [id]);
    await cancelarUnidades(client, semVolume, 'Etiqueta não usada na desova', ator, { conteiner: s.container_no });
    await auditar(client, 'devanning_sessions', s.container_no, 'DESOVA_FECHADA', ator, null, { justificativa: just, etiquetasCanceladas: semVolume.length });
    const total = lotes.reduce((a, l) => a + l.contado, 0);
    return permitido(`Desova do contêiner ${s.container_no} fechada: ${total} volume(s), contêiner vazio. As etiquetas seguem para o endereçamento.`);
  });
}

// Voltar ao status anterior (para teste e correção, só administrador). Nada é apagado:
// - fechada -> em andamento (reabre);
// - em andamento ou lacre divergente -> aguardando lacre: etiquetas ainda não endereçadas ficam CANCELADAS,
//   divergências ficam canceladas e a conferência do lacre é desfeita.
export function reverterDesova(id, ator) {
  return inTransaction(ator, async (client) => {
    const s = await sessaoTravada(client, id);
    if (s.status === 'CONCLUIDA') {
      await client.query("UPDATE devanning_sessions SET status = 'EM_ANDAMENTO', closed_at = NULL, closed_by = NULL, close_justification = NULL WHERE id = $1", [id]);
      await auditar(client, 'devanning_sessions', s.container_no, 'DESOVA_STATUS_REVERTIDO', ator, null, { de: 'FECHADA', para: 'EM_ANDAMENTO' });
      return { id, status: 'EM_ANDAMENTO', mensagem: 'Desova reaberta (em andamento).' };
    }
    if (s.status === 'EM_ANDAMENTO' || s.status === 'DIVERGENCIA') {
      const { rows: enderecadas } = await client.query(
        `SELECT COUNT(*)::int AS n FROM inventory_units
         WHERE devanning_session_id = $1 AND status NOT IN ('DESOVA_PENDENTE', 'CANCELADA')`,
        [id],
      );
      if (enderecadas[0].n > 0) {
        throw new DomainError({ status: 409, code: 'ETIQUETAS_JA_ENDERECADAS', title: `${enderecadas[0].n} etiqueta(s) já saíram da desova (endereçadas). Volte essas etiquetas antes.` });
      }
      const { rows: ids } = await client.query(
        "SELECT id, lpn FROM inventory_units WHERE devanning_session_id = $1 AND status = 'DESOVA_PENDENTE'", [id]);
      await cancelarUnidades(client, ids, 'Desova voltou para aguardando lacre', ator, { conteiner: s.container_no });
      await client.query('UPDATE devanning_inspections SET cancelada = TRUE WHERE session_id = $1', [id]);
      await client.query('UPDATE devanning_photos SET cancelada = TRUE WHERE session_id = $1', [id]);
      await client.query('UPDATE devanning_scans SET cancelada = TRUE WHERE session_id = $1', [id]);
      await client.query("UPDATE devanning_requests SET status = 'CANCELADA' WHERE session_id = $1 AND status = 'ABERTA'", [id]);
      await client.query(
        `UPDATE devanning_sessions SET status = 'ABERTA', seal_found = NULL, seal_condition = NULL,
           seal_customs_found = NULL, seal_broken_at = NULL, seal_broken_by = NULL,
           seal_released_by = NULL, seal_fiscal = NULL, seal_release_reason = NULL WHERE id = $1`, [id]);
      await auditar(client, 'devanning_sessions', s.container_no, 'DESOVA_STATUS_REVERTIDO', ator, null,
        { de: s.status === 'DIVERGENCIA' ? 'LACRE_DIVERGENTE' : 'EM_ANDAMENTO', para: 'AGUARDANDO_LACRE', etiquetasCanceladas: ids.length });
      return { id, status: 'AGUARDANDO_LACRE', mensagem: `Desova voltou para aguardando lacre. ${ids.length} etiqueta(s) cancelada(s).` };
    }
    throw new DomainError({ status: 409, code: 'SEM_STATUS_ANTERIOR', title: 'A desova já está no início (aguardando lacre).' });
  });
}

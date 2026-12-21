// Desova de contêiner por lote (BL house). Regras do piloto, definidas com especialistas em alfândega e operação:
// - Contêiner com BL master, CE master e lacre(s) declarado(s); lote = BL house com regime próprio e volumes declarados.
// - Lacre conferido no coletor: divergente/rompido trava a desova até o coordenador liberar com o nome do fiscal,
//   e as etiquetas daquele contêiner nascem com trava de lacre.
// - Etiquetas (LPN) geradas pelo servidor, herdam regime, BL house e lote; avaria trava a etiqueta.
// - Fecha só com contado = declarado ou diferença coberta por falta/sobra registrada (com justificativa).
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { auditar, guardarResultado, negado, permitido, resultadoGuardado } from '../coletor/service.js';

const REGIMES = ['NACIONAL', 'DTA', 'IMPORTACAO', 'ENTREPOSTO', 'TRANSBORDO'];
const TIPOS_DIVERGENCIA = ['SOBRA', 'FALTA', 'AVARIA'];
const MAX_VOLUMES_ETIQUETA = 9999;
const VALOR_LETRA = 'A10B12C13D14E15F16G17H18I19J20K21L23M24N25O26P27Q28R29S30T31U32V34W35X36Y37Z38';

function invalido(detail) {
  return new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail });
}
function txt(v, max = 120) {
  const t = typeof v === 'string' ? v.trim() : '';
  return t ? t.slice(0, max) : null;
}
function obrigatorio(v, campo, max) {
  const t = txt(v, max);
  if (!t) throw invalido(`${campo} é obrigatório.`);
  return t;
}

// Número de contêiner ISO 6346: 4 letras + 6 dígitos + dígito verificador.
export function conteinerValido(codigo) {
  if (!/^[A-Z]{4}[0-9]{7}$/.test(codigo)) return false;
  let soma = 0;
  for (let i = 0; i < 10; i += 1) {
    const c = codigo[i];
    const valor = /[0-9]/.test(c) ? Number(c) : Number(VALOR_LETRA.match(new RegExp(`${c}([0-9]{2})`))[1]);
    soma += valor * 2 ** i;
  }
  return ((soma % 11) % 10) === Number(codigo[10]);
}

export function parseNovaDesova(body) {
  const conteiner = (txt(body?.conteiner, 11) ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!conteinerValido(conteiner)) throw invalido('Número do contêiner inválido (ex.: MSCU1234565, com dígito verificador).');
  const lotes = Array.isArray(body?.lotes) ? body.lotes : [];
  if (lotes.length === 0) throw invalido('Informe pelo menos um lote (BL house).');
  const vistos = new Set();
  const lotesOk = lotes.map((l, i) => {
    const houseBl = obrigatorio(l.houseBl, `BL house do lote ${i + 1}`, 40).toUpperCase();
    if (vistos.has(houseBl)) throw invalido(`BL house ${houseBl} repetido.`);
    vistos.add(houseBl);
    if (!REGIMES.includes(l.regime)) throw invalido(`Regime inválido no lote ${houseBl}.`);
    const quantidade = Number(l.quantidade);
    if (!Number.isInteger(quantidade) || quantidade <= 0) throw invalido(`Quantidade de volumes inválida no lote ${houseBl}.`);
    return {
      houseBl, ceHouse: obrigatorio(l.ceHouse, `CE house do lote ${houseBl}`, 30), consignatario: obrigatorio(l.consignatario, `Consignatário do lote ${houseBl}`),
      cnpj: txt(l.cnpj, 20), regime: l.regime, quantidade, especie: txt(l.especie, 30) ?? 'VOLUME', ncm: txt(l.ncm, 10), dta: txt(l.dta, 40),
    };
  });
  const previsto = body.previsto ? new Date(body.previsto) : null;
  return {
    conteiner,
    masterBl: obrigatorio(body.masterBl, 'BL master', 40).toUpperCase(),
    ceMaster: obrigatorio(body.ceMaster, 'CE master', 30),
    lacreOrigem: obrigatorio(body.lacreOrigem, 'Lacre de origem', 40).toUpperCase(),
    lacreAduaneiro: txt(body.lacreAduaneiro, 40)?.toUpperCase() ?? null,
    doca: txt(body.doca, 20)?.toUpperCase() ?? null,
    previsto: previsto && !Number.isNaN(previsto.getTime()) ? previsto : null,
    lotes: lotesOk,
  };
}

function naoEncontrada() {
  return new DomainError({ status: 404, code: 'DESOVA_NAO_ENCONTRADA', title: 'Desova não encontrada' });
}

export function criarDesova(d, ator) {
  return inTransaction(ator, async (client) => {
    const { rows } = await client.query(
      `INSERT INTO devanning_sessions (container_no, seal_number, seal_customs_declared, master_bl, ce_master, dock_code, scheduled_at, opened_by, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ABERTA') RETURNING id`,
      [d.conteiner, d.lacreOrigem, d.lacreAduaneiro, d.masterBl, d.ceMaster, d.doca, d.previsto, ator.login],
    );
    const id = rows[0].id;
    for (const l of d.lotes) {
      await client.query(
        `INSERT INTO devanning_lots (session_id, house_bl, ce_house, consignee_name, consignee_tax_id, customs_regime, qty_declared, especie, ncm_code, dta_number, lote_codigo)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $2)`,
        [id, l.houseBl, l.ceHouse, l.consignatario, l.cnpj, l.regime, l.quantidade, l.especie, l.ncm, l.dta],
      );
    }
    await auditar(client, 'devanning_sessions', d.conteiner, 'DESOVA_CRIADA', ator, null, { masterBl: d.masterBl, lotes: d.lotes.length });
    return { id, conteiner: d.conteiner };
  });
}

// Progresso de cada lote: declarado, contado (volumes das etiquetas geradas), faltas, sobras e avarias registradas.
async function lotesComProgresso(executor, sessionId) {
  const { rows } = await executor.query(
    `SELECT l.id, l.house_bl AS "houseBl", l.ce_house AS "ceHouse", l.consignee_name AS consignatario, l.customs_regime AS regime,
            l.qty_declared::float AS declarado, l.especie, l.dta_number AS dta,
            COALESCE((SELECT SUM(u.volumes) FROM inventory_units u WHERE u.devanning_lot_id = l.id AND u.status <> 'CANCELADA'), 0)::float AS contado,
            COALESCE((SELECT COUNT(*) FROM inventory_units u WHERE u.devanning_lot_id = l.id AND u.status <> 'CANCELADA'), 0)::int AS etiquetas,
            COALESCE((SELECT SUM(qty_counted) FROM devanning_scans d WHERE d.lot_id = l.id AND NOT d.cancelada AND d.divergence_type = 'FALTA'), 0)::float AS faltas,
            COALESCE((SELECT SUM(qty_counted) FROM devanning_scans d WHERE d.lot_id = l.id AND NOT d.cancelada AND d.divergence_type = 'SOBRA'), 0)::float AS sobras,
            COALESCE((SELECT SUM(qty_counted) FROM devanning_scans d WHERE d.lot_id = l.id AND NOT d.cancelada AND d.divergence_type = 'AVARIA'), 0)::float AS avarias
     FROM devanning_lots l WHERE l.session_id = $1 ORDER BY l.house_bl`,
    [sessionId],
  );
  return rows.map((l) => {
    const diferenca = l.contado - l.declarado;
    const conferido = diferenca === 0 || (diferenca < 0 && l.faltas === -diferenca) || (diferenca > 0 && l.sobras === diferenca);
    return { ...l, diferenca, conferido };
  });
}

const STATUS_SESSAO = `CASE s.status WHEN 'ABERTA' THEN 'AGUARDANDO_LACRE' WHEN 'DIVERGENCIA' THEN 'LACRE_DIVERGENTE'
                         WHEN 'EM_ANDAMENTO' THEN 'EM_ANDAMENTO' WHEN 'CONCLUIDA' THEN 'FECHADA' ELSE s.status::text END`;

export async function listarDesovas({ abertas = false, filtro = null } = {}) {
  const situacao = abertas || filtro === 'pendentes'
    ? "AND s.status IN ('ABERTA', 'EM_ANDAMENTO', 'DIVERGENCIA')"
    : filtro === 'fechadas' ? "AND s.status = 'CONCLUIDA'" : '';
  const { rows } = await pool.query(
    `SELECT s.id, s.container_no AS conteiner, s.master_bl AS "masterBl", s.dock_code AS doca, s.scheduled_at AS previsto,
            s.opened_at AS "criadaEm", ${STATUS_SESSAO} AS status, s.seal_condition AS "condicaoLacre",
            (SELECT COUNT(*) FROM devanning_lots l WHERE l.session_id = s.id)::int AS lotes,
            COALESCE((SELECT SUM(qty_declared) FROM devanning_lots l WHERE l.session_id = s.id), 0)::float AS declarado,
            COALESCE((SELECT SUM(u.volumes) FROM inventory_units u WHERE u.devanning_session_id = s.id AND u.devanning_lot_id IS NOT NULL AND u.status <> 'CANCELADA'), 0)::float AS contado,
            (SELECT COUNT(*) FROM devanning_scans d WHERE d.session_id = s.id AND NOT d.cancelada)::int AS divergencias
     FROM devanning_sessions s
     WHERE s.master_bl IS NOT NULL ${situacao}
     ORDER BY COALESCE(s.scheduled_at, s.opened_at) DESC
     LIMIT 200`,
  );
  return rows;
}

export async function detalheDesova(id) {
  const { rows } = await pool.query(
    `SELECT s.id, s.container_no AS conteiner, s.master_bl AS "masterBl", s.ce_master AS "ceMaster",
            s.seal_number AS "lacreOrigem", s.seal_customs_declared AS "lacreAduaneiro", s.seal_found AS "lacreEncontrado",
            s.seal_condition AS "condicaoLacre", s.seal_fiscal AS fiscal, s.seal_release_reason AS "motivoLiberacao",
            s.dock_code AS doca, s.scheduled_at AS previsto, ${STATUS_SESSAO} AS status, s.closed_at AS "fechadaEm",
            s.closed_by AS "fechadaPor", s.close_justification AS justificativa
     FROM devanning_sessions s WHERE s.id = $1 AND s.master_bl IS NOT NULL`,
    [id],
  );
  if (rows.length === 0) throw naoEncontrada();
  const lotes = await lotesComProgresso(pool, id);
  const { rows: divergencias } = await pool.query(
    `SELECT d.id, l.house_bl AS "houseBl", d.divergence_type AS tipo, d.qty_counted::float AS quantidade, d.notes AS observacao,
            NULLIF(d.lpn, '-') AS etiqueta, d.scanned_by AS "registradaPor", d.scanned_at AS "registradaEm"
     FROM devanning_scans d LEFT JOIN devanning_lots l ON l.id = d.lot_id WHERE d.session_id = $1 AND NOT d.cancelada ORDER BY d.scanned_at DESC`,
    [id],
  );
  const { rows: etiquetas } = await pool.query(
    `SELECT u.lpn AS etiqueta, l.house_bl AS "houseBl", u.volumes::float AS volumes, u.customs_regime AS regime,
            u.active_locks_count AS travas, u.status, u.created_at AS "geradaEm"
     FROM inventory_units u JOIN devanning_lots l ON l.id = u.devanning_lot_id
     WHERE u.devanning_session_id = $1 ORDER BY u.created_at DESC`,
    [id],
  );
  return { ...rows[0], lotes, divergencias, etiquetas };
}

async function sessaoTravada(client, id) {
  const { rows } = await client.query(
    'SELECT id, container_no, seal_number, status, seal_condition FROM devanning_sessions WHERE id = $1 AND master_bl IS NOT NULL FOR UPDATE',
    [id],
  );
  if (rows.length === 0) throw naoEncontrada();
  return rows[0];
}

// Conferência do lacre na abertura: igual ao declarado libera; diferente, rompido ou ausente trava a desova.
export function conferirLacre(id, { lacre, rompido }, ator, chave, dispositivo) {
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;
    const s = await sessaoTravada(client, id);
    let resultado;
    if (s.status !== 'ABERTA') {
      resultado = negado('LACRE_JA_CONFERIDO', null, 'O lacre desta desova já foi conferido.');
    } else {
      const encontrado = (lacre ?? '').trim().toUpperCase();
      const condicao = rompido ? 'ROMPIDO' : !encontrado ? 'AUSENTE' : encontrado === s.seal_number ? 'INTEGRO' : 'DIVERGENTE';
      const novoStatus = condicao === 'INTEGRO' ? 'EM_ANDAMENTO' : 'DIVERGENCIA';
      await client.query(
        'UPDATE devanning_sessions SET seal_found = $2, seal_condition = $3, status = $4 WHERE id = $1',
        [id, encontrado || null, condicao, novoStatus],
      );
      await client.query(
        `INSERT INTO seal_events (seal_number, session_id, event_type, actor_user, device_id) VALUES ($1, $2, $3, $4, $5)`,
        [encontrado || s.seal_number, id, condicao === 'ROMPIDO' ? 'ROMPIDO' : 'VERIFICADO', ator.login, dispositivo],
      );
      await auditar(client, 'devanning_sessions', s.container_no, `LACRE_${condicao}`, ator, dispositivo, { declarado: s.seal_number, encontrado });
      resultado = condicao === 'INTEGRO'
        ? permitido(`Lacre ${encontrado} confere. Desova liberada.`)
        : negado(`LACRE_${condicao}`, 'lacre', `Lacre ${condicao.toLowerCase()} (declarado ${s.seal_number}). Desova travada: avise o coordenador e o fiscal.`);
    }
    await guardarResultado(client, chave, 'DESOVA_LACRE', ator, dispositivo, resultado);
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

// Gera uma etiqueta (LPN) para o lote, com N volumes. Herda regime, BL house, lote e DTA. Lacre não íntegro => trava de lacre.
export function gerarEtiqueta(id, { loteId, volumes }, ator, chave, dispositivo) {
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;
    const s = await sessaoTravada(client, id);
    const qtd = Number(volumes ?? 1);
    let resultado;
    if (s.status !== 'EM_ANDAMENTO') {
      resultado = negado('DESOVA_NAO_LIBERADA', null, s.status === 'ABERTA' ? 'Confira o lacre antes de contar.' : 'Desova travada ou fechada.');
    } else if (!Number.isInteger(qtd) || qtd < 1 || qtd > MAX_VOLUMES_ETIQUETA) {
      resultado = negado('VOLUMES_INVALIDOS', 'volumes', 'Volumes por etiqueta deve ser um número inteiro de 1 a 9999.');
    } else {
      const { rows: lotes } = await client.query(
        'SELECT id, house_bl, customs_regime, dta_number, ncm_code, lote_codigo, qty_declared FROM devanning_lots WHERE id = $1 AND session_id = $2',
        [loteId, id],
      );
      if (lotes.length === 0) {
        resultado = negado('LOTE_INVALIDO', 'lote', 'Lote não pertence a esta desova.');
      } else {
        const l = lotes[0];
        const { rows: seq } = await client.query("SELECT 'L' || lpad(nextval('lpn_desova_seq')::text, 9, '0') AS lpn");
        const lpn = seq[0].lpn;
        const { rows: u } = await client.query(
          `INSERT INTO inventory_units (lpn, customs_regime, dta_number, devanning_session_id, devanning_lot_id, status, lote_codigo, volumes, bl_number, ncm_code)
           VALUES ($1, $2, $3, $4, $5, 'DESOVA_PENDENTE', $6, $7, $8, $9) RETURNING id`,
          [lpn, l.customs_regime, l.dta_number, id, l.id, l.lote_codigo, qtd, l.house_bl, l.ncm_code],
        );
        if (s.seal_condition !== 'INTEGRO') {
          await client.query(
            `INSERT INTO unit_locks (unit_id, lock_type, reference_code, reason, applied_by)
             VALUES ($1, 'BLOQ_LACRE', $2, 'Lacre não íntegro na desova (aguarda vistoria)', $3)`,
            [u[0].id, s.container_no, ator.login],
          );
        }
        await auditar(client, 'inventory_units', lpn, 'ETIQUETA_GERADA_DESOVA', ator, dispositivo, { conteiner: s.container_no, houseBl: l.house_bl, volumes: qtd });
        const { rows: soma } = await client.query("SELECT COALESCE(SUM(volumes), 0)::float AS contado FROM inventory_units WHERE devanning_lot_id = $1 AND status <> 'CANCELADA'", [l.id]);
        resultado = permitido(`Etiqueta ${lpn} gerada: ${qtd} volume(s) do BL ${l.house_bl}.`, {
          etiqueta: lpn, contado: soma[0].contado, declarado: Number(l.qty_declared), houseBl: l.house_bl, regime: l.customs_regime,
        });
      }
    }
    await guardarResultado(client, chave, 'DESOVA_ETIQUETA', ator, dispositivo, resultado);
    return resultado;
  });
}

// Cancela uma etiqueta gerada por engano (ainda sem posição e com a desova aberta). Não apaga: fica CANCELADA no histórico.
export function cancelarEtiqueta(id, lpn, ator) {
  return inTransaction(ator, async (client) => {
    const s = await sessaoTravada(client, id);
    if (s.status === 'CONCLUIDA') throw new DomainError({ status: 409, code: 'DESOVA_FECHADA', title: 'Desova fechada: etiqueta não pode ser cancelada' });
    const { rows } = await client.query(
      "SELECT id FROM inventory_units WHERE lpn = $1 AND devanning_session_id = $2 AND current_slot_id IS NULL AND status = 'DESOVA_PENDENTE' FOR UPDATE",
      [lpn, id],
    );
    if (rows.length === 0) throw new DomainError({ status: 409, code: 'ETIQUETA_NAO_CANCELAVEL', title: 'Etiqueta não encontrada nesta desova ou já endereçada' });
    await client.query(
      `UPDATE unit_locks SET is_active = FALSE, released_by = $2, released_at = NOW(), unlock_reason = 'Etiqueta cancelada na desova'
       WHERE unit_id = $1 AND is_active`,
      [rows[0].id, ator.login],
    );
    await client.query("UPDATE inventory_units SET status = 'CANCELADA', updated_at = NOW() WHERE id = $1", [rows[0].id]);
    await auditar(client, 'inventory_units', lpn, 'ETIQUETA_CANCELADA_DESOVA', ator, null, { conteiner: s.container_no });
    return { etiqueta: lpn, cancelada: true };
  });
}

export function registrarDivergencia(id, { loteId, tipo, quantidade, observacao, etiqueta }, ator, chave, dispositivo) {
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;
    const s = await sessaoTravada(client, id);
    const qtd = Number(quantidade);
    const obs = txt(observacao, 500);
    let resultado;
    if (s.status !== 'EM_ANDAMENTO') {
      resultado = negado('DESOVA_NAO_LIBERADA', null, 'A desova precisa estar em andamento.');
    } else if (!TIPOS_DIVERGENCIA.includes(tipo)) {
      resultado = negado('TIPO_INVALIDO', 'tipo', 'Tipo de divergência inválido.');
    } else if (!Number.isInteger(qtd) || qtd < 1) {
      resultado = negado('QUANTIDADE_INVALIDA', 'quantidade', 'Quantidade deve ser um número inteiro maior que zero.');
    } else if (tipo === 'AVARIA' && !obs) {
      resultado = negado('OBSERVACAO_OBRIGATORIA', 'observacao', 'Descreva a avaria.');
    } else {
      const { rows: lotes } = await client.query('SELECT id, house_bl FROM devanning_lots WHERE id = $1 AND session_id = $2', [loteId, id]);
      if (lotes.length === 0) {
        resultado = negado('LOTE_INVALIDO', 'lote', 'Lote não pertence a esta desova.');
      } else {
        let unitId = null;
        const lpn = txt(etiqueta, 64)?.toUpperCase() ?? null;
        if (lpn) {
          const { rows } = await client.query('SELECT id FROM inventory_units WHERE lpn = $1 AND devanning_lot_id = $2', [lpn, loteId]);
          unitId = rows[0]?.id ?? null;
        }
        await client.query(
          `INSERT INTO devanning_scans (session_id, lot_id, unit_id, lpn, divergence_type, qty_counted, notes, idempotency_key, scanned_by, device_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [id, loteId, unitId, lpn ?? '-', tipo, qtd, obs, chave, ator.login, dispositivo],
        );
        if (tipo === 'AVARIA' && unitId) {
          await client.query(
            `INSERT INTO unit_locks (unit_id, lock_type, reference_code, reason, applied_by)
             VALUES ($1, 'BLOQ_AVARIA', $2, $3, $4) ON CONFLICT DO NOTHING`,
            [unitId, s.container_no, `Avaria na desova: ${obs}`, ator.login],
          );
        }
        await auditar(client, 'devanning_sessions', s.container_no, `DIVERGENCIA_${tipo}`, ator, dispositivo, { houseBl: lotes[0].house_bl, quantidade: qtd, etiqueta: lpn });
        resultado = permitido(`${tipo.charAt(0) + tipo.slice(1).toLowerCase()} de ${qtd} volume(s) registrada no BL ${lotes[0].house_bl}.`);
      }
    }
    await guardarResultado(client, chave, 'DESOVA_DIVERGENCIA', ator, dispositivo, resultado);
    return resultado;
  });
}

export function fecharDesova(id, { justificativa }, ator) {
  return inTransaction(ator, async (client) => {
    const s = await sessaoTravada(client, id);
    if (s.status !== 'EM_ANDAMENTO') throw new DomainError({ status: 409, code: 'STATUS_INVALIDO', title: 'Só fecha desova em andamento (lacre conferido ou liberado)' });
    const lotes = await lotesComProgresso(client, id);
    const pendentes = lotes.filter((l) => !l.conferido);
    if (pendentes.length > 0) {
      const lista = pendentes.map((l) => `${l.houseBl}: contado ${l.contado} de ${l.declarado}`).join('; ');
      return negado('LOTES_NAO_CONFERIDOS', null, `Diferença sem falta/sobra registrada — ${lista}.`);
    }
    const temDivergencia = lotes.some((l) => l.faltas > 0 || l.sobras > 0 || l.avarias > 0) || s.seal_condition !== 'INTEGRO';
    const just = txt(justificativa, 1000);
    if (temDivergencia && !just) return negado('JUSTIFICATIVA_OBRIGATORIA', 'justificativa', 'Há divergência ou lacre não íntegro: informe a justificativa.');
    await client.query(
      "UPDATE devanning_sessions SET status = 'CONCLUIDA', closed_at = NOW(), closed_by = $2, close_justification = $3 WHERE id = $1",
      [id, ator.login, just],
    );
    await auditar(client, 'devanning_sessions', s.container_no, 'DESOVA_FECHADA', ator, null, { justificativa: just });
    const total = lotes.reduce((a, l) => a + l.contado, 0);
    return permitido(`Desova do contêiner ${s.container_no} fechada: ${total} volume(s). As etiquetas seguem para o endereçamento.`);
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
      const { rows: unidades } = await client.query(
        "SELECT id FROM inventory_units WHERE devanning_session_id = $1 AND status = 'DESOVA_PENDENTE'", [id]);
      const ids = unidades.map((u) => u.id);
      await client.query(
        `UPDATE unit_locks SET is_active = FALSE, released_by = $2, released_at = NOW(), unlock_reason = 'Desova voltou para aguardando lacre'
         WHERE unit_id = ANY($1) AND is_active`, [ids, ator.login]);
      await client.query("UPDATE inventory_units SET status = 'CANCELADA', updated_at = NOW() WHERE id = ANY($1)", [ids]);
      await client.query('UPDATE devanning_scans SET cancelada = TRUE WHERE session_id = $1', [id]);
      await client.query(
        `UPDATE devanning_sessions SET status = 'ABERTA', seal_found = NULL, seal_condition = NULL,
           seal_released_by = NULL, seal_fiscal = NULL, seal_release_reason = NULL WHERE id = $1`, [id]);
      await auditar(client, 'devanning_sessions', s.container_no, 'DESOVA_STATUS_REVERTIDO', ator, null,
        { de: s.status === 'DIVERGENCIA' ? 'LACRE_DIVERGENTE' : 'EM_ANDAMENTO', para: 'AGUARDANDO_LACRE', etiquetasCanceladas: ids.length });
      return { id, status: 'AGUARDANDO_LACRE', mensagem: `Desova voltou para aguardando lacre. ${ids.length} etiqueta(s) cancelada(s).` };
    }
    throw new DomainError({ status: 409, code: 'SEM_STATUS_ANTERIOR', title: 'A desova já está no início (aguardando lacre).' });
  });
}

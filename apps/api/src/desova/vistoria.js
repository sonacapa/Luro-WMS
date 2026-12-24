// Vistoria de 7 pontos do contêiner vazio e fotos da desova.
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { auditar } from '../coletor/service.js';
import { TOTAL_PONTOS, ehJpeg, invalido, lotesComProgresso, miniaturaValida, sessaoTravada, txt } from './comum.js';

const TIPOS_FOTO = ['LACRE', 'DESOVA', 'CARGA', 'AVARIA', 'IDENTIFICACAO', ...Array.from({ length: TOTAL_PONTOS }, (_, i) => `PONTO_${i + 1}`)];
const MAX_FOTOS_POR_ALVO = 50;
// A desova é fotografada do cheio ao vazio, a cada retirada.
const MAX_FOTOS_DESOVA = 300;

function exigirNaoFechada(s) {
  if (s.status === 'CONCLUIDA') throw new DomainError({ status: 409, code: 'DESOVA_FECHADA', title: 'Desova fechada: não aceita mais registros' });
}

// A vistoria (respostas e fotos dos pontos) é do contêiner vazio: só depois de todos os BLs conferidos.
async function exigirConteinerVazio(client, s) {
  const lotes = await lotesComProgresso(client, s.id);
  if (!s.seal_broken_at || lotes.some((l) => !l.conferido)) {
    throw new DomainError({ status: 409, code: 'LOTES_NAO_CONFERIDOS', title: 'Confira todos os BLs antes da vistoria do contêiner vazio' });
  }
}

export function registrarPonto(id, { ponto, ok, observacao }, ator, dispositivo) {
  const numero = Number(ponto);
  const obs = txt(observacao, 500);
  if (!Number.isInteger(numero) || numero < 1 || numero > TOTAL_PONTOS) throw invalido(`Ponto da vistoria deve ser de 1 a ${TOTAL_PONTOS}.`);
  if (typeof ok !== 'boolean') throw invalido('Informe se o ponto está em ordem.');
  if (!ok && !obs) throw invalido('Descreva o problema encontrado no ponto.');
  return inTransaction(ator, async (client) => {
    const s = await sessaoTravada(client, id);
    exigirNaoFechada(s);
    await exigirConteinerVazio(client, s);
    await client.query('UPDATE devanning_inspections SET cancelada = TRUE WHERE session_id = $1 AND point_no = $2 AND NOT cancelada', [id, numero]);
    await client.query(
      'INSERT INTO devanning_inspections (session_id, point_no, is_ok, notes, inspected_by) VALUES ($1, $2, $3, $4, $5)',
      [id, numero, ok, obs, ator.login],
    );
    await auditar(client, 'devanning_sessions', s.container_no, 'VISTORIA_PONTO', ator, dispositivo, { ponto: numero, ok, observacao: obs });
    return { ponto: numero, ok, observacao: obs };
  });
}

async function etiquetaDaDesova(client, sessaoId, lpn) {
  const { rows } = await client.query('SELECT id FROM inventory_units WHERE lpn = $1 AND devanning_session_id = $2', [lpn, sessaoId]);
  if (rows.length === 0) throw invalido(`A etiqueta ${lpn} não é desta desova.`);
  return rows[0].id;
}

// Em que ponto da desova a foto foi tirada: o servidor calcula, para a sequência não depender de quem fotografa.
async function momentoDaDesova(client, id) {
  const lotes = await lotesComProgresso(client, id);
  const volumesFora = lotes.reduce((a, l) => a + l.contado, 0);
  return { volumesFora, etapa: lotes.every((l) => l.conferido) ? 'VAZIO' : volumesFora === 0 ? 'CHEIO' : 'PARCIAL' };
}

// A foto do vazio precisa ser posterior à última etiqueta conferida.
export async function fotoVazioPendente(executor, id) {
  const { rowCount } = await executor.query(
    `SELECT 1 FROM devanning_photos WHERE session_id = $1 AND kind = 'DESOVA' AND stage = 'VAZIO' AND NOT cancelada
       AND taken_at >= COALESCE((SELECT MAX(conferida_em) FROM inventory_units WHERE devanning_session_id = $1 AND status <> 'CANCELADA'), '-infinity') LIMIT 1`, [id]);
  return rowCount === 0;
}

export function guardarFoto(id, { tipo, loteId, etiqueta, nota, imagem, miniatura }, ator, dispositivo) {
  if (!TIPOS_FOTO.includes(tipo)) throw invalido('Tipo de foto inválido.');
  if (!ehJpeg(imagem)) throw invalido('Envie a foto em JPEG.');
  return inTransaction(ator, async (client) => {
    const s = await sessaoTravada(client, id);
    exigirNaoFechada(s);
    if (tipo.startsWith('PONTO_')) await exigirConteinerVazio(client, s);
    if (tipo === 'DESOVA' && !s.seal_broken_at) throw new DomainError({ status: 409, code: 'LACRE_NAO_ROMPIDO', title: 'A foto da desova é do contêiner aberto: rompa o lacre antes' });
    const unidadeId = etiqueta ? await etiquetaDaDesova(client, id, etiqueta) : null;
    // O limite é por alvo (etiqueta, BL ou contêiner): muitas avarias não impedem a foto da próxima.
    const { rows: total } = await client.query(
      `SELECT COUNT(*)::int AS n FROM devanning_photos WHERE session_id = $1 AND kind = $2 AND NOT cancelada
         AND unit_id IS NOT DISTINCT FROM $3::uuid AND lot_id IS NOT DISTINCT FROM $4::uuid`, [id, tipo, unidadeId, loteId ?? null]);
    const limite = tipo === 'DESOVA' ? MAX_FOTOS_DESOVA : MAX_FOTOS_POR_ALVO;
    if (total[0].n >= limite) throw new DomainError({ status: 409, code: 'LIMITE_DE_FOTOS', title: `Limite de ${limite} fotos atingido` });
    const { etapa, volumesFora } = tipo === 'DESOVA' ? await momentoDaDesova(client, id) : {};
    if (loteId) {
      const { rowCount } = await client.query('SELECT 1 FROM devanning_lots WHERE id = $1 AND session_id = $2', [loteId, id]);
      if (rowCount === 0) throw invalido('Lote não pertence a esta desova.');
    }
    const { rows } = await client.query(
      `INSERT INTO devanning_photos (session_id, lot_id, kind, image_jpeg, taken_by, unit_id, stage, volumes_out, notes, thumb_jpeg) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, kind AS tipo, lot_id AS "loteId", taken_by AS "tiradaPor", taken_at AS "tiradaEm", stage AS etapa, volumes_out AS "volumesFora", notes AS nota`,
      [id, loteId ?? null, tipo, imagem, ator.login, unidadeId, etapa ?? null, volumesFora ?? null, txt(nota, 200), miniaturaValida(miniatura)],
    );
    await auditar(client, 'devanning_sessions', s.container_no, 'FOTO_DESOVA', ator, dispositivo, { tipo, foto: rows[0].id, etiqueta: etiqueta ?? null, etapa, volumesFora, saiu: rows[0].nota });
    return { ...rows[0], etiqueta: etiqueta ?? null };
  });
}

export async function lerFoto(id, fotoId, pequena = false) {
  const { rows } = await pool.query(`SELECT ${pequena ? 'COALESCE(thumb_jpeg, image_jpeg)' : 'image_jpeg'} AS image_jpeg FROM devanning_photos WHERE id = $1 AND session_id = $2`, [fotoId, id]);
  if (rows.length === 0) throw new DomainError({ status: 404, code: 'FOTO_NAO_ENCONTRADA', title: 'Foto não encontrada' });
  return rows[0].image_jpeg;
}

export async function vistoriaDaDesova(executor, id) {
  const { rows: pontos } = await executor.query(
    `SELECT point_no AS ponto, is_ok AS ok, notes AS observacao, inspected_by AS "registradoPor", inspected_at AS "registradoEm"
     FROM devanning_inspections WHERE session_id = $1 AND NOT cancelada ORDER BY point_no`,
    [id],
  );
  const { rows: fotos } = await executor.query(
    `SELECT id, kind AS tipo, lot_id AS "loteId", (SELECT lpn FROM inventory_units WHERE id = unit_id) AS etiqueta, taken_by AS "tiradaPor", taken_at AS "tiradaEm",
            stage AS etapa, volumes_out AS "volumesFora", notes AS nota
     FROM devanning_photos WHERE session_id = $1 AND NOT cancelada ORDER BY taken_at`,
    [id],
  );
  return { pontos, fotos };
}

// Pontos que ainda não têm resposta ou foto. O contêiner só passa a vazio com os 7 completos.
export async function pontosPendentes(executor, id) {
  const { pontos, fotos } = await vistoriaDaDesova(executor, id);
  return Array.from({ length: TOTAL_PONTOS }, (_, i) => i + 1)
    .filter((n) => !pontos.some((p) => p.ponto === n) || !fotos.some((f) => f.tipo === `PONTO_${n}`));
}

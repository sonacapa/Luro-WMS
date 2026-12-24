// Vistoria de 7 pontos do contêiner vazio e fotos da desova.
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { auditar } from '../coletor/service.js';
import { TOTAL_PONTOS, invalido, lotesComProgresso, sessaoTravada, txt } from './comum.js';

const TIPOS_FOTO = ['LACRE', 'CARGA', 'AVARIA', ...Array.from({ length: TOTAL_PONTOS }, (_, i) => `PONTO_${i + 1}`)];
const MAX_FOTOS_POR_TIPO = 50;
const INICIO_JPEG = Buffer.from([0xff, 0xd8, 0xff]);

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

export function guardarFoto(id, { tipo, loteId, imagem }, ator, dispositivo) {
  if (!TIPOS_FOTO.includes(tipo)) throw invalido('Tipo de foto inválido.');
  if (!Buffer.isBuffer(imagem) || !imagem.subarray(0, 3).equals(INICIO_JPEG)) throw invalido('Envie a foto em JPEG.');
  return inTransaction(ator, async (client) => {
    const s = await sessaoTravada(client, id);
    exigirNaoFechada(s);
    if (tipo.startsWith('PONTO_')) await exigirConteinerVazio(client, s);
    const { rows: total } = await client.query('SELECT COUNT(*)::int AS n FROM devanning_photos WHERE session_id = $1 AND kind = $2', [id, tipo]);
    if (total[0].n >= MAX_FOTOS_POR_TIPO) throw new DomainError({ status: 409, code: 'LIMITE_DE_FOTOS', title: `Limite de ${MAX_FOTOS_POR_TIPO} fotos deste tipo atingido` });
    if (loteId) {
      const { rowCount } = await client.query('SELECT 1 FROM devanning_lots WHERE id = $1 AND session_id = $2', [loteId, id]);
      if (rowCount === 0) throw invalido('Lote não pertence a esta desova.');
    }
    const { rows } = await client.query(
      `INSERT INTO devanning_photos (session_id, lot_id, kind, image_jpeg, taken_by) VALUES ($1, $2, $3, $4, $5)
       RETURNING id, kind AS tipo, lot_id AS "loteId", taken_by AS "tiradaPor", taken_at AS "tiradaEm"`,
      [id, loteId ?? null, tipo, imagem, ator.login],
    );
    await auditar(client, 'devanning_sessions', s.container_no, 'FOTO_DESOVA', ator, dispositivo, { tipo, foto: rows[0].id });
    return rows[0];
  });
}

export async function lerFoto(id, fotoId) {
  const { rows } = await pool.query('SELECT image_jpeg FROM devanning_photos WHERE id = $1 AND session_id = $2', [fotoId, id]);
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
    `SELECT id, kind AS tipo, lot_id AS "loteId", taken_by AS "tiradaPor", taken_at AS "tiradaEm"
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

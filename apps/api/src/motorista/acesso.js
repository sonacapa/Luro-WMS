// Entrada do motorista: placa e celular do agendamento, sem conta nem senha. Não tem relação com o login da equipe.
import { createHash, randomBytes } from 'node:crypto';
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { auditar } from '../coletor/service.js';
import { limparCelular } from './celular.js';

export const MAX_ERROS = 5;
const MAX_ERROS_POR_ORIGEM = 40; // Vários motoristas podem usar a mesma rede do terminal.
const TRAVA_MIN = 15;
const VALIDADE_DIAS = 90; // Sem abrir a página nesse tempo, o aparelho entra de novo com placa e celular.
export const MOTORISTA = { login: null, name: 'Motorista' };
const hash = (texto) => createHash('sha256').update(texto).digest('hex');

// O que o motorista ainda enxerga: o que está em aberto e, por 24 horas, o que terminou. Cancelado some na hora. Alias `la`.
export const VISIVEL_SQL = `(la.status IN ('AGENDADO', 'NO_PATIO', 'EM_DOCA', 'CARREGANDO', 'CONFERIDO', 'RETIDO_BLOQUEIO')
  OR (la.status = 'FINALIZADO' AND la.loading_finished_at > NOW() - INTERVAL '24 hours')
  OR (la.status = 'NO_SHOW' AND la.scheduled_window_at > NOW() - INTERVAL '24 hours'))`;

const naoAchamos = () => new DomainError({ status: 404, code: 'MOTORISTA_NAO_ACHADO', title: 'Não achamos um agendamento com esta placa e este celular.' });
const travado = () => new DomainError({ status: 429, code: 'MUITAS_TENTATIVAS', title: `Muitas tentativas. Espere ${TRAVA_MIN} minutos e tente de novo.` });

// Conta antes de conferir: pedidos ao mesmo tempo não passam do limite. A resposta não diz se a placa existe.
async function contar(chave, limite) {
  const { rows: [{ falhas }] } = await pool.query(
    `INSERT INTO driver_attempts AS t (chave, falhas) VALUES ($1, 1)
     ON CONFLICT (chave) DO UPDATE SET
       falhas = CASE WHEN t.desde < NOW() - make_interval(mins => $2) THEN 1 ELSE t.falhas + 1 END,
       desde = CASE WHEN t.falhas >= $3 AND t.desde >= NOW() - make_interval(mins => $2) THEN t.desde ELSE NOW() END
     RETURNING falhas`, [chave, TRAVA_MIN, limite]);
  if (falhas > limite) throw travado();
}

export async function entrar({ placa, celular }, origem) {
  const placaLimpa = (typeof placa === 'string' ? placa.slice(0, 20) : '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const numero = limparCelular(celular);
  if (!placaLimpa || !numero) throw new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail: 'Digite a placa e o celular com DDD.' });
  const [porPlaca, porOrigem] = [`P:${placaLimpa}`, `O:${hash(String(origem ?? ''))}`];
  await contar(porOrigem, MAX_ERROS_POR_ORIGEM);
  await contar(porPlaca, MAX_ERROS);

  const token = randomBytes(32).toString('base64url');
  await inTransaction(MOTORISTA, async (client) => {
    const { rows } = await client.query(`SELECT la.appointment_code AS codigo FROM load_appointments la WHERE la.plate = $1 AND la.motorista_celular = $2 AND ${VISIVEL_SQL}`, [placaLimpa, numero]);
    if (rows.length === 0) throw naoAchamos();
    // Um de cada vez para o mesmo celular: dois aparelhos ao mesmo tempo não entram os dois.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('motorista:' || $1))", [numero]);
    await client.query("UPDATE driver_devices SET revoked_at = NOW(), revoked_by = 'validade' WHERE celular = $1 AND revoked_at IS NULL AND last_seen_at < NOW() - make_interval(days => $2)", [numero, VALIDADE_DIAS]);
    const { rowCount } = await client.query('SELECT 1 FROM driver_devices WHERE celular = $1 AND revoked_at IS NULL', [numero]);
    if (rowCount > 0) throw new DomainError({ status: 409, code: 'OUTRO_APARELHO', title: 'Este celular já está em uso em outro aparelho. Peça à equipe do terminal para liberar.' });
    await client.query('INSERT INTO driver_devices (celular, token_hash) VALUES ($1, $2)', [numero, hash(token)]);
    for (const { codigo } of rows) await auditar(client, 'load_appointments', codigo, 'MOTORISTA_ENTROU', MOTORISTA, null, {});
  });
  // Acertou: a contagem da placa zera e a da origem volta uma.
  await pool.query('DELETE FROM driver_attempts WHERE chave = $1', [porPlaca]);
  await pool.query('UPDATE driver_attempts SET falhas = GREATEST(falhas - 1, 0) WHERE chave = $1', [porOrigem]);
  return { token };
}

// Exige a chave do aparelho. Chave da equipe não serve aqui, e a do motorista não serve nas rotas da equipe.
export async function exigirMotorista(req, res, next) {
  const [, token] = /^Bearer (\S{20,200})$/.exec(req.headers.authorization ?? '') ?? [];
  const { rows } = token ? await pool.query(
    'UPDATE driver_devices SET last_seen_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL AND last_seen_at >= NOW() - make_interval(days => $2) RETURNING celular',
    [hash(token), VALIDADE_DIAS]) : { rows: [] };
  if (rows.length === 0) return next(new DomainError({ status: 401, code: 'MOTORISTA_NAO_AUTENTICADO', title: 'Entre de novo com a placa e o celular.' }));
  req.motorista = { celular: rows[0].celular, tokenHash: hash(token) };
  return next();
}

export async function sair(tokenHash) {
  await pool.query("UPDATE driver_devices SET revoked_at = NOW(), revoked_by = 'motorista' WHERE token_hash = $1 AND revoked_at IS NULL", [tokenHash]);
}

// A equipe libera o celular para entrar em outro aparelho.
export function liberarAparelho(codigo, ator) {
  return inTransaction(ator, async (client) => {
    const { rows: [a] } = await client.query('SELECT motorista_celular AS celular FROM load_appointments WHERE appointment_code = $1', [codigo]);
    if (!a) throw new DomainError({ status: 404, code: 'AGENDAMENTO_NAO_ENCONTRADO', title: 'Agendamento não encontrado', detail: codigo });
    if (!a.celular) throw new DomainError({ status: 409, code: 'SEM_CELULAR', title: 'Este agendamento não tem o celular do motorista.' });
    await client.query('UPDATE driver_devices SET revoked_at = NOW(), revoked_by = $2 WHERE celular = $1 AND revoked_at IS NULL', [a.celular, ator.login]);
    await auditar(client, 'load_appointments', codigo, 'MOTORISTA_APARELHO_LIBERADO', ator, null, {});
    return { agendamento: codigo, mensagem: 'Pronto. O motorista já pode entrar pelo outro aparelho.' };
  });
}

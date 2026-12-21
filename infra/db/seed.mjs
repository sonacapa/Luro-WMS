// Carrega dados fictícios de desenvolvimento. Idempotente (ON CONFLICT DO NOTHING).
// Usuários de teste recebem senha com argon2id, gerada aqui, nunca no SQL.
import argon2 from 'argon2';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { DATABASE_URL, SCENARIO_FILE, SCENARIO_MARKER, SEED_FILE } from './config.mjs';

// Senha só para desenvolvimento local. Trocar antes de qualquer ambiente compartilhado.
export const DEV_PASSWORD = 'Luro@Dev2026';

const DEV_USERS = [
  { login: 'admin.dev', fullName: 'Administrador de Teste', role: 'ADMIN' },
  { login: 'gestor.dev', fullName: 'Gestor de Teste', role: 'GESTOR' },
  { login: 'coord.dev', fullName: 'Coordenadora de Teste', role: 'COORDENADOR' },
  { login: 'operador.dev', fullName: 'Operador de Teste', role: 'OPERADOR' },
  { login: 'coletor.dev', fullName: 'Coletor de Teste', role: 'COLETOR' },
];

const PASSWORD_VALID_DAYS = 90;

async function insertUser(client, user, passwordHash) {
  await client.query(
    `INSERT INTO app_users (login, full_name, role, password_hash, must_change_password,
                            password_expires_at)
     VALUES ($1, $2, $3, $4, FALSE, NOW() + ($5 || ' days')::interval)
     ON CONFLICT (login) DO NOTHING`,
    [user.login, user.fullName, user.role, passwordHash, String(PASSWORD_VALID_DAYS)],
  );
}

async function scenarioAlreadyLoaded(client) {
  const { rowCount } = await client.query(
    'SELECT 1 FROM load_appointments WHERE appointment_code = $1',
    [SCENARIO_MARKER],
  );
  return rowCount > 0;
}

async function run() {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(readFileSync(SEED_FILE, 'utf8'));
    if (await scenarioAlreadyLoaded(client)) {
      console.log('Cenário operacional já carregado (pulando).');
    } else {
      await client.query(readFileSync(SCENARIO_FILE, 'utf8'));
      console.log('Cenário operacional carregado.');
    }
    // Toda carga começa na desova: dá uma desova de origem às cargas do cenário que ainda não têm.
    await client.query('SELECT fn_origem_desova_exemplo()');
    const passwordHash = await argon2.hash(DEV_PASSWORD, { type: argon2.argon2id });
    for (const user of DEV_USERS) {
      await insertUser(client, user, passwordHash);
    }
    await client.query('COMMIT');
    console.log(`Seed aplicado. Usuários de teste: ${DEV_USERS.map((u) => u.login).join(', ')}`);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Falha no seed:', error.message);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && process.argv[1].endsWith('seed.mjs')) {
  await run();
}

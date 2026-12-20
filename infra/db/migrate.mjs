// Aplica as migrações em ordem. Cada uma roda numa transação.
// Migração já aplicada e alterada depois é recusada: nunca editar uma migração aplicada (seção 14).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { DATABASE_URL, MIGRATIONS_DIR } from './config.mjs';

const MIGRATION_FILE_PATTERN = /^V\d{3}__.+\.sql$/;

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

async function ensureHistoryTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version     TEXT PRIMARY KEY,
      checksum    TEXT NOT NULL,
      applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
}

async function loadApplied(client) {
  const { rows } = await client.query('SELECT version, checksum FROM schema_migrations');
  return new Map(rows.map((row) => [row.version, row.checksum]));
}

function listMigrationFiles() {
  return readdirSync(MIGRATIONS_DIR)
    .filter((file) => MIGRATION_FILE_PATTERN.test(file))
    .sort();
}

async function applyOne(client, file, sql) {
  await client.query('BEGIN');
  try {
    await client.query(sql);
    await client.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)', [file, sha256(sql)]);
    await client.query('COMMIT');
    console.log('aplicada:', file);
  } catch (error) {
    await client.query('ROLLBACK');
    throw new Error(`${file}: ${error.message}`);
  }
}

async function run() {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    await ensureHistoryTable(client);
    const applied = await loadApplied(client);

    for (const file of listMigrationFiles()) {
      const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
      if (applied.has(file)) {
        if (applied.get(file) !== sha256(sql)) {
          throw new Error(`${file} foi alterada depois de aplicada. Crie uma nova migração.`);
        }
        continue;
      }
      await applyOne(client, file, sql);
    }
    console.log('Migrações em dia.');
  } finally {
    await client.end();
  }
}

run().catch((error) => {
  console.error('Falha na migração:', error.message);
  process.exit(1);
});

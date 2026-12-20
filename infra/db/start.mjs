// Sobe o PostgreSQL embutido (fica em primeiro plano; Ctrl+C para parar).
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { DATA_DIR, DATABASE_URL, DB_NAME, DB_PASSWORD, DB_PORT, DB_USER } from './config.mjs';

const DUPLICATE_DATABASE = '42P04';

const server = new EmbeddedPostgres({
  databaseDir: DATA_DIR,
  user: DB_USER,
  password: DB_PASSWORD,
  port: DB_PORT,
  persistent: true,
});

async function ensureDatabase() {
  const admin = new pg.Client({
    connectionString: DATABASE_URL.replace(`/${DB_NAME}`, '/postgres'),
  });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${DB_NAME}`);
    console.log(`Banco ${DB_NAME} criado.`);
  } catch (error) {
    if (error.code !== DUPLICATE_DATABASE) throw error;
  } finally {
    await admin.end();
  }
}

async function shutdown() {
  await server.stop();
  process.exit(0);
}

if (!existsSync(join(DATA_DIR, 'PG_VERSION'))) {
  await server.initialise();
  console.log('Cluster inicializado em', DATA_DIR);
}

await server.start();
await ensureDatabase();
console.log(`PostgreSQL pronto: ${DATABASE_URL.replace(/:[^:@]+@/, ':***@')}`);
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

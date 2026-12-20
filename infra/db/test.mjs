// Roda os testes de integridade em db/tests/*.sql.
// Cada arquivo roda numa transação que é desfeita no fim: os testes não deixam dados no banco.
// O helper (_helpers.sql) é carregado antes de cada teste.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { DATABASE_URL, TESTS_DIR } from './config.mjs';

const HELPERS_FILE = '_helpers.sql';

function listTestFiles() {
  return readdirSync(TESTS_DIR)
    .filter((file) => file.endsWith('.sql') && file !== HELPERS_FILE)
    .sort();
}

async function runOne(client, file, helpers) {
  const sql = readFileSync(join(TESTS_DIR, file), 'utf8');
  await client.query('BEGIN');
  try {
    await client.query(`${helpers}\n${sql}`);
    console.log(`  ok   ${file}`);
    return true;
  } catch (error) {
    console.log(`  FALHA ${file}: ${error.message}`);
    return false;
  } finally {
    await client.query('ROLLBACK');
  }
}

async function run() {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    const helpers = readFileSync(join(TESTS_DIR, HELPERS_FILE), 'utf8');
    const files = listTestFiles();
    const results = [];
    for (const file of files) {
      results.push(await runOne(client, file, helpers));
    }
    const failed = results.filter((passed) => !passed).length;
    console.log(`\n${results.length - failed}/${results.length} testes passaram.`);
    process.exitCode = failed === 0 ? 0 : 1;
  } finally {
    await client.end();
  }
}

run().catch((error) => {
  console.error('Erro ao rodar testes:', error.message);
  process.exit(1);
});

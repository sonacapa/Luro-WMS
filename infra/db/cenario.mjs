// Cria uma remessa de dados fictícios: contêineres em cada etapa da desova, travas, avarias e agendamentos.
import pg from 'pg';
import { DATABASE_URL } from './config.mjs';

const client = new pg.Client({ connectionString: DATABASE_URL });
await client.connect();
try {
  const { rows } = await client.query('SELECT fn_criar_cenario_exemplo() AS resultado');
  console.log(rows[0].resultado);
} catch (error) {
  console.error('Falha ao criar o cenário:', error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}

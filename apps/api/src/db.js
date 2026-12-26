// Pool de conexões com o PostgreSQL. A URL vem de LURO_DATABASE_URL ou do banco local de desenvolvimento.
import pg from 'pg';
import { DATABASE_URL } from '../../../infra/db/config.mjs';

// Banco em nuvem (Supabase) exige SSL. O certificado do pooler não é verificado aqui: ver docs de deploy.
const URL_DE_NUVEM = process.env.LURO_DATABASE_URL;

export const pool = new pg.Pool({
  connectionString: URL_DE_NUVEM ?? DATABASE_URL,
  max: Number(process.env.LURO_DB_POOL_MAX ?? 10),
  ssl: URL_DE_NUVEM ? { rejectUnauthorized: false } : undefined,
});
// Conexão parada que o banco derruba não pode parar a API: o pool abre outra na próxima consulta.
pool.on('error', (erro) => console.error('Conexão com o banco encerrada:', erro.message));

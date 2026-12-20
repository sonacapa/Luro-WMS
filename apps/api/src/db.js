// Pool de conexões com o PostgreSQL. A URL vem de LURO_DATABASE_URL ou do banco local de desenvolvimento.
import pg from 'pg';
import { DATABASE_URL } from '../../../infra/db/config.mjs';

export const pool = new pg.Pool({
  connectionString: process.env.LURO_DATABASE_URL ?? DATABASE_URL,
  max: 10,
});

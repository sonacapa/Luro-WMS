// Pool de conexões com o PostgreSQL. A URL vem de LURO_DATABASE_URL ou do banco local de desenvolvimento.
import pg from 'pg';
import { conexaoDaNuvem } from '../../../infra/db/certificado.mjs';
import { DATABASE_URL } from '../../../infra/db/config.mjs';

// Banco em nuvem: conexão criptografada e com o certificado do servidor conferido.
const URL_DE_NUVEM = process.env.LURO_DATABASE_URL;

export const pool = new pg.Pool({
  ...(URL_DE_NUVEM ? conexaoDaNuvem(URL_DE_NUVEM) : { connectionString: DATABASE_URL }),
  max: Number(process.env.LURO_DB_POOL_MAX ?? 10),
});
// Conexão parada que o banco derruba não pode parar a API: o pool abre outra na próxima consulta.
pool.on('error', (erro) => console.error('Conexão com o banco encerrada:', erro.message));

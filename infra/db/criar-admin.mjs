// Cria o primeiro administrador num banco novo (ex.: Supabase em produção).
// Uso: LURO_DATABASE_URL=... LURO_ADMIN_LOGIN=... LURO_ADMIN_NAME="..." LURO_ADMIN_PASSWORD=... node infra/db/criar-admin.mjs
// A senha não fica no código nem no histórico: vem de variável de ambiente. O usuário troca a senha no primeiro acesso.
import argon2 from 'argon2';
import pg from 'pg';
import { conexaoDaNuvem } from './certificado.mjs';

const MIN_PASSWORD_LENGTH = 10;
const PASSWORD_VALIDITY_DAYS = 90;

const { LURO_DATABASE_URL, LURO_ADMIN_LOGIN, LURO_ADMIN_NAME, LURO_ADMIN_PASSWORD } = process.env;

if (!LURO_DATABASE_URL || !LURO_ADMIN_LOGIN || !LURO_ADMIN_NAME || !LURO_ADMIN_PASSWORD) {
  console.error('Defina LURO_DATABASE_URL, LURO_ADMIN_LOGIN, LURO_ADMIN_NAME e LURO_ADMIN_PASSWORD.');
  process.exit(1);
}
if (LURO_ADMIN_PASSWORD.length < MIN_PASSWORD_LENGTH) {
  console.error(`A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`);
  process.exit(1);
}

const client = new pg.Client(conexaoDaNuvem(LURO_DATABASE_URL));
await client.connect();
try {
  const passwordHash = await argon2.hash(LURO_ADMIN_PASSWORD, { type: argon2.argon2id });
  const { rowCount } = await client.query(
    `INSERT INTO app_users (login, full_name, role, password_hash, must_change_password, password_expires_at)
     VALUES ($1, $2, \x27ADMIN\x27, $3, TRUE, NOW() + ($4 || \x27 days\x27)::interval)
     ON CONFLICT (login) DO NOTHING`,
    [LURO_ADMIN_LOGIN, LURO_ADMIN_NAME, passwordHash, String(PASSWORD_VALIDITY_DAYS)],
  );
  console.log(rowCount === 1 ? `Administrador "${LURO_ADMIN_LOGIN}" criado.` : `Login "${LURO_ADMIN_LOGIN}" já existe. Nada foi alterado.`);
} finally {
  await client.end();
}

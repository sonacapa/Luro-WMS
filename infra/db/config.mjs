// Configuração do banco local de desenvolvimento.
// As credenciais abaixo são só para o PostgreSQL embutido na máquina de desenvolvimento.
// Em qualquer outro ambiente, usar LURO_DATABASE_URL e segredos de um cofre (seção 12).
import { fileURLToPath } from 'node:url';

export const DB_PORT = Number(process.env.LURO_DB_PORT ?? 5433);
export const DB_USER = 'luro';
export const DB_PASSWORD = process.env.LURO_DB_PASSWORD ?? 'luro_dev_only';
// LURO_DB_NAME permite rodar os testes numa cópia, sem mexer no banco de desenvolvimento.
export const DB_NAME = process.env.LURO_DB_NAME ?? 'luro_wms';

export const DATA_DIR = fileURLToPath(new URL('./data', import.meta.url));
export const MIGRATIONS_DIR = fileURLToPath(new URL('../../db/migrations', import.meta.url));
export const SEED_FILE = fileURLToPath(new URL('../../db/seed/seed_dev.sql', import.meta.url));
export const SCENARIO_FILE = fileURLToPath(new URL('../../db/seed/seed_operacao.sql', import.meta.url));
// Agendamento usado como marca de que o cenário operacional já foi carregado.
export const SCENARIO_MARKER = 'AGD-OPS-0001';
export const TESTS_DIR = fileURLToPath(new URL('../../db/tests', import.meta.url));

export const DATABASE_URL =
  process.env.LURO_DATABASE_URL ??
  `postgres://${DB_USER}:${encodeURIComponent(DB_PASSWORD)}@localhost:${DB_PORT}/${DB_NAME}`;

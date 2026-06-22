import pg from 'pg';
import { config } from './config.js';

// Pool de conexões. Se DATABASE_URL não for definida, o pg cai nas
// variáveis PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE.
export const pool = new pg.Pool(
  config.databaseUrl ? { connectionString: config.databaseUrl } : {},
);

export function query(text, params) {
  return pool.query(text, params);
}

// Cria a tabela na primeira execução — zero fricção para a demo.
export async function ensureSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS products (
      id          SERIAL PRIMARY KEY,
      name        TEXT          NOT NULL,
      description TEXT,
      price_cents INTEGER       NOT NULL DEFAULT 0,
      stock       INTEGER       NOT NULL DEFAULT 0,
      created_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
      updated_at  TIMESTAMPTZ   NOT NULL DEFAULT now()
    );
  `);
}

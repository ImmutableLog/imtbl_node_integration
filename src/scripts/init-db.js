import { ensureSchema, pool } from '../db.js';

await ensureSchema();
console.log('✅ Tabela "products" pronta.');
await pool.end();

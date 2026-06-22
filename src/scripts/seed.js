import { ensureSchema, pool, query } from '../db.js';
import { audit } from '../audit.js';

await ensureSchema();

const samples = [
  { name: 'Teclado Mecânico', description: 'Switch marrom', price_cents: 29900, stock: 12 },
  { name: 'Mouse Sem Fio', description: '2.4GHz', price_cents: 14900, stock: 30 },
  { name: 'Monitor 27"', description: 'IPS 144Hz', price_cents: 159900, stock: 5 },
];

for (const s of samples) {
  const { rows } = await query(
    `INSERT INTO products (name, description, price_cents, stock)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [s.name, s.description, s.price_cents, s.stock],
  );
  const product = rows[0];
  await audit.sendEvent({
    eventName: 'product.created',
    kind: 'audit',
    immutableTrail: `product-${product.id}`,
    payload: { product, actor: 'seed-script' },
  });
  console.log(`+ ${product.id} ${product.name}`);
}

await audit.flush();
await pool.end();
console.log('✅ Seed concluído.');

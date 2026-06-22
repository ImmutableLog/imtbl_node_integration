import { Router } from 'express';
import { query } from '../db.js';
import { auditProduct } from '../audit.js';
import { applyRouteTrail } from '../trail-middleware.js';

export const productsRouter = Router();

// Validação simples e explícita do corpo do produto.
function parseProductBody(body, { partial = false } = {}) {
  const errors = [];
  const out = {};

  if (!partial || body.name !== undefined) {
    if (typeof body.name !== 'string' || body.name.trim() === '') {
      errors.push('name é obrigatório e deve ser uma string não vazia');
    } else {
      out.name = body.name.trim();
    }
  }
  if (!partial || body.description !== undefined) {
    out.description = body.description == null ? null : String(body.description);
  }
  if (!partial || body.price_cents !== undefined) {
    const n = Number(body.price_cents ?? 0);
    if (!Number.isInteger(n) || n < 0) errors.push('price_cents deve ser inteiro >= 0');
    else out.price_cents = n;
  }
  if (!partial || body.stock !== undefined) {
    const n = Number(body.stock ?? 0);
    if (!Number.isInteger(n) || n < 0) errors.push('stock deve ser inteiro >= 0');
    else out.stock = n;
  }

  return { value: out, errors };
}

// Identifica quem fez a ação (header simples para a demo).
const actorOf = (req) => req.get('x-actor') || 'anonymous';

// ── LIST ─────────────────────────────────────────────────────────────
productsRouter.get('/', async (_req, res, next) => {
  try {
    const { rows } = await query('SELECT * FROM products ORDER BY id DESC');
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// ── READ ─────────────────────────────────────────────────────────────
productsRouter.get('/:id', async (req, res, next) => {
  try {
    const { rows } = await query('SELECT * FROM products WHERE id = $1', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'produto não encontrado' });

    // Trilha da entidade (product-<id>) para o log HTTP. No modo "middleware"
    // isto é no-op (quem resolve é o trailMiddleware central).
    applyRouteTrail(req, `product-${rows[0].id}`);

    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// ── CREATE ───────────────────────────────────────────────────────────
productsRouter.post('/', async (req, res, next) => {
  try {
    const { value, errors } = parseProductBody(req.body ?? {});
    if (errors.length) return res.status(400).json({ errors });

    const { rows } = await query(
      `INSERT INTO products (name, description, price_cents, stock)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [value.name, value.description ?? null, value.price_cents ?? 0, value.stock ?? 0],
    );
    const product = rows[0];

    // Trilha da entidade para o log HTTP (no-op no modo "middleware").
    applyRouteTrail(req, `product-${product.id}`);

    // Evento de domínio no ledger imutável.
    await auditProduct('product.created', product, { actor: actorOf(req) });

    res.status(201).json(product);
  } catch (err) {
    next(err);
  }
});

// ── UPDATE (parcial) ─────────────────────────────────────────────────
productsRouter.patch('/:id', async (req, res, next) => {
  try {
    const { value, errors } = parseProductBody(req.body ?? {}, { partial: true });
    if (errors.length) return res.status(400).json({ errors });

    const fields = Object.keys(value);
    if (fields.length === 0) return res.status(400).json({ error: 'nada para atualizar' });

    const set = fields.map((f, i) => `${f} = $${i + 1}`).join(', ');
    const params = fields.map((f) => value[f]);
    params.push(req.params.id);

    const { rows } = await query(
      `UPDATE products SET ${set}, updated_at = now()
       WHERE id = $${params.length} RETURNING *`,
      params,
    );
    if (rows.length === 0) return res.status(404).json({ error: 'produto não encontrado' });
    const product = rows[0];

    applyRouteTrail(req, `product-${product.id}`);

    await auditProduct('product.updated', { ...product, changedFields: fields }, {
      actor: actorOf(req),
    });

    res.json(product);
  } catch (err) {
    next(err);
  }
});

// ── DELETE ───────────────────────────────────────────────────────────
productsRouter.delete('/:id', async (req, res, next) => {
  try {
    const { rows } = await query('DELETE FROM products WHERE id = $1 RETURNING *', [
      req.params.id,
    ]);
    if (rows.length === 0) return res.status(404).json({ error: 'produto não encontrado' });
    const product = rows[0];

    applyRouteTrail(req, `product-${product.id}`);

    await auditProduct('product.deleted', product, { actor: actorOf(req) });

    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

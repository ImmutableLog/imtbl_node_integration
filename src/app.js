import express from 'express';
import { auditMiddleware, auditErrorHandler } from './audit.js';
import { trailMiddleware } from './trail-middleware.js';
import { config } from './config.js';
import { productsRouter } from './routes/products.js';

export function createApp() {
  const app = express();

  app.use(express.json());

  // Health check (ignorado pela auditoria).
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));

  // Auditoria automática de toda requisição → ImmutableLog (produção).
  app.use(auditMiddleware);

  // Modo "middleware": resolve o immutable_trail num único ponto central.
  // Modo "route" (padrão): os próprios handlers definem a trilha.
  if (config.trailMode === 'middleware') app.use(trailMiddleware);

  app.use('/products', productsRouter);

  app.get('/', (_req, res) =>
    res.json({
      name: 'ImmutableLog · Products API (demo)',
      endpoints: [
        'GET    /products',
        'GET    /products/:id',
        'POST   /products',
        'PATCH  /products/:id',
        'DELETE /products/:id',
      ],
    }),
  );

  // 404
  app.use((req, res) => res.status(404).json({ error: 'rota não encontrada' }));

  // Auditoria de exceções (deve vir ANTES do nosso handler final).
  app.use(auditErrorHandler);

  // Handler de erro final.
  app.use((err, _req, res, _next) => {
    console.error('Erro não tratado:', err);
    res.status(500).json({ error: 'erro interno' });
  });

  return app;
}

import { createClient } from '@immutablelog/sdk';
import { immutableLog } from '@immutablelog/sdk/express';
import { config } from './config.js';

/**
 * Cliente ImmutableLog isolado, apontando para a API de PRODUÇÃO.
 *
 * Sem IMTBL_API_KEY o cliente vira no-op (fail-open): a aplicação continua
 * funcionando normalmente, apenas nada é enviado ao ledger.
 *
 * `logger: console` deixa visível no terminal o que está (ou não) sendo
 * enviado — útil durante a demo. Remova em produção real se quiser silêncio.
 */
export const audit = createClient({
  apiKey: config.imtbl.apiKey,
  url: config.imtbl.url,
  service: config.imtbl.service,
  env: config.imtbl.env,
  logger: console,
});

/**
 * Middleware do Express que audita automaticamente TODA requisição
 * (método, rota, status, latência, IP, user-agent...). Ignora health/infra.
 */
export const auditMiddleware = immutableLog({
  client: audit,
  ignorePaths: ['/health', '/favicon.ico'],
});

/** Captura exceções não tratadas e registra como evento `error`. */
export const auditErrorHandler = immutableLog.errorHandler({ client: audit });

/**
 * Helper de auditoria de negócio: além do log HTTP automático, registramos
 * um evento de domínio explícito para cada mutação do CRUD, agrupado por
 * `immutable_trail = product-<id>` (linha do tempo auditável da entidade).
 */
export function auditProduct(eventName, product, { kind = 'audit', actor } = {}) {
  return audit.sendEvent({
    eventName,
    kind,
    immutableTrail: `product-${product.id}`,
    payload: { product, actor: actor ?? 'system' },
  });
}

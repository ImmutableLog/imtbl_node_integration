import { config } from './config.js';

/**
 * Estratégia de `immutable_trail` centralizada — espelha o padrão do middleware
 * Django (`request.imtbl_trail` resolvido num único ponto).
 *
 * Controlada pela env IMTBL_TRAIL_MODE:
 *   - "route"      → cada handler define req.imtblTrail explicitamente
 *                    (via applyRouteTrail). Controle fino, mas espalhado.
 *   - "middleware" → este middleware único define req.imtblTrail para toda a
 *                    aplicação. Um lugar só para configurar.
 *
 * O middleware Express do SDK lê `req.imtblTrail` ao finalizar a resposta, então
 * qualquer um dos dois pontos funciona — basta definir antes do `finish`.
 */

/** "/products/123" → "product-123" (singulariza removendo o "s" da coleção). */
function deriveTrailFromPath(path) {
  const m = path.match(/^\/([a-zA-Z]+)\/([^/?]+)/);
  if (!m) return null;
  const resource = m[1].replace(/s$/, '');
  return `${resource}-${m[2]}`;
}

/** "/products" → "product" (nome do recurso, para o caso de create). */
function resourceFromPath(path) {
  const m = path.match(/^\/([a-zA-Z]+)/);
  return m ? m[1].replace(/s$/, '') : null;
}

/**
 * Modo "middleware": resolve a trilha num único ponto.
 *   - Recurso com id na URL (GET/:id, PATCH, DELETE): derivado do path.
 *   - Create (POST, id só existe após o insert): captura o `id` do corpo da
 *     resposta via wrap em `res.json` — sem precisar tocar no handler.
 */
export function trailMiddleware(req, res, next) {
  const fromPath = deriveTrailFromPath(req.path);
  if (fromPath) {
    req.imtblTrail = fromPath;
  } else {
    const resource = resourceFromPath(req.path);
    if (resource) {
      const origJson = res.json.bind(res);
      res.json = (body) => {
        if (!req.imtblTrail && body && body.id != null) {
          req.imtblTrail = `${resource}-${body.id}`;
        }
        return origJson(body);
      };
    }
  }
  next();
}

/**
 * Modo "route": define a trilha explicitamente dentro do handler.
 * No modo "middleware" vira no-op, para que a lógica não fique duplicada
 * (quem cuida é o trailMiddleware).
 */
export function applyRouteTrail(req, value) {
  if (config.trailMode === 'route') req.imtblTrail = value;
}

# ImmutableLog · Node Integration (demo)

API **Express + PostgreSQL** com um **CRUD de produtos** e auditoria imutável
via [`@immutablelog/sdk`](https://www.npmjs.com/package/@immutablelog/sdk),
apontando para a **ImmutableLog de produção** (https://immutablelog.com).

Pensada para apresentar a um cliente: você roda o Postgres **localmente** e cada
operação é auditada no ledger **de produção**.

## O que a integração faz

1. **Auditoria automática de toda requisição HTTP** — o middleware
   `immutableLog()` do SDK captura método, rota, status, latência, IP e
   user-agent e envia ao ledger.
2. **Eventos de domínio por operação do CRUD** — `product.created`,
   `product.updated`, `product.deleted`, cada um agrupado na trilha auditável
   `immutable_trail = product-<id>` (linha do tempo da entidade).
3. **Fail-open** — se a `IMTBL_API_KEY` não estiver definida, o SDK vira no-op:
   a API continua funcionando, apenas sem auditar.
4. **Encerramento gracioso** — `audit.flush()` garante a entrega dos eventos
   pendentes antes do processo sair.

> 💡 Cada chamada na API gera **2 registros** no ledger: o **log HTTP automático**
> (middleware) **+** o **evento de domínio** (`product.*`), ambos agrupados pela
> trilha `product-<id>`.

## Pré-requisitos

- Node.js ≥ 18
- PostgreSQL local (ou Docker)

## Passo a passo

```bash
# 1. Dependências
npm install

# 2. Configuração
cp .env.example .env
#   edite o .env: ajuste DATABASE_URL e cole sua IMTBL_API_KEY de produção

# 3. (opcional) Postgres via Docker
docker compose up -d

# 4. Cria a tabela (também é criada sozinha no boot)
npm run db:init

# 5. (opcional) Popula com exemplos — também gera eventos de auditoria
npm run db:seed

# 6. Sobe a API
npm run dev      # com --watch
# ou
npm start
```

No boot, o console mostra se a auditoria está ativa:

```
🚀 API ouvindo em http://localhost:3000
🔒 ImmutableLog ATIVO → https://api.immutablelog.com (service: products-api)
```

Sem a `IMTBL_API_KEY` aparece, em vez disso:

```
⚠️  ImmutableLog em modo no-op (defina IMTBL_API_KEY para auditar).
```

---

# 🔌 Onde está a integração

Toda a integração com a ImmutableLog está concentrada em **`src/audit.js`**. Os
demais arquivos apenas consomem o que ele expõe.

## 1. `src/audit.js` — configuração do SDK

```js
import { createClient } from '@immutablelog/sdk';
import { immutableLog } from '@immutablelog/sdk/express';
import { config } from './config.js';

// Cliente apontando para a PRODUÇÃO (lê IMTBL_API_KEY / IMTBL_URL do .env).
// Sem a key, vira no-op (fail-open) e nada é enviado.
export const audit = createClient({
  apiKey: config.imtbl.apiKey,
  url: config.imtbl.url,
  service: config.imtbl.service,
  env: config.imtbl.env,
  logger: console, // mostra no terminal o que é (ou não) enviado — útil na demo
});

// Middleware que audita TODA requisição HTTP automaticamente.
export const auditMiddleware = immutableLog({
  client: audit,
  ignorePaths: ['/health', '/favicon.ico'],
});

// Captura exceções não tratadas e registra como evento `error`.
export const auditErrorHandler = immutableLog.errorHandler({ client: audit });

// Helper de auditoria de negócio: um evento de domínio por mutação do CRUD,
// agrupado por immutable_trail = product-<id>.
export function auditProduct(eventName, product, { kind = 'audit', actor } = {}) {
  return audit.sendEvent({
    eventName,                                // product.created / updated / deleted
    kind,
    immutableTrail: `product-${product.id}`,  // linha do tempo auditável da entidade
    payload: { product, actor: actor ?? 'system' },
  });
}
```

## 2. `src/app.js` — instalação do middleware (auditoria automática)

```js
import { auditMiddleware, auditErrorHandler } from './audit.js';

app.use(express.json());
app.get('/health', (_req, res) => res.json({ status: 'ok' }));

app.use(auditMiddleware);          // ← audita toda requisição
app.use('/products', productsRouter);

app.use(auditErrorHandler);        // ← audita exceções (antes do handler final)
```

## 3. `src/routes/products.js` — eventos de negócio em cada operação

Após cada mutação bem-sucedida no banco, dispara o evento de domínio:

```js
import { auditProduct } from '../audit.js';

// POST /products
await auditProduct('product.created', product, { actor: actorOf(req) });

// PATCH /products/:id
await auditProduct('product.updated', { ...product, changedFields: fields }, {
  actor: actorOf(req),
});

// DELETE /products/:id
await auditProduct('product.deleted', product, { actor: actorOf(req) });
```

> O header opcional `X-Actor: <nome>` identifica quem fez a ação no evento.

## 4. `src/server.js` — flush no encerramento (não perder eventos)

```js
import { audit } from './audit.js';

async function shutdown(signal) {
  server.close();
  await audit.flush();   // ← aguarda entregas pendentes no ledger antes de sair
  await pool.end();
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
```

## Evento manual avulso (sem ser pelo CRUD)

Para registrar qualquer evento em qualquer ponto do código:

```js
import { audit } from './src/audit.js';

await audit.sendEvent({
  eventName: 'payment.approved',
  kind: 'success',                 // success | error | warning | info | audit | debug
  immutableTrail: 'order-7782',
  payload: { paymentId: 'pay_abc123', amount: 299.9 },
});
```

---

# 🧭 Estratégia de `immutable_trail` (env `IMTBL_TRAIL_MODE`)

A `immutable_trail` agrupa eventos da mesma entidade numa linha do tempo
auditável (aqui: `product-<id>`). O **log HTTP automático** de cada requisição
pode receber essa trilha de duas formas, escolhidas por env:

```bash
IMTBL_TRAIL_MODE=route       # padrão — explícito por rota
IMTBL_TRAIL_MODE=middleware  # ponto único centralizado
```

O middleware do SDK lê `req.imtblTrail` ao finalizar a resposta — então
qualquer um dos dois pontos funciona, basta definir a trilha antes do `finish`.
Os **eventos de domínio** (`product.created/updated/deleted`) sempre levam a
trilha via `auditProduct(...)`, independente do modo; a env afeta apenas o log
HTTP automático.

## Modo `route` (padrão)

Cada handler define a trilha explicitamente, via o helper `applyRouteTrail`
(que é no-op quando o modo é `middleware`, evitando lógica duplicada):

```js
// src/routes/products.js
applyRouteTrail(req, `product-${product.id}`);
```

✅ Controle fino por rota · ❌ lógica espalhada por vários handlers.

## Modo `middleware` (centralizado, estilo Django)

Um **único** middleware (`src/trail-middleware.js`) resolve a trilha para toda a
aplicação — equivalente ao `request.imtbl_trail` resolvido no `process_request`
de um middleware Django:

```js
// src/app.js
if (config.trailMode === 'middleware') app.use(trailMiddleware);
```

Como funciona:

- **Recurso com id na URL** (`GET /:id`, `PATCH`, `DELETE`): a trilha é derivada
  do path — `/products/123` → `product-123`.
- **Create (`POST`)**: o id só existe após o insert, então o middleware faz um
  *wrap* em `res.json` e captura o `id` do corpo da resposta — sem tocar no
  handler.

✅ Um lugar só para configurar (ideal para apps grandes, muitos recursos) ·
❌ derivação genérica por convenção de rota.

> O SDK ainda resolve sozinho, como fallback, a trilha vinda do header
> `X-Imtbl-Trail` e, por último, `user-<username>` — igual ao middleware Django.

## Os dois modos produzem o mesmo resultado

Para o produto `id=12`, ambos geram a mesma linha do tempo:

```
product.created        | trail= product-12
http.POST /products    | trail= product-12
http.GET /products/12  | trail= product-12
product.updated        | trail= product-12
http.PATCH /products/12| trail= product-12
product.deleted        | trail= product-12
http.DELETE /products/12| trail= product-12
```

---

# Endpoints

| Método | Rota             | Descrição          | Evento de domínio   |
| ------ | ---------------- | ------------------ | ------------------- |
| GET    | `/products`      | Lista produtos     | —                   |
| GET    | `/products/:id`  | Detalha um produto | —                   |
| POST   | `/products`      | Cria produto       | `product.created`   |
| PATCH  | `/products/:id`  | Atualiza (parcial) | `product.updated`   |
| DELETE | `/products/:id`  | Remove produto     | `product.deleted`   |
| GET    | `/health`        | Health check       | — (ignorado)        |

Todas as rotas (exceto `/health`) também geram o **log HTTP automático** no ledger.

## Exemplos rápidos (curl)

```bash
# Criar  → 201 + eventos product.created e log HTTP
curl -X POST http://localhost:3000/products \
  -H 'Content-Type: application/json' -H 'X-Actor: roberto' \
  -d '{"name":"Webcam 1080p","price_cents":19900,"stock":8}'

# Listar
curl http://localhost:3000/products

# Detalhar
curl http://localhost:3000/products/1

# Atualizar  → 200 + product.updated
curl -X PATCH http://localhost:3000/products/1 \
  -H 'Content-Type: application/json' -H 'X-Actor: roberto' \
  -d '{"price_cents":17900}'

# Remover  → 204 + product.deleted
curl -X DELETE http://localhost:3000/products/1 -H 'X-Actor: roberto'
```

### Respostas de exemplo

```jsonc
// POST /products  → 201 Created
{
  "id": 1,
  "name": "Webcam 1080p",
  "description": null,
  "price_cents": 19900,
  "stock": 8,
  "created_at": "2026-06-22T15:26:47.581Z",
  "updated_at": "2026-06-22T15:26:47.581Z"
}

// POST inválido  → 400 Bad Request
{ "errors": ["name é obrigatório e deve ser uma string não vazia",
             "price_cents deve ser inteiro >= 0"] }

// GET /products/999  → 404 Not Found
{ "error": "produto não encontrado" }
```

O arquivo [`requests.http`](./requests.http) tem a coleção pronta para o
REST Client do VS Code / IntelliJ, e [`Insomnia_2026-06-22.yaml`](./Insomnia_2026-06-22.yaml)
para importar no Insomnia (selecione o ambiente **LOCAL**).

## Estrutura

```
src/
  config.js              # variáveis de ambiente (inclui trailMode)
  db.js                  # pool do Postgres + ensureSchema()
  audit.js               # ⟵ INTEGRAÇÃO: cliente + middleware + auditProduct()
  trail-middleware.js    # ⟵ trilha centralizada (modo middleware) + applyRouteTrail
  app.js                 # montagem do Express (instala os middlewares)
  server.js              # boot + shutdown gracioso (flush)
  routes/products.js     # CRUD (dispara os eventos de domínio)
  scripts/
    init-db.js           # cria a tabela
    seed.js              # dados de exemplo
requests.http            # coleção de requisições (REST Client)
Insomnia_2026-06-22.yaml # coleção do Insomnia
docker-compose.yml       # Postgres local
```

## Variáveis de ambiente (`.env`)

| Variável             | Exemplo                                              | Descrição                                  |
| -------------------- | ---------------------------------------------------- | ------------------------------------------ |
| `PORT`               | `3000`                                               | Porta da API                               |
| `DATABASE_URL`       | `postgres://user@localhost:5432/immutablelog_demo`   | Conexão do Postgres local                  |
| `IMTBL_API_KEY`      | `iml_live_xxxxxxxx`                                  | Key de produção (sem ela → no-op)          |
| `IMTBL_URL`          | `https://api.immutablelog.com`                       | URL base da API ImmutableLog               |
| `IMTBL_SERVICE_NAME` | `products-api`                                        | Nome lógico do serviço nos eventos         |
| `IMTBL_ENV`          | `production`                                          | Ambiente de deploy reportado nos eventos   |
| `IMTBL_TRAIL_MODE`   | `route` \| `middleware`                               | Estratégia da trilha (ver seção acima)     |

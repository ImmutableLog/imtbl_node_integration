import { createApp } from './app.js';
import { ensureSchema, pool } from './db.js';
import { audit } from './audit.js';
import { config } from './config.js';

async function main() {
  await ensureSchema();

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`🚀 API ouvindo em http://localhost:${config.port}`);
    console.log(
      audit.enabled
        ? `🔒 ImmutableLog ATIVO → ${config.imtbl.url} (service: ${config.imtbl.service})`
        : '⚠️  ImmutableLog em modo no-op (defina IMTBL_API_KEY para auditar).',
    );
    console.log(`🧭 Estratégia de trail: ${config.trailMode} (IMTBL_TRAIL_MODE)`);
  });

  // Encerramento gracioso: aguarda entregas pendentes no ledger antes de sair.
  async function shutdown(signal) {
    console.log(`\n${signal} recebido, encerrando...`);
    server.close();
    await audit.flush();
    await pool.end();
    process.exit(0);
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('Falha ao iniciar:', err);
  process.exit(1);
});

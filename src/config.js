import 'dotenv/config';

export const config = {
  port: Number(process.env.PORT) || 3000,
  // node-postgres lê DATABASE_URL ou as PG* automaticamente; passamos a
  // connectionString quando ela existir.
  databaseUrl: process.env.DATABASE_URL || undefined,
  imtbl: {
    apiKey: process.env.IMTBL_API_KEY,
    url: process.env.IMTBL_URL || 'https://api.immutablelog.com',
    service: process.env.IMTBL_SERVICE_NAME || 'products-api',
    env: process.env.IMTBL_ENV || 'production',
  },
};

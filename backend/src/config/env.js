import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(currentDir, '../../..');
export const backendRoot = path.resolve(currentDir, '../..');
export const frontendDir = path.join(repoRoot, 'frontend');
export const databaseDir = path.join(repoRoot, 'database');

// Primero el .env de la raíz; un .env local del backend puede sobrescribirlo.
dotenv.config({ path: path.join(repoRoot, '.env') });
dotenv.config({ path: path.join(backendRoot, '.env'), override: true });

const booleanFromEnv = z.preprocess((value) => {
  if (typeof value === 'string') return value.trim().toLowerCase() === 'true';
  return value;
}, z.boolean());

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_ORIGIN: z.string().url().optional(),
  APP_TIMEZONE: z.string().min(1).default('America/Bogota'),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(20).default(5),
  DB_HOST: z.string().min(1).default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
  DB_USER: z.string().min(1).default('appharness'),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().regex(/^[A-Za-z0-9_]+$/, 'DB_NAME solo admite letras, números y guion bajo').default('appharness'),
  DB_CREATE: booleanFromEnv.default(true),
  DB_SSL: booleanFromEnv.default(false),
  DB_SSL_REJECT_UNAUTHORIZED: booleanFromEnv.default(true),
  DB_CONNECTION_LIMIT: z.coerce.number().int().min(1).max(30).default(5),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Configuración de entorno inválida:');
  console.error(parsed.error.flatten().fieldErrors);
  throw new Error('Revisa las variables de entorno de AppHarness.');
}

const renderExternalUrl = process.env.RENDER_EXTERNAL_URL?.trim().replace(/\/$/, '');
const defaultOrigin = `http://localhost:${parsed.data.PORT}`;
const explicitOrigin = parsed.data.APP_ORIGIN;

export const env = {
  ...parsed.data,
  APP_ORIGIN:
    parsed.data.NODE_ENV === 'production' && renderExternalUrl && (!explicitOrigin || explicitOrigin === defaultOrigin)
      ? renderExternalUrl
      : explicitOrigin ?? defaultOrigin,
};

export const sslConfig = env.DB_SSL
  ? {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED,
    }
  : undefined;

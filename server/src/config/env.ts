import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

const serverEnvPath = path.resolve(__dirname, '../../.env');
if (fs.existsSync(serverEnvPath)) {
  dotenv.config({ path: serverEnvPath });
}
dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DIRECT_URL: z.string().optional(),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 chars'),
  JWT_EXPIRES_IN: z.string().default('12h'),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
  COMPANY_TIMEZONE: z.string().default('Asia/Ho_Chi_Minh'),
  SERVE_STATIC: z.string().optional(),
  ENABLE_CADDIE_PORTAL: z.string().default('false'),
  VERCEL_URL: z.string().optional(),
  VERCEL_PROJECT_PRODUCTION_URL: z.string().optional(),
  BACKUP_CRON_SECRET: z.string().optional(),
  GDRIVE_FOLDER_ID: z.string().optional(),
  GDRIVE_CLIENT_ID: z.string().optional(),
  GDRIVE_CLIENT_SECRET: z.string().optional(),
  GDRIVE_REFRESH_TOKEN: z.string().optional(),
  GDRIVE_SERVICE_ACCOUNT_JSON: z.string().optional(),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().optional(),
  BOT_BD_SYNC_ENABLED: z.string().default('false'),
  BOT_BD_SYNC_BASE_URL: z.string().optional(),
  HRM_SYNC_SECRET: z.string().optional(),
  BOT_BD_DEPARTMENT_CODE: z.string().default('BP.Bảo dưỡng'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const raw = parsed.data;

const origins = new Set(
  raw.CLIENT_ORIGIN.split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);
if (raw.VERCEL_URL) {
  origins.add(`https://${raw.VERCEL_URL}`);
}
if (raw.VERCEL_PROJECT_PRODUCTION_URL) {
  origins.add(`https://${raw.VERCEL_PROJECT_PRODUCTION_URL}`);
}

export const env = {
  ...raw,
  ALLOWED_ORIGINS: Array.from(origins),
};

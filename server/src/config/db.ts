import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  prismaShutdownBound?: boolean;
};

function buildResilientDatabaseUrl(rawUrl?: string): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.searchParams.has('connect_timeout')) {
      parsed.searchParams.set('connect_timeout', '15');
    }
    if (!parsed.searchParams.has('pool_timeout')) {
      parsed.searchParams.set('pool_timeout', '20');
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

const resilientUrl = buildResilientDatabaseUrl(process.env.DATABASE_URL);

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(resilientUrl ? { datasources: { db: { url: resilientUrl } } } : {}),
    transactionOptions: {
      maxWait: 10_000,
      timeout: 20_000,
    },
    log: process.env.NODE_ENV === 'development' ? ['warn'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

if (!globalForPrisma.prismaShutdownBound) {
  globalForPrisma.prismaShutdownBound = true;
  const disconnect = () => {
    prisma.$disconnect().catch(() => {});
  };
  process.once('beforeExit', disconnect);
  process.once('SIGINT', () => {
    disconnect();
    process.exit(0);
  });
  process.once('SIGTERM', () => {
    disconnect();
    process.exit(0);
  });
}

import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis;

export const prisma =
  globalForPrisma.__vistaroPrisma ||
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error']
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.__vistaroPrisma = prisma;
}

export async function verifyDatabaseConnection() {
  await prisma.$queryRaw`SELECT 1`;
  return true;
}

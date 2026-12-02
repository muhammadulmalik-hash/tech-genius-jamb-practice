import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient(): PrismaClient | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  // Bound the pool per serverless instance. The free database allows
  // only 10 connections in total, and under a burst Vercel runs many
  // instances at once — an unbounded pool (the pg default is 10 per
  // instance) blows the limit and every query fails with P2037.
  // A small per-instance pool, a short wait for a free connection
  // (fail fast instead of hanging ~30 s in the queue), and quick
  // release of idle connections keep a burst survivable.
  const pool = new Pool({
    connectionString: url,
    max: 2,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000,
  });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

/**
 * Returns null when DATABASE_URL is not set. API routes must handle that
 * by returning a clear 503 instead of crashing — the site works without
 * accounts storage, it just cannot sign anyone in or save progress.
 */
export const prisma: PrismaClient | null =
  globalForPrisma.prisma ?? createClient();

if (prisma && process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

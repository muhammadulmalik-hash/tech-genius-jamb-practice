import { loadEnvConfig } from "@next/env";
import { defineConfig } from "prisma/config";

loadEnvConfig(process.cwd());

// `prisma generate` only needs the schema, not a live database — so a
// placeholder is fine here. `prisma migrate deploy` / the running app
// need a real DATABASE_URL (see .env.example).
const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://user:password@localhost:5432/postgres";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: databaseUrl,
  },
});

import { openDatabase, type DatabaseHandle } from "../../src/db/client.js";

/** Banco SQLite em memória, migrado, isolado por teste. */
export function createTestDatabase(): DatabaseHandle {
  return openDatabase({
    path: ":memory:",
    migrationsFolder: "drizzle",
    runMigrations: true,
    wal: false,
  });
}

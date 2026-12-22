import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import * as schema from "./schema.js";

export type Db = BetterSQLite3Database<typeof schema>;

export interface OpenDatabaseOptions {
  /** Caminho do arquivo SQLite ou ":memory:". */
  path: string;
  /** Pasta das migrações Drizzle. Padrão: <cwd>/drizzle. */
  migrationsFolder?: string;
  /** Aplica migrações na abertura. Padrão: true. */
  runMigrations?: boolean;
  /** Ativa WAL (desligado automaticamente para :memory:). Padrão: true. */
  wal?: boolean;
}

export interface DatabaseHandle {
  db: Db;
  sqlite: Database.Database;
  close(): void;
}

/**
 * Abre o SQLite com WAL, foreign keys e busy_timeout.
 * WAL permite que os processos MCP, API e worker compartilhem o mesmo arquivo.
 */
export function openDatabase(options: OpenDatabaseOptions): DatabaseHandle {
  const isMemory = options.path === ":memory:";
  if (!isMemory) {
    const absolute = resolve(options.path);
    mkdirSync(dirname(absolute), { recursive: true });
  }

  const sqlite = new Database(options.path);
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  if (!isMemory && options.wal !== false) {
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("synchronous = NORMAL");
  }

  const db = drizzle(sqlite, { schema });

  if (options.runMigrations !== false) {
    const folder = options.migrationsFolder ?? resolve(process.cwd(), "drizzle");
    migrate(db, { migrationsFolder: folder });
  }

  return {
    db,
    sqlite,
    close: () => sqlite.close(),
  };
}

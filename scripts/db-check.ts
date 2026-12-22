import "dotenv/config";
import Database from "better-sqlite3";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

/** Diagnóstico do banco SQLite: integridade, WAL, migrações e tabelas. */

const dbPath = resolve(process.env.LUMINOR_DB_PATH ?? "data/luminor.db");
if (!existsSync(dbPath)) {
  console.log(JSON.stringify({ ok: false, error: `Banco não encontrado: ${dbPath}` }, null, 2));
  process.exit(1);
}

const db = new Database(dbPath, { readonly: true });
try {
  const integrity = db.pragma("integrity_check", { simple: true }) as string;
  const journalMode = db.pragma("journal_mode", { simple: true }) as string;
  const tables = db
    .prepare("select name from sqlite_master where type='table' order by name")
    .all()
    .map((row) => (row as { name: string }).name);
  const migrations = tables.includes("__drizzle_migrations")
    ? ((db.prepare("select count(*) as n from __drizzle_migrations").get() as { n: number }).n ?? 0)
    : 0;

  console.log(
    JSON.stringify(
      {
        ok: integrity === "ok",
        dbPath,
        integrity,
        journalMode,
        migrations,
        tableCount: tables.length,
      },
      null,
      2,
    ),
  );
  if (integrity !== "ok") process.exit(1);
} finally {
  db.close();
}

import "dotenv/config";
import Database from "better-sqlite3";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

/**
 * Backup consistente do SQLite usando a API de backup do better-sqlite3.
 * Pode rodar com a aplicação aberta (WAL), sem copiar arquivos inconsistentes.
 */

const dbPath = resolve(process.env.LUMINOR_DB_PATH ?? "data/luminor.db");
const destination = process.argv[2];
if (!destination) {
  console.error("uso: node --import tsx scripts/db-backup.ts <destino.db>");
  process.exit(1);
}
if (!existsSync(dbPath)) {
  console.error(`Banco não encontrado: ${dbPath}`);
  process.exit(1);
}

const dest = resolve(destination);
mkdirSync(dirname(dest), { recursive: true });

const db = new Database(dbPath);
try {
  await db.backup(dest);
  console.log(`Backup consistente do SQLite em ${dest}`);
} finally {
  db.close();
}

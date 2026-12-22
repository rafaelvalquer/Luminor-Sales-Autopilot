import type Database from "better-sqlite3";
import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { systemClock, type Clock } from "../core/clock.js";

export interface MaintenanceDeps {
  sqlite: Database.Database;
  backupsDir?: string;
  clock?: Clock;
}

/**
 * Manutenção local: backup consistente do SQLite (API de backup do better-sqlite3).
 * Restauração permanece nos scripts PowerShell, com processo parado.
 */
export function createMaintenanceService(deps: MaintenanceDeps) {
  const backupsDir = resolve(deps.backupsDir ?? "backups");
  const clock = deps.clock ?? systemClock;

  return {
    async backup(): Promise<{ path: string }> {
      mkdirSync(backupsDir, { recursive: true });
      const stamp = new Date(clock()).toISOString().replace(/[:.]/g, "-");
      const path = join(backupsDir, `luminor-manual-${stamp}.db`);
      await deps.sqlite.backup(path);
      return { path };
    },

    listBackups(): Array<{ name: string; size: number; modifiedAt: number }> {
      if (!existsSync(backupsDir)) return [];
      return readdirSync(backupsDir)
        .filter((name) => name.endsWith(".db") || name.endsWith(".zip"))
        .map((name) => {
          const info = statSync(join(backupsDir, name));
          return { name, size: info.size, modifiedAt: info.mtimeMs };
        })
        .sort((a, b) => b.modifiedAt - a.modifiedAt);
    },
  };
}

export type MaintenanceService = ReturnType<typeof createMaintenanceService>;

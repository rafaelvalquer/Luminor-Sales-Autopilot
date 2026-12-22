import { closeSync, existsSync, mkdirSync, openSync, statSync, unlinkSync, writeSync } from "node:fs";
import { dirname } from "node:path";
import { LuminorError } from "../core/errors.js";

/**
 * Lock exclusivo por arquivo para serializar builds entre PROCESSOS
 * (MCP + API + worker compartilhando a mesma pasta de trabalho).
 * Um lock órfão (processo morto) é recuperado após `staleMs`.
 */

export interface BuildLock {
  path: string;
  release(): void;
}

export interface AcquireLockOptions {
  timeoutMs?: number;
  staleMs?: number;
  retryMs?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

export async function acquireFileLock(lockPath: string, options: AcquireLockOptions = {}): Promise<BuildLock> {
  const timeoutMs = options.timeoutMs ?? 120_000;
  const staleMs = options.staleMs ?? 10 * 60_000;
  const retryMs = options.retryMs ?? 200;
  const deadline = Date.now() + timeoutMs;
  mkdirSync(dirname(lockPath), { recursive: true });

  for (;;) {
    try {
      const fd = openSync(lockPath, "wx");
      writeSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }));
      closeSync(fd);
      let released = false;
      return {
        path: lockPath,
        release() {
          if (released) return;
          released = true;
          try {
            unlinkSync(lockPath);
          } catch {
            // lock já removido por recuperação de stale
          }
        },
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (existsSync(lockPath) && Date.now() - statSync(lockPath).mtimeMs > staleMs) {
        try {
          unlinkSync(lockPath);
        } catch {
          // outro processo removeu primeiro
        }
        continue;
      }
      if (Date.now() >= deadline) {
        throw new LuminorError(
          "build_lock_timeout",
          `Não foi possível obter o lock de build em ${lockPath}. Outro processo pode estar compilando.`,
          { lockPath, timeoutMs },
          true,
        );
      }
      await sleep(retryMs);
    }
  }
}

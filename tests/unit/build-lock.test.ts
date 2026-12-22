import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { acquireFileLock } from "../../src/services/build-lock.js";

describe("lock de build entre processos", () => {
  let dir: string;
  let lockPath: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "luminor-lock-"));
    lockPath = join(dir, "build.lock");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("garante exclusão mútua e libera para o próximo", async () => {
    const first = await acquireFileLock(lockPath, { timeoutMs: 1_000, retryMs: 10 });
    await expect(
      acquireFileLock(lockPath, { timeoutMs: 60, retryMs: 10 }),
    ).rejects.toThrow(/lock de build/);
    first.release();
    const second = await acquireFileLock(lockPath, { timeoutMs: 500, retryMs: 10 });
    second.release();
    expect(existsSync(lockPath)).toBe(false);
  });

  it("recupera lock órfão considerado stale", async () => {
    writeFileSync(lockPath, JSON.stringify({ pid: 999_999, at: Date.now() - 60 * 60_000 }));
    const old = new Date(Date.now() - 60 * 60_000);
    utimesSync(lockPath, old, old);
    const lock = await acquireFileLock(lockPath, { timeoutMs: 500, retryMs: 10, staleMs: 1_000 });
    lock.release();
    expect(existsSync(lockPath)).toBe(false);
  });
});

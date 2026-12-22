import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { tasks } from "../../src/db/schema.js";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

describe("fila de tarefas (integração SQLite)", () => {
  let ctx: TestServices;

  beforeEach(() => {
    ctx = createTestServices();
  });

  afterEach(() => {
    ctx.close();
  });

  it("enfileira com deduplicação", () => {
    const first = ctx.services.tasks.enqueue({ type: "followup.contact", dedupeKey: "followup:lead_1" });
    const second = ctx.services.tasks.enqueue({ type: "followup.contact", dedupeKey: "followup:lead_1" });
    expect(second.id).toBe(first.id);
    expect(ctx.services.tasks.list()).toHaveLength(1);
  });

  it("reserva a próxima tarefa e incrementa tentativas", () => {
    const task = ctx.services.tasks.enqueue({ type: "whatsapp.send_message", priority: 80 });
    const claimed = ctx.services.tasks.claimNext(["whatsapp.send_message"]);
    expect(claimed?.id).toBe(task.id);
    expect(claimed?.status).toBe("running");
    expect(claimed?.attempts).toBe(1);
    expect(ctx.services.tasks.claimNext(["whatsapp.send_message"])).toBeNull();
  });

  it("reagenda falhas com backoff e esgota tentativas", () => {
    const task = ctx.services.tasks.enqueue({ type: "worker.test", maxAttempts: 2 });
    const claimed = ctx.services.tasks.claimNext(["worker.test"])!;
    const failed = ctx.services.tasks.fail(claimed.id, "erro temporário");
    expect(failed?.status).toBe("pending");
    expect(failed!.dueAt).toBeGreaterThan(Date.now());

    const again = ctx.services.tasks.claimNext(["worker.test"], failed!.dueAt!)!;
    expect(again.attempts).toBe(2);
    const exhausted = ctx.services.tasks.fail(again.id, "erro final");
    expect(exhausted?.status).toBe("failed");
  });

  it("conclui e cancela tarefas", () => {
    const done = ctx.services.tasks.enqueue({ type: "x.done" });
    ctx.services.tasks.claimNext(["x.done"]);
    ctx.services.tasks.complete(done.id, { ok: true });
    expect(ctx.services.tasks.get(done.id)?.status).toBe("done");

    const cancelled = ctx.services.tasks.enqueue({ type: "x.cancel" });
    ctx.services.tasks.cancel(cancelled.id, "não é mais necessário");
    expect(ctx.services.tasks.get(cancelled.id)?.status).toBe("cancelled");
  });

  it("respeita dueAt futuro", () => {
    const future = Date.now() + 60_000;
    ctx.services.tasks.enqueue({ type: "later", dueAt: future });
    expect(ctx.services.tasks.claimNext(["later"])).toBeNull();
    expect(ctx.services.tasks.claimNext(["later"], future)).not.toBeNull();
  });

  it("recupera tarefa abandonada quando o lease expira", () => {
    const task = ctx.services.tasks.enqueue({ type: "lease.test", dueAt: 0, maxAttempts: 3 });
    const first = ctx.services.tasks.claimNext(["lease.test"], 1_000, { leaseMs: 1_000, workerId: "w1" });
    expect(first?.attempts).toBe(1);

    // sem heartbeat, o lease vence em 2000 e outro worker recupera
    const recovered = ctx.services.tasks.claimNext(["lease.test"], 2_001, { leaseMs: 1_000, workerId: "w2" });
    expect(recovered?.id).toBe(task.id);
    expect(recovered?.attempts).toBe(2);
    expect(recovered?.lockedBy).toBe("w2");
  });

  it("heartbeat renova o lease e impede recuperação precoce", () => {
    const task = ctx.services.tasks.enqueue({ type: "lease.hb", dueAt: 0, maxAttempts: 3 });
    ctx.services.tasks.claimNext(["lease.hb"], 1_000, { leaseMs: 1_000, workerId: "w1" });

    const beat = ctx.services.tasks.heartbeat(task.id, { now: 1_500, leaseMs: 1_000, workerId: "w1" });
    expect(beat.ok).toBe(true);
    expect(ctx.services.tasks.claimNext(["lease.hb"], 2_200)).toBeNull();
    expect(ctx.services.tasks.claimNext(["lease.hb"], 2_600)?.id).toBe(task.id);
  });

  it("lease expirado com tentativas esgotadas vira failed", () => {
    const task = ctx.services.tasks.enqueue({ type: "lease.dead", dueAt: 0, maxAttempts: 1 });
    ctx.services.tasks.claimNext(["lease.dead"], 1_000, { leaseMs: 1_000 });
    expect(ctx.services.tasks.claimNext(["lease.dead"], 2_001)).toBeNull();
    expect(ctx.services.tasks.get(task.id)?.status).toBe("failed");
  });

  it("heartbeat rejeita tarefa não reservada ou lease vencido", () => {
    const pending = ctx.services.tasks.enqueue({ type: "lease.invalid", dueAt: 0 });
    expect(ctx.services.tasks.heartbeat(pending.id, { now: 1_000 }).ok).toBe(false);
    ctx.services.tasks.claimNext(["lease.invalid"], 1_000, { leaseMs: 1_000 });
    expect(ctx.services.tasks.heartbeat(pending.id, { now: 2_001 }).ok).toBe(false);
  });

  it("cancela tarefa pela chave de deduplicação", () => {
    const task = ctx.services.tasks.enqueue({ type: "outbox", dedupeKey: "send:msg_1" });
    const cancelled = ctx.services.tasks.cancelByDedupeKey("send:msg_1", "handoff");
    expect(cancelled?.id).toBe(task.id);
    expect(ctx.services.tasks.get(task.id)?.status).toBe("cancelled");
  });

  it("valida propriedade do lease em complete, fail e heartbeat", () => {
    const task = ctx.services.tasks.enqueue({ type: "lease.owner", dueAt: 0 });
    const claimed = ctx.services.tasks.claimNext(["lease.owner"], 1_000, { workerId: "w1", leaseMs: 10_000 })!;
    const lease = { workerId: "w1", leaseToken: claimed.leaseToken! };

    expect(() =>
      ctx.services.tasks.complete(task.id, {}, { workerId: "w2", leaseToken: "forged" }),
    ).toThrow(/lease/);
    expect(() =>
      ctx.services.tasks.fail(task.id, "erro", { workerId: "w2", leaseToken: "forged" }),
    ).toThrow(/lease/);

    expect(ctx.services.tasks.heartbeat(task.id, { now: 1_100, ...lease }).ok).toBe(true);
    expect(
      ctx.services.tasks.heartbeat(task.id, { now: 1_100, workerId: "w1", leaseToken: "forged" }).ok,
    ).toBe(false);

    ctx.services.tasks.complete(task.id, {}, lease);
    expect(ctx.services.tasks.get(task.id)?.status).toBe("done");
  });

  it("worker antigo não conclui tarefa após recuperação do lease", () => {
    const task = ctx.services.tasks.enqueue({ type: "lease.old", dueAt: 0 });
    const first = ctx.services.tasks.claimNext(["lease.old"], 1_000, { workerId: "w1" })!;
    // Simula recuperação por outro processo.
    ctx.services.ctx.db
      .update(tasks)
      .set({ status: "pending", lockedBy: null, leaseToken: null, leaseExpiresAt: null })
      .where(eq(tasks.id, task.id))
      .run();
    const second = ctx.services.tasks.claimNext(["lease.old"], 1_100, { workerId: "w2" })!;
    expect(second.leaseToken).not.toBe(first.leaseToken);

    expect(() =>
      ctx.services.tasks.complete(task.id, {}, { workerId: "w1", leaseToken: first.leaseToken! }),
    ).toThrow(/lease/);
    ctx.services.tasks.complete(task.id, {}, { workerId: "w2", leaseToken: second.leaseToken! });
    expect(ctx.services.tasks.get(task.id)?.status).toBe("done");
  });

  it("cancelamento concorrente impede conclusão pelo worker", () => {
    const task = ctx.services.tasks.enqueue({ type: "lease.cancel", dueAt: 0 });
    const claimed = ctx.services.tasks.claimNext(["lease.cancel"], 1_000, { workerId: "w1" })!;
    ctx.services.tasks.cancel(task.id, "handoff");
    expect(() =>
      ctx.services.tasks.complete(task.id, {}, { workerId: "w1", leaseToken: claimed.leaseToken! }),
    ).toThrow(/lease/);
    expect(ctx.services.tasks.get(task.id)?.status).toBe("cancelled");
  });
});

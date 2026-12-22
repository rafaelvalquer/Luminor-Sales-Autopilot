import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
});

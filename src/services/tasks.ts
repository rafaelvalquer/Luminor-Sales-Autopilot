import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, or, type SQL } from "drizzle-orm";
import { ConflictError } from "../core/errors.js";
import { ID_PREFIX, newId } from "../core/ids.js";
import { tasks } from "../db/schema.js";
import { recordAudit } from "./audit.js";
import type { ServiceContext } from "./context.js";

export type TaskRow = typeof tasks.$inferSelect;

export interface EnqueueTaskInput {
  type: string;
  payload?: Record<string, unknown>;
  priority?: number;
  dueAt?: number;
  maxAttempts?: number;
  dedupeKey?: string;
}

export interface TaskListFilter {
  status?: string;
  type?: string;
  limit?: number;
}

export interface ClaimOptions {
  workerId?: string;
  leaseMs?: number;
}

/** Identidade de um lease: worker + token único gerado na aquisição. */
export interface LeaseRef {
  workerId: string;
  leaseToken: string;
}

export interface HeartbeatOptions extends Partial<LeaseRef> {
  now?: number;
  leaseMs?: number;
}

export type HeartbeatResult =
  | { ok: true; task: TaskRow }
  | { ok: false; reason: "not_found" | "not_running" | "lease_expired" | "not_owner" };

const BACKOFF_BASE_MS = 60_000;
const BACKOFF_MAX_MS = 15 * 60_000;
export const DEFAULT_LEASE_MS = 60_000;

export function createTaskService(ctx: ServiceContext) {
  function get(taskId: string): TaskRow | null {
    return ctx.db.select().from(tasks).where(eq(tasks.id, taskId)).get() ?? null;
  }

  const clearLease = { lockedBy: null, leaseToken: null, leaseExpiresAt: null, heartbeatAt: null } as const;

  /**
   * Tarefas running com lease vencido (worker morreu/travou) voltam para pending,
   * ou viram failed quando as tentativas acabaram.
   */
  function recoverExpiredInternal(now: number): string[] {
    const expired = ctx.db
      .select()
      .from(tasks)
      .where(and(eq(tasks.status, "running"), lt(tasks.leaseExpiresAt, now)))
      .all();
    const recovered: string[] = [];
    for (const task of expired) {
      const exhausted = task.attempts >= task.maxAttempts;
      ctx.db
        .update(tasks)
        .set({
          status: exhausted ? "failed" : "pending",
          lastError: `Lease expirado sem heartbeat (${task.lockedBy ?? "worker desconhecido"})`,
          dueAt: exhausted ? task.dueAt : now,
          ...clearLease,
          updatedAt: now,
        })
        .where(eq(tasks.id, task.id))
        .run();
      recordAudit(ctx, {
        actor: "system",
        action: exhausted ? "task.lease_expired_failed" : "task.lease_expired_requeued",
        entityType: "task",
        entityId: task.id,
        detail: { attempts: task.attempts, maxAttempts: task.maxAttempts, worker: task.lockedBy },
      });
      recovered.push(task.id);
    }
    return recovered;
  }

  return {
    get,

    enqueue(input: EnqueueTaskInput): TaskRow {
      const now = ctx.clock();
      if (input.dedupeKey) {
        const existing = ctx.db.select().from(tasks).where(eq(tasks.dedupeKey, input.dedupeKey)).get();
        if (existing) return existing;
      }
      const id = newId(ID_PREFIX.task);
      ctx.db
        .insert(tasks)
        .values({
          id,
          type: input.type,
          payloadJson: JSON.stringify(input.payload ?? {}),
          status: "pending",
          priority: input.priority ?? 50,
          dueAt: input.dueAt ?? now,
          attempts: 0,
          maxAttempts: input.maxAttempts ?? 3,
          lastError: null,
          lockedBy: null,
          leaseToken: null,
          leaseExpiresAt: null,
          heartbeatAt: null,
          dedupeKey: input.dedupeKey ?? null,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      recordAudit(ctx, {
        actor: "system",
        action: "task.enqueued",
        entityType: "task",
        entityId: id,
        detail: { type: input.type, dueAt: input.dueAt ?? now },
      });
      return get(id)!;
    },

    /**
     * Reserva atômica da próxima tarefa pronta com lease.
     * Antes de reservar, recupera tarefas abandonadas cujo lease venceu.
     */
    claimNext(types?: string[], now = ctx.clock(), options: ClaimOptions = {}): TaskRow | null {
      return ctx.db.transaction(() => {
        recoverExpiredInternal(now);
        const conditions: SQL[] = [
          eq(tasks.status, "pending"),
          or(isNull(tasks.dueAt), lte(tasks.dueAt, now)) as SQL,
        ];
        if (types && types.length > 0) conditions.push(inArray(tasks.type, types));
        const next = ctx.db
          .select()
          .from(tasks)
          .where(and(...conditions))
          .orderBy(desc(tasks.priority), asc(tasks.dueAt), asc(tasks.createdAt))
          .limit(1)
          .get();
        if (!next) return null;

        const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
        const workerId = options.workerId ?? "local-worker";
        const leaseToken = randomUUID();
        const leaseExpiresAt = now + leaseMs;
        ctx.db
          .update(tasks)
          .set({
            status: "running",
            attempts: next.attempts + 1,
            lockedBy: workerId,
            leaseToken,
            leaseExpiresAt,
            heartbeatAt: now,
            updatedAt: now,
          })
          .where(eq(tasks.id, next.id))
          .run();
        return {
          ...next,
          status: "running",
          attempts: next.attempts + 1,
          lockedBy: workerId,
          leaseToken,
          leaseExpiresAt,
          heartbeatAt: now,
        };
      });
    },

    /** Renova o lease. O worker deve chamar durante execuções longas. */
    heartbeat(taskId: string, options: HeartbeatOptions = {}): HeartbeatResult {
      const now = options.now ?? ctx.clock();
      const task = get(taskId);
      if (!task) return { ok: false, reason: "not_found" };
      if (task.status !== "running") return { ok: false, reason: "not_running" };
      if (task.leaseExpiresAt !== null && task.leaseExpiresAt < now) return { ok: false, reason: "lease_expired" };
      if (options.workerId && task.lockedBy && task.lockedBy !== options.workerId) {
        return { ok: false, reason: "not_owner" };
      }
      if (options.leaseToken && task.leaseToken && task.leaseToken !== options.leaseToken) {
        return { ok: false, reason: "not_owner" };
      }
      const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
      const conditions: SQL[] = [eq(tasks.id, taskId), eq(tasks.status, "running")];
      if (options.workerId) conditions.push(eq(tasks.lockedBy, options.workerId));
      if (options.leaseToken) conditions.push(eq(tasks.leaseToken, options.leaseToken));
      if (task.leaseExpiresAt !== null) conditions.push(gte(tasks.leaseExpiresAt, now));
      const result = ctx.db
        .update(tasks)
        .set({ heartbeatAt: now, leaseExpiresAt: now + leaseMs, updatedAt: now })
        .where(and(...conditions))
        .run();
      if (result.changes === 0) return { ok: false, reason: "lease_expired" };
      return { ok: true, task: get(taskId)! };
    },

    /** Recuperação explícita (ex.: na inicialização do worker). */
    recoverExpired(now = ctx.clock()): string[] {
      return ctx.db.transaction(() => recoverExpiredInternal(now));
    },

    complete(taskId: string, detail?: unknown, lease?: LeaseRef): void {
      const now = ctx.clock();
      if (lease) {
        const result = ctx.db
          .update(tasks)
          .set({ status: "done", lastError: null, ...clearLease, updatedAt: now })
          .where(
            and(
              eq(tasks.id, taskId),
              eq(tasks.status, "running"),
              eq(tasks.lockedBy, lease.workerId),
              eq(tasks.leaseToken, lease.leaseToken),
            ),
          )
          .run();
        if (result.changes === 0) {
          throw new ConflictError("Tarefa não pertence a este lease (recuperada, cancelada ou concluída).", { taskId });
        }
      } else {
        ctx.db
          .update(tasks)
          .set({ status: "done", lastError: null, ...clearLease, updatedAt: now })
          .where(eq(tasks.id, taskId))
          .run();
      }
      recordAudit(ctx, { actor: "system", action: "task.completed", entityType: "task", entityId: taskId, detail });
    },

    /** Falha com retry exponencial até maxAttempts; depois marca failed (dead letter). */
    fail(taskId: string, error: string, lease?: LeaseRef): TaskRow | null {
      const now = ctx.clock();
      const task = get(taskId);
      if (!task) return null;
      if (lease) {
        const matches =
          task.status === "running" &&
          task.lockedBy === lease.workerId &&
          task.leaseToken === lease.leaseToken;
        if (!matches) {
          throw new ConflictError("Tarefa não pertence a este lease (recuperada, cancelada ou concluída).", {
            taskId,
            status: task.status,
          });
        }
      }
      const exhausted = task.attempts >= task.maxAttempts;
      const backoff = Math.min(BACKOFF_BASE_MS * 2 ** Math.max(task.attempts - 1, 0), BACKOFF_MAX_MS);
      const values = {
        status: exhausted ? "failed" : "pending",
        lastError: error.slice(0, 2000),
        dueAt: exhausted ? task.dueAt : now + backoff,
        ...clearLease,
        updatedAt: now,
      } as const;
      if (lease) {
        const result = ctx.db
          .update(tasks)
          .set(values)
          .where(
            and(
              eq(tasks.id, taskId),
              eq(tasks.status, "running"),
              eq(tasks.lockedBy, lease.workerId),
              eq(tasks.leaseToken, lease.leaseToken),
            ),
          )
          .run();
        if (result.changes === 0) {
          throw new ConflictError("Tarefa não pertence a este lease (recuperada, cancelada ou concluída).", { taskId });
        }
      } else {
        ctx.db.update(tasks).set(values).where(eq(tasks.id, taskId)).run();
      }
      recordAudit(ctx, {
        actor: "system",
        action: exhausted ? "task.failed" : "task.retry_scheduled",
        entityType: "task",
        entityId: taskId,
        detail: { error: error.slice(0, 500), attempts: task.attempts, backoffMs: exhausted ? null : backoff },
      });
      return get(taskId);
    },

    cancel(taskId: string, reason?: string): void {
      const now = ctx.clock();
      ctx.db
        .update(tasks)
        .set({ status: "cancelled", lastError: reason ?? null, ...clearLease, updatedAt: now })
        .where(eq(tasks.id, taskId))
        .run();
      recordAudit(ctx, { actor: "system", action: "task.cancelled", entityType: "task", entityId: taskId, detail: { reason } });
    },

    /** Cancela a tarefa pendente associada a uma chave de deduplicação (ex.: envio de mensagem). */
    cancelByDedupeKey(dedupeKey: string, reason?: string): TaskRow | null {
      const task = ctx.db.select().from(tasks).where(eq(tasks.dedupeKey, dedupeKey)).get();
      if (!task) return null;
      if (["done", "failed", "cancelled"].includes(task.status)) return task;
      const now = ctx.clock();
      ctx.db
        .update(tasks)
        .set({ status: "cancelled", lastError: reason ?? null, ...clearLease, updatedAt: now })
        .where(eq(tasks.id, task.id))
        .run();
      recordAudit(ctx, {
        actor: "system",
        action: "task.cancelled",
        entityType: "task",
        entityId: task.id,
        detail: { reason: reason ?? null, dedupeKey },
      });
      return get(task.id);
    },

    list(filter: TaskListFilter = {}): TaskRow[] {
      const conditions: SQL[] = [];
      if (filter.status) conditions.push(eq(tasks.status, filter.status));
      if (filter.type) conditions.push(eq(tasks.type, filter.type));
      const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
      const query = ctx.db.select().from(tasks);
      const withWhere = conditions.length > 0 ? query.where(and(...conditions)) : query;
      return withWhere.orderBy(desc(tasks.priority), asc(tasks.dueAt)).limit(limit).all();
    },
  };
}

export type TaskService = ReturnType<typeof createTaskService>;

import { and, asc, desc, eq, inArray, isNull, lte, or, type SQL } from "drizzle-orm";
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

const BACKOFF_BASE_MS = 60_000;
const BACKOFF_MAX_MS = 15 * 60_000;

export function createTaskService(ctx: ServiceContext) {
  return {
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
      return ctx.db.select().from(tasks).where(eq(tasks.id, id)).get()!;
    },

    /** Reserva atômica da próxima tarefa pronta (status running, attempts incrementado). */
    claimNext(types?: string[], now = ctx.clock()): TaskRow | null {
      return ctx.db.transaction(() => {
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
        ctx.db
          .update(tasks)
          .set({ status: "running", attempts: next.attempts + 1, updatedAt: now })
          .where(eq(tasks.id, next.id))
          .run();
        return { ...next, status: "running", attempts: next.attempts + 1 };
      });
    },

    complete(taskId: string, detail?: unknown): void {
      const now = ctx.clock();
      ctx.db
        .update(tasks)
        .set({ status: "done", lastError: null, updatedAt: now })
        .where(eq(tasks.id, taskId))
        .run();
      recordAudit(ctx, { actor: "system", action: "task.completed", entityType: "task", entityId: taskId, detail });
    },

    /** Falha com retry exponencial até maxAttempts; depois marca failed (dead letter). */
    fail(taskId: string, error: string): TaskRow | null {
      const now = ctx.clock();
      const task = ctx.db.select().from(tasks).where(eq(tasks.id, taskId)).get();
      if (!task) return null;
      const exhausted = task.attempts >= task.maxAttempts;
      const backoff = Math.min(BACKOFF_BASE_MS * 2 ** Math.max(task.attempts - 1, 0), BACKOFF_MAX_MS);
      ctx.db
        .update(tasks)
        .set({
          status: exhausted ? "failed" : "pending",
          lastError: error.slice(0, 2000),
          dueAt: exhausted ? task.dueAt : now + backoff,
          updatedAt: now,
        })
        .where(eq(tasks.id, taskId))
        .run();
      recordAudit(ctx, {
        actor: "system",
        action: exhausted ? "task.failed" : "task.retry_scheduled",
        entityType: "task",
        entityId: taskId,
        detail: { error: error.slice(0, 500), attempts: task.attempts, backoffMs: exhausted ? null : backoff },
      });
      return ctx.db.select().from(tasks).where(eq(tasks.id, taskId)).get() ?? null;
    },

    cancel(taskId: string, reason?: string): void {
      const now = ctx.clock();
      ctx.db
        .update(tasks)
        .set({ status: "cancelled", lastError: reason ?? null, updatedAt: now })
        .where(eq(tasks.id, taskId))
        .run();
      recordAudit(ctx, { actor: "system", action: "task.cancelled", entityType: "task", entityId: taskId, detail: { reason } });
    },

    get(taskId: string): TaskRow | null {
      return ctx.db.select().from(tasks).where(eq(tasks.id, taskId)).get() ?? null;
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

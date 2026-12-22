import { and, desc, eq, type SQL } from "drizzle-orm";
import { ID_PREFIX, newId } from "../core/ids.js";
import { auditLog, events } from "../db/schema.js";
import type { ServiceContext } from "./context.js";

export interface AuditEntry {
  actor: string;
  action: string;
  entityType?: string;
  entityId?: string;
  detail?: unknown;
}

export interface EventEntry {
  type: string;
  entityType?: string;
  entityId?: string;
  payload?: unknown;
}

export function recordAudit(ctx: ServiceContext, entry: AuditEntry): void {
  ctx.db
    .insert(auditLog)
    .values({
      id: newId(ID_PREFIX.audit),
      actor: entry.actor,
      action: entry.action,
      entityType: entry.entityType ?? null,
      entityId: entry.entityId ?? null,
      detailJson: JSON.stringify(entry.detail ?? {}),
      createdAt: ctx.clock(),
    })
    .run();
}

export function recordEvent(ctx: ServiceContext, entry: EventEntry): void {
  ctx.db
    .insert(events)
    .values({
      id: newId(ID_PREFIX.event),
      type: entry.type,
      entityType: entry.entityType ?? null,
      entityId: entry.entityId ?? null,
      payloadJson: JSON.stringify(entry.payload ?? {}),
      createdAt: ctx.clock(),
    })
    .run();
}

export interface AuditFilter {
  entityType?: string;
  entityId?: string;
  action?: string;
  limit?: number;
}

export function listAudit(ctx: ServiceContext, filter: AuditFilter = {}) {
  const conditions: SQL[] = [];
  if (filter.entityType) conditions.push(eq(auditLog.entityType, filter.entityType));
  if (filter.entityId) conditions.push(eq(auditLog.entityId, filter.entityId));
  if (filter.action) conditions.push(eq(auditLog.action, filter.action));
  const limit = Math.min(Math.max(filter.limit ?? 50, 1), 500);
  const query = ctx.db.select().from(auditLog);
  const withWhere = conditions.length > 0 ? query.where(and(...conditions)) : query;
  return withWhere.orderBy(desc(auditLog.createdAt)).limit(limit).all();
}

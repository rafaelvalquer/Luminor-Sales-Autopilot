import { eq } from "drizzle-orm";
import { idempotencyKeys } from "../db/schema.js";
import type { ServiceContext } from "./context.js";

export interface IdempotentResult<T> {
  replayed: boolean;
  result: T;
}

/**
 * Executa `fn` no máximo uma vez por chave, dentro de uma transação SQLite.
 * O resultado deve ser serializável em JSON.
 */
export function withIdempotency<T>(
  ctx: ServiceContext,
  input: { key: string; operation: string },
  fn: () => T,
): IdempotentResult<T> {
  return ctx.db.transaction(() => {
    const existing = ctx.db
      .select()
      .from(idempotencyKeys)
      .where(eq(idempotencyKeys.key, input.key))
      .get();

    if (existing) {
      return {
        replayed: true,
        result: (existing.resultJson ? JSON.parse(existing.resultJson) : null) as T,
      };
    }

    const result = fn();
    ctx.db
      .insert(idempotencyKeys)
      .values({
        key: input.key,
        operation: input.operation,
        resultJson: result === undefined ? null : JSON.stringify(result),
        createdAt: ctx.clock(),
      })
      .run();
    return { replayed: false, result };
  });
}

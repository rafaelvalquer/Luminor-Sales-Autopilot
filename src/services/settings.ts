import { eq } from "drizzle-orm";
import { settings } from "../db/schema.js";
import { recordAudit } from "./audit.js";
import type { ServiceContext } from "./context.js";

const KEYS = {
  automationPaused: "automation.paused",
  automationPauseReason: "automation.pause_reason",
} as const;

export interface AutomationState {
  paused: boolean;
  reason: string | null;
  updatedAt: number | null;
}

export function createSettingsService(
  ctx: ServiceContext,
  defaults: { automationPaused: boolean },
) {
  function get(key: string): string | null {
    return ctx.db.select().from(settings).where(eq(settings.key, key)).get()?.value ?? null;
  }

  function set(key: string, value: string): void {
    const now = ctx.clock();
    ctx.db
      .insert(settings)
      .values({ key, value, updatedAt: now })
      .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: now } })
      .run();
  }

  return {
    get,
    set,

    getAutomationState(): AutomationState {
      const pausedRow = ctx.db.select().from(settings).where(eq(settings.key, KEYS.automationPaused)).get();
      const reasonRow = ctx.db.select().from(settings).where(eq(settings.key, KEYS.automationPauseReason)).get();
      return {
        paused: pausedRow ? pausedRow.value === "true" : defaults.automationPaused,
        reason: reasonRow?.value ?? null,
        updatedAt: pausedRow?.updatedAt ?? null,
      };
    },

    setAutomationPaused(paused: boolean, reason?: string): AutomationState {
      set(KEYS.automationPaused, paused ? "true" : "false");
      set(KEYS.automationPauseReason, reason ?? "");
      recordAudit(ctx, {
        actor: "human",
        action: paused ? "automation.paused" : "automation.resumed",
        detail: { reason: reason ?? null },
      });
      return this.getAutomationState();
    },
  };
}

export type SettingsService = ReturnType<typeof createSettingsService>;

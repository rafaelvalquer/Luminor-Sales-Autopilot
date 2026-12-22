import { eq } from "drizzle-orm";
import { ValidationError } from "../core/errors.js";
import { normalizePhoneE164BR } from "../core/phone.js";
import { settings } from "../db/schema.js";
import { recordAudit } from "./audit.js";
import type { ServiceContext } from "./context.js";

const KEYS = {
  automationPaused: "automation.paused",
  automationPauseReason: "automation.pause_reason",
  pixKeyType: "pix.key_type",
  pixKey: "pix.key",
  outreachAutonomy: "outreach.autonomy",
} as const;

export const PIX_KEY_TYPES = ["PHONE", "EMAIL", "CPF", "CNPJ", "RANDOM"] as const;
export type PixKeyType = (typeof PIX_KEY_TYPES)[number];

export interface AutomationState {
  paused: boolean;
  reason: string | null;
  updatedAt: number | null;
}

export interface PixConfig {
  keyType: PixKeyType;
  key: string | null;
  configured: boolean;
}

export interface SettingsDefaults {
  automationPaused: boolean;
  pixKeyType: PixKeyType;
  pixKey?: string;
  outreachAutonomyEnabled?: boolean;
}

/**
 * Autorização OPERACIONAL do Rafael (não é autorização do destinatário).
 * Persistente: uma vez concedida, vale entre campanhas dentro dos limites.
 */
export interface OutreachAutonomy {
  enabled: boolean;
  grantedBy: string | null;
  grantedAt: number | null;
  maxPerHour: number;
  maxPerDay: number;
}

export const DEFAULT_OUTREACH_AUTONOMY: OutreachAutonomy = {
  enabled: false,
  grantedBy: null,
  grantedAt: null,
  maxPerHour: 10,
  maxPerDay: 50,
};

/** Mascara a chave PIX para logs/auditoria; nunca registre a chave completa. */
export function maskPixKey(key: string): string {
  if (key.length <= 6) return "******";
  return `${key.slice(0, 3)}****${key.slice(-4)}`;
}

function normalizePixKey(keyType: PixKeyType, raw: string): string {
  const value = raw.trim();
  if (value.length === 0) throw new ValidationError("Chave PIX vazia.");
  switch (keyType) {
    case "PHONE": {
      const normalized = normalizePhoneE164BR(value);
      if (!normalized) throw new ValidationError("Telefone PIX inválido. Use DDD + número.");
      return normalized;
    }
    case "EMAIL": {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new ValidationError("E-mail PIX inválido.");
      return value.toLowerCase();
    }
    case "CPF": {
      const digits = value.replace(/\D/g, "");
      if (digits.length !== 11) throw new ValidationError("CPF PIX deve ter 11 dígitos.");
      return digits;
    }
    case "CNPJ": {
      const digits = value.replace(/\D/g, "");
      if (digits.length !== 14) throw new ValidationError("CNPJ PIX deve ter 14 dígitos.");
      return digits;
    }
    case "RANDOM": {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
        throw new ValidationError("Chave aleatória PIX deve ser um UUID.");
      }
      return value.toLowerCase();
    }
  }
}

export function createSettingsService(ctx: ServiceContext, defaults: SettingsDefaults) {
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

    /**
     * Autorização operacional persistente do Rafael para o Codex iniciar
     * abordagens elegíveis sem aprovação individual por mensagem.
     */
    getOutreachAutonomy(): OutreachAutonomy {
      const raw = get(KEYS.outreachAutonomy);
      if (!raw) {
        return {
          ...DEFAULT_OUTREACH_AUTONOMY,
          enabled: defaults.outreachAutonomyEnabled ?? false,
        };
      }
      try {
        const parsed = JSON.parse(raw) as Partial<OutreachAutonomy>;
        return {
          enabled: parsed.enabled === true,
          grantedBy: parsed.grantedBy ?? null,
          grantedAt: parsed.grantedAt ?? null,
          maxPerHour: Math.max(1, Math.min(parsed.maxPerHour ?? DEFAULT_OUTREACH_AUTONOMY.maxPerHour, 100)),
          maxPerDay: Math.max(1, Math.min(parsed.maxPerDay ?? DEFAULT_OUTREACH_AUTONOMY.maxPerDay, 500)),
        };
      } catch {
        return { ...DEFAULT_OUTREACH_AUTONOMY };
      }
    },

    setOutreachAutonomy(
      input: { enabled: boolean; maxPerHour?: number; maxPerDay?: number; grantedBy?: string },
      actor = "human",
    ): OutreachAutonomy {
      const current = this.getOutreachAutonomy();
      const next: OutreachAutonomy = {
        enabled: input.enabled,
        grantedBy: input.enabled ? (input.grantedBy ?? actor) : null,
        grantedAt: input.enabled ? (current.enabled ? current.grantedAt : ctx.clock()) : null,
        maxPerHour: Math.max(1, Math.min(input.maxPerHour ?? current.maxPerHour, 100)),
        maxPerDay: Math.max(1, Math.min(input.maxPerDay ?? current.maxPerDay, 500)),
      };
      set(KEYS.outreachAutonomy, JSON.stringify(next));
      recordAudit(ctx, {
        actor,
        action: input.enabled ? "outreach.autonomy_granted" : "outreach.autonomy_revoked",
        detail: {
          grantedBy: next.grantedBy,
          maxPerHour: next.maxPerHour,
          maxPerDay: next.maxPerDay,
          note: "Autorização operacional do Rafael; não substitui a autorização do destinatário.",
        },
      });
      return next;
    },

    /** Chave PIX efetiva: painel administrativo > .env local. Nunca versionada. */
    getPixConfig(): PixConfig {
      const storedType = get(KEYS.pixKeyType) as PixKeyType | null;
      const storedKey = get(KEYS.pixKey);
      const keyType = storedType ?? defaults.pixKeyType;
      const key = storedKey ?? defaults.pixKey ?? null;
      return { keyType, key, configured: key !== null };
    },

    setPixConfig(input: { keyType: PixKeyType; key: string }): PixConfig {
      if (!PIX_KEY_TYPES.includes(input.keyType)) {
        throw new ValidationError(`Tipo de chave PIX inválido: ${String(input.keyType)}`);
      }
      const normalized = normalizePixKey(input.keyType, input.key);
      set(KEYS.pixKeyType, input.keyType);
      set(KEYS.pixKey, normalized);
      recordAudit(ctx, {
        actor: "human",
        action: "settings.pix_updated",
        detail: { keyType: input.keyType, keyMasked: maskPixKey(normalized) },
      });
      return this.getPixConfig();
    },
  };
}

export type SettingsService = ReturnType<typeof createSettingsService>;

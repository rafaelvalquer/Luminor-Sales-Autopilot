import { z } from "zod";
import { assertOfficialPricing } from "../domain/business-rules.js";

/**
 * Configuração validada com Zod (fail-fast).
 * A chave PIX real NUNCA é versionada: vem do .env local ou do painel administrativo.
 */

const EnvSchema = z.object({
  LUMINOR_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  LUMINOR_DB_PATH: z.string().min(1).default("data/luminor.db"),
  LUMINOR_API_HOST: z.string().default("127.0.0.1"),
  LUMINOR_API_PORT: z.coerce.number().int().min(1).max(65535).default(4780),
  LUMINOR_ADMIN_TOKEN: z.string().min(16).optional(),
  LUMINOR_OPERATOR_TOKEN: z.string().min(16).optional(),
  LUMINOR_OPERATOR_NAME: z.string().default("Rafael"),
  LUMINOR_COMPANY_NAME: z.string().default("Luminor Software"),
  LUMINOR_AUTOMATION_PAUSED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  /** Autorização operacional persistente do Rafael para o Codex iniciar abordagens elegíveis. */
  OUTREACH_AUTONOMY_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),

  // Pagamento via PIX direto para a conta do Rafael (sem gateway externo).
  PIX_KEY_TYPE: z.enum(["PHONE", "EMAIL", "CPF", "CNPJ", "RANDOM"]).default("PHONE"),
  PIX_KEY: z.string().min(3).optional(),
  SITE_PRICE_CENTS: z.coerce.number().int().positive().default(29_700),
  INITIAL_PAYMENT_CENTS: z.coerce.number().int().positive().default(14_850),
  FINAL_PAYMENT_CENTS: z.coerce.number().int().positive().default(14_850),
  ANNUAL_RENEWAL_CENTS: z.coerce.number().int().positive().default(9_900),

  NETLIFY_AUTH_TOKEN: z.string().optional(),
  GOOGLE_PLACES_API_KEY: z.string().optional(),
  PROSPECT_USER_AGENT: z.string().optional(),
  WHATSAPP_SESSION_PATH: z.string().default("data/whatsapp-session"),
  WHATSAPP_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  WHATSAPP_CHROMIUM_PATH: z.string().optional(),
  WHATSAPP_MEDIA_PATH: z.string().default("data/media"),
  WHATSAPP_WORKER_INTERVAL_MS: z.coerce.number().int().min(1000).default(5000),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Configuração de ambiente inválida: ${issues}`);
  }

  // Os valores configurados não podem divergir da tabela oficial de preços.
  assertOfficialPricing({
    sitePriceCents: parsed.data.SITE_PRICE_CENTS,
    initialPaymentCents: parsed.data.INITIAL_PAYMENT_CENTS,
    finalPaymentCents: parsed.data.FINAL_PAYMENT_CENTS,
    annualRenewalCents: parsed.data.ANNUAL_RENEWAL_CENTS,
  });

  return parsed.data;
}

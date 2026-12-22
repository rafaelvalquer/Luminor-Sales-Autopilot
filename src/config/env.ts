import { z } from "zod";

/**
 * Configuração validada com Zod (fail-fast).
 * Segredos são opcionais nas fases iniciais e exigidos somente quando a integração for usada.
 */

const EnvSchema = z.object({
  LUMINOR_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  LUMINOR_DB_PATH: z.string().min(1).default("data/luminor.db"),
  LUMINOR_API_HOST: z.string().default("127.0.0.1"),
  LUMINOR_API_PORT: z.coerce.number().int().min(1).max(65535).default(4780),
  LUMINOR_INTERNAL_TOKEN: z.string().min(16).optional(),
  LUMINOR_OPERATOR_NAME: z.string().default("Rafael"),
  LUMINOR_COMPANY_NAME: z.string().default("Luminor Software"),
  LUMINOR_AUTOMATION_PAUSED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  ASAAS_API_KEY: z.string().optional(),
  ASAAS_BASE_URL: z.string().url().default("https://api.asaas.com/v3"),
  ASAAS_WEBHOOK_SECRET: z.string().optional(),
  NETLIFY_AUTH_TOKEN: z.string().optional(),
  WHATSAPP_SESSION_PATH: z.string().default("data/whatsapp-session"),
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
  return parsed.data;
}

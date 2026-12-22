import { randomUUID } from "node:crypto";

/**
 * Identificadores com prefixo por entidade, ordenáveis por tempo na prática.
 * Formato: `<prefixo>_<timestamp base36><sufixo aleatório>`.
 */
export function newId(prefix: string): string {
  if (!/^[a-z][a-z0-9-]*$/.test(prefix)) {
    throw new Error(`Prefixo de id inválido: ${prefix}`);
  }
  const time = Date.now().toString(36);
  const random = randomUUID().replaceAll("-", "").slice(0, 10);
  return `${prefix}_${time}${random}`;
}

export const ID_PREFIX = {
  campaign: "camp",
  lead: "lead",
  conversation: "conv",
  message: "msg",
  deal: "deal",
  site: "site",
  payment: "pay",
  domain: "dom",
  renewal: "ren",
  task: "task",
  audit: "audit",
  event: "evt",
  handoff: "handoff",
  brand: "brand",
  build: "build",
  campaignLead: "clead",
  campaignBatch: "cbatch",
  campaignActivity: "cact",
  whatsappCheck: "wcheck",
} as const;

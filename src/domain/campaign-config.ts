import { mergeCampaignLimits, type CampaignLimits } from "./campaign-goal.js";

/**
 * Leitura única da configuração persistida de campanha (`limits_json`).
 * Usada pelo Campaign Runner e pelo Outreach Policy Engine para não duplicar regras.
 */

export interface CampaignConfig {
  limits: CampaignLimits;
  targets: { cities: string[]; segments: string[]; sources: string[] };
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function parseCampaignConfig(
  limitsJson: string | null | undefined,
  fallback: { city?: string | null; segment?: string | null } = {},
): CampaignConfig {
  const raw = parseJson<Record<string, unknown>>(limitsJson, {});
  const nestedLimits = (raw.limits ?? raw) as Partial<CampaignLimits>;
  const targets = (raw.targets ?? {}) as { cities?: string[]; segments?: string[]; sources?: string[] };
  return {
    limits: mergeCampaignLimits(nestedLimits),
    targets: {
      cities: (targets.cities ?? []).filter(Boolean).length > 0
        ? (targets.cities ?? []).filter(Boolean)
        : fallback.city
          ? [fallback.city]
          : [],
      segments: (targets.segments ?? []).filter(Boolean).length > 0
        ? (targets.segments ?? []).filter(Boolean)
        : fallback.segment
          ? [fallback.segment]
          : [],
      sources: (targets.sources ?? []).filter(Boolean),
    },
  };
}

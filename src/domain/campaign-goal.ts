/**
 * Controle de meta e limites operacionais de campanha.
 * A meta é sempre expressa em CONVERSAS ESTABELECIDAS, nunca em empresas
 * encontradas ou mensagens disparadas.
 */

export interface CampaignLimits {
  /** Lotes de pesquisa permitidos. */
  maxSearches: number;
  /** Empresas registradas no CRM pela campanha. */
  maxCompanies: number;
  /** Mensagens de abordagem permitidas. */
  maxOutreach: number;
  /** Tentativas de contato por empresa. */
  maxAttemptsPerLead: number;
  /** Duração máxima da campanha em milissegundos. */
  maxDurationMs: number;
}

export const DEFAULT_CAMPAIGN_LIMITS: CampaignLimits = {
  maxSearches: 40,
  maxCompanies: 600,
  maxOutreach: 90,
  maxAttemptsPerLead: 3,
  maxDurationMs: 8 * 60 * 60 * 1000,
};

export const CAMPAIGN_LIMIT_KEYS = [
  "maxSearches",
  "maxCompanies",
  "maxOutreach",
  "maxAttemptsPerLead",
  "maxDurationMs",
] as const;

export function mergeCampaignLimits(partial?: Partial<CampaignLimits> | null): CampaignLimits {
  const merged = { ...DEFAULT_CAMPAIGN_LIMITS };
  if (!partial) return merged;
  for (const key of CAMPAIGN_LIMIT_KEYS) {
    const value = partial[key];
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      merged[key] = Math.floor(value);
    }
  }
  return merged;
}

export interface CampaignLimitUsage {
  searches: number;
  companies: number;
  outreach: number;
  maxAttempts: number;
  elapsedMs: number;
}

export interface CampaignLimitEvaluation {
  limits: CampaignLimits;
  usage: CampaignLimitUsage;
  reached: Array<{ limit: keyof CampaignLimits; used: number; max: number }>;
  exhausted: boolean;
}

export function evaluateCampaignLimits(
  limits: CampaignLimits,
  usage: CampaignLimitUsage,
): CampaignLimitEvaluation {
  const reached: Array<{ limit: keyof CampaignLimits; used: number; max: number }> = [];
  const check = (limit: keyof CampaignLimits, used: number) => {
    const max = limits[limit];
    if (used >= max) reached.push({ limit, used, max });
  };
  check("maxSearches", usage.searches);
  check("maxCompanies", usage.companies);
  check("maxOutreach", usage.outreach);
  check("maxAttemptsPerLead", usage.maxAttempts);
  check("maxDurationMs", usage.elapsedMs);
  return { limits, usage, reached, exhausted: reached.length > 0 };
}

export interface CampaignGoalInput {
  goalConversations: number;
  established: number;
  awaitingResponse: number;
  inProgress: number;
  discarded: number;
  refused: number;
  invalidContacts: number;
  limitsExhausted: boolean;
  campaignActive: boolean;
}

export interface CampaignGoalStatus {
  goal: number;
  established: number;
  remaining: number;
  awaitingResponse: number;
  inProgress: number;
  discarded: number;
  refused: number;
  invalidContacts: number;
  goalReached: boolean;
  /** Deve adquirir novas oportunidades? */
  shouldSearchMore: boolean;
  /** Há respostas/negociações acumuladas que devem ser processadas antes de novo lote? */
  shouldProcessResponses: boolean;
  outcome: "goal_reached" | "limits_reached" | "in_progress" | "inactive";
  recommendation: string;
}

/**
 * Decide o próximo movimento da campanha.
 * Conversas aguardando resposta são consideradas antes de abrir novos contatos:
 * não se compensa silêncio iniciando contatos excessivos.
 */
export function computeCampaignGoal(input: CampaignGoalInput): CampaignGoalStatus {
  const goal = Math.max(0, input.goalConversations);
  const established = Math.max(0, input.established);
  const remaining = Math.max(0, goal - established);
  const goalReached = goal > 0 && established >= goal;

  let outcome: CampaignGoalStatus["outcome"];
  if (goalReached) outcome = "goal_reached";
  else if (input.limitsExhausted) outcome = "limits_reached";
  else if (!input.campaignActive) outcome = "inactive";
  else outcome = "in_progress";

  const shouldProcessResponses = outcome === "in_progress" && input.awaitingResponse >= Math.max(5, remaining);
  const shouldSearchMore = outcome === "in_progress" && !shouldProcessResponses;

  let recommendation: string;
  if (goalReached) {
    recommendation =
      "Meta de conversas atingida: encerrar a aquisição de novas oportunidades, preservar os leads e continuar as negociações abertas.";
  } else if (input.limitsExhausted) {
    recommendation =
      "Limites operacionais atingidos antes da meta: registrar o motivo, apresentar o resultado parcial e não iniciar novos contatos.";
  } else if (!input.campaignActive) {
    recommendation = "Campanha inativa (pausada ou arquivada): nenhuma aquisição até retomada explícita.";
  } else if (shouldProcessResponses) {
    recommendation =
      "Há contatos aguardando resposta em volume suficiente: processar respostas e negociações antes de abrir novas oportunidades.";
  } else {
    recommendation = "Continuar a prospecção em lotes controlados até atingir a meta de conversas estabelecidas.";
  }

  return {
    goal,
    established,
    remaining,
    awaitingResponse: input.awaitingResponse,
    inProgress: input.inProgress,
    discarded: input.discarded,
    refused: input.refused,
    invalidContacts: input.invalidContacts,
    goalReached,
    shouldSearchMore,
    shouldProcessResponses,
    outcome,
    recommendation,
  };
}

/** Rodízio determinístico de cidades/segmentos para os lotes contínuos. */
export function pickBatchTarget(
  values: { cities: string[]; segments: string[] },
  batchIndex: number,
): { city: string | null; segment: string | null } {
  const city = values.cities.length > 0 ? values.cities[batchIndex % values.cities.length]! : null;
  const segment = values.segments.length > 0 ? values.segments[batchIndex % values.segments.length]! : null;
  return { city, segment };
}

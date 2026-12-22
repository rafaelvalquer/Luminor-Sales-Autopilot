import { describe, expect, it } from "vitest";
import {
  DEFAULT_CAMPAIGN_LIMITS,
  computeCampaignGoal,
  evaluateCampaignLimits,
  mergeCampaignLimits,
  pickBatchTarget,
} from "../../src/domain/campaign-goal.js";

const baseGoal = {
  goalConversations: 30,
  established: 18,
  awaitingResponse: 22,
  inProgress: 40,
  discarded: 15,
  refused: 4,
  invalidContacts: 3,
  limitsExhausted: false,
  campaignActive: true,
};

describe("meta e limites da campanha", () => {
  it("meta é de conversas: 30 solicitadas - 18 estabelecidas = 12 restantes", () => {
    const status = computeCampaignGoal({ ...baseGoal, awaitingResponse: 5 });
    expect(status.goal).toBe(30);
    expect(status.remaining).toBe(12);
    expect(status.goalReached).toBe(false);
    expect(status.shouldSearchMore).toBe(true);
  });

  it("não inicia contatos excessivos quando há muitas respostas aguardando", () => {
    const status = computeCampaignGoal(baseGoal);
    expect(status.shouldSearchMore).toBe(false);
    expect(status.shouldProcessResponses).toBe(true);
    expect(status.recommendation).toMatch(/processar respostas/i);
  });

  it("atinge a meta e manda encerrar aquisição sem interromper negociações", () => {
    const status = computeCampaignGoal({ ...baseGoal, established: 30, awaitingResponse: 3 });
    expect(status.goalReached).toBe(true);
    expect(status.outcome).toBe("goal_reached");
    expect(status.shouldSearchMore).toBe(false);
    expect(status.recommendation).toMatch(/negociações abertas/i);
  });

  it("limites atingidos apresentam resultado parcial", () => {
    const status = computeCampaignGoal({ ...baseGoal, limitsExhausted: true });
    expect(status.outcome).toBe("limits_reached");
    expect(status.shouldSearchMore).toBe(false);
  });

  it("campanha pausada não pesquisa", () => {
    const status = computeCampaignGoal({ ...baseGoal, campaignActive: false });
    expect(status.outcome).toBe("inactive");
    expect(status.shouldSearchMore).toBe(false);
  });

  it("mescla limites válidos e ignora valores inválidos", () => {
    const limits = mergeCampaignLimits({ maxSearches: 10, maxOutreach: -5, maxDurationMs: 1000.9 });
    expect(limits.maxSearches).toBe(10);
    expect(limits.maxOutreach).toBe(DEFAULT_CAMPAIGN_LIMITS.maxOutreach);
    expect(limits.maxDurationMs).toBe(1000);
  });

  it("avalia esgotamento de limites", () => {
    const evaluation = evaluateCampaignLimits(DEFAULT_CAMPAIGN_LIMITS, {
      searches: DEFAULT_CAMPAIGN_LIMITS.maxSearches,
      companies: 1,
      outreach: 1,
      maxAttempts: 1,
      elapsedMs: 1,
    });
    expect(evaluation.exhausted).toBe(true);
    expect(evaluation.reached[0]?.limit).toBe("maxSearches");
  });

  it("faz rodízio determinístico de cidade/segmento", () => {
    const values = { cities: ["Campinas", "Sorocaba"], segments: ["barbearia", "padaria"] };
    expect(pickBatchTarget(values, 0)).toEqual({ city: "Campinas", segment: "barbearia" });
    expect(pickBatchTarget(values, 1)).toEqual({ city: "Sorocaba", segment: "padaria" });
    expect(pickBatchTarget(values, 2)).toEqual({ city: "Campinas", segment: "barbearia" });
  });
});

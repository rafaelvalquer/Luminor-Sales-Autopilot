import { describe, expect, it } from "vitest";
import {
  OUTREACH_MAIN_STAGES,
  canAdvanceOutreach,
  hasReachedOutreachStage,
  isOutreachTerminal,
  nextOutreachStage,
  normalizeOutreachStage,
  stageCountsAsEstablished,
} from "../../src/domain/outreach-funnel.js";

describe("funil de prospecção ativa", () => {
  it("define as 19 etapas principais na ordem exigida", () => {
    expect(OUTREACH_MAIN_STAGES).toHaveLength(19);
    expect(OUTREACH_MAIN_STAGES[0]).toBe("company_found");
    expect(OUTREACH_MAIN_STAGES[4]).toBe("contact_authorized");
    expect(OUTREACH_MAIN_STAGES[12]).toBe("conversation_established");
    expect(OUTREACH_MAIN_STAGES[18]).toBe("sale_confirmed");
  });

  it("só avança para a etapa imediatamente seguinte", () => {
    expect(nextOutreachStage("company_found")).toBe("company_qualified");
    expect(canAdvanceOutreach("company_found", "company_qualified")).toBe(true);
    expect(canAdvanceOutreach("company_found", "conversation_established")).toBe(false);
    expect(canAdvanceOutreach("outreach_sent", "awaiting_response")).toBe(true);
  });

  it("permite exceções a partir de etapas principais e as torna terminais", () => {
    expect(canAdvanceOutreach("awaiting_response", "refused")).toBe(true);
    expect(canAdvanceOutreach("whatsapp_identified", "invalid_contact")).toBe(true);
    expect(canAdvanceOutreach("refused", "company_found")).toBe(false);
    expect(isOutreachTerminal("refused")).toBe(true);
    expect(isOutreachTerminal("sale_confirmed")).toBe(true);
    expect(isOutreachTerminal("negotiating")).toBe(false);
  });

  it("meta conta apenas conversa estabelecida ou posterior", () => {
    expect(stageCountsAsEstablished("human_response_received")).toBe(false);
    expect(stageCountsAsEstablished("conversation_established")).toBe(true);
    expect(stageCountsAsEstablished("negotiating")).toBe(true);
    expect(stageCountsAsEstablished("pix_sent")).toBe(true);
    expect(stageCountsAsEstablished("refused")).toBe(false);
    expect(stageCountsAsEstablished("awaiting_response")).toBe(false);
  });

  it("reconhece etapas legadas para migração", () => {
    expect(normalizeOutreachStage("registered")).toBe("company_found");
    expect(normalizeOutreachStage("brand_profiled")).toBe("visual_identity_analyzed");
    expect(normalizeOutreachStage("closed_won")).toBe("sale_confirmed");
    expect(normalizeOutreachStage("closed_lost")).toBe("discarded");
    expect(normalizeOutreachStage("desconhecido")).toBeNull();
    expect(hasReachedOutreachStage("negotiating", "conversation_established")).toBe(true);
  });
});

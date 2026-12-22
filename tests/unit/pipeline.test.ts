import { describe, expect, it } from "vitest";
import {
  assertDealTransition,
  assertLeadTransition,
  canTransitionDeal,
  canTransitionLead,
  isOpenDealStage,
} from "../../src/domain/pipeline.js";

describe("máquina de estados do lead", () => {
  it("permite o fluxo comercial normal", () => {
    expect(canTransitionLead("new", "qualified")).toBe(true);
    expect(canTransitionLead("qualified", "contacted")).toBe(true);
    expect(canTransitionLead("contacted", "engaged")).toBe(true);
    expect(canTransitionLead("engaged", "negotiating")).toBe(true);
    expect(canTransitionLead("negotiating", "won")).toBe(true);
  });

  it("bloqueia saltos e saídas de do_not_contact", () => {
    expect(canTransitionLead("new", "won")).toBe(false);
    expect(canTransitionLead("do_not_contact", "qualified")).toBe(false);
    expect(() => assertLeadTransition("new", "negotiating")).toThrow();
    expect(() => assertLeadTransition("won", "negotiating")).toThrow();
  });
});

describe("máquina de estados do negócio", () => {
  it("permite o caminho integral", () => {
    expect(canTransitionDeal("draft", "proposal_sent")).toBe(true);
    expect(canTransitionDeal("proposal_sent", "contract_signed")).toBe(true);
    expect(canTransitionDeal("contract_signed", "awaiting_payment")).toBe(true);
    expect(canTransitionDeal("awaiting_payment", "paid")).toBe(true);
    expect(canTransitionDeal("paid_in_full", "published")).toBe(true);
    expect(canTransitionDeal("published", "delivered")).toBe(true);
  });

  it("bloqueia etapas puladas", () => {
    expect(canTransitionDeal("draft", "paid")).toBe(false);
    expect(() => assertDealTransition("awaiting_payment", "published")).toThrow();
    expect(canTransitionDeal("delivered", "cancelled")).toBe(false);
  });

  it("identifica negócios abertos", () => {
    expect(isOpenDealStage("in_production")).toBe(true);
    expect(isOpenDealStage("delivered")).toBe(false);
    expect(isOpenDealStage("cancelled")).toBe(false);
  });
});

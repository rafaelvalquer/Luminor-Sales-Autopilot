import { describe, expect, it } from "vitest";
import { buildIdentityDisclosure, detectIdentityQuestion } from "../../src/domain/identity-disclosure.js";

describe("identidade do agente comercial", () => {
  it("detecta pergunta direta sobre o Rafael", () => {
    expect(detectIdentityQuestion("Oi, é você, Rafael?")).toMatchObject({ asked: true, kind: "is_rafael" });
    expect(detectIdentityQuestion("Estou falando com o Rafael?")).toMatchObject({ asked: true, kind: "is_rafael" });
  });

  it("detecta pergunta sobre humano e sobre bot", () => {
    expect(detectIdentityQuestion("Você é uma pessoa de verdade?")).toMatchObject({ asked: true, kind: "is_human" });
    expect(detectIdentityQuestion("Isso é um robô?")).toMatchObject({ asked: true, kind: "is_bot" });
    expect(detectIdentityQuestion("você é um bot?")).toMatchObject({ asked: true, kind: "is_bot" });
  });

  it("não confunde dúvida comercial com pergunta de identidade", () => {
    expect(detectIdentityQuestion("Quanto custa o site?").asked).toBe(false);
    expect(detectIdentityQuestion("Vocês atendem em Campinas?").asked).toBe(false);
  });

  it("responde com honestidade e nunca afirma ser o Rafael", () => {
    for (const text of ["É você, Rafael?", "Você é humano?", "É um robô?"]) {
      const disclosure = buildIdentityDisclosure(text);
      expect(disclosure.asked).toBe(true);
      expect(disclosure.suggestedReply).toMatch(/automa/i);
      expect(disclosure.suggestedReply).not.toMatch(/(sou|aqui\s+[ée])\s+o\s+rafael/i);
      expect(disclosure.suggestedReply).not.toMatch(/n[ãa]o\s+sou\s+(um\s+)?(rob[ôo]|bot|automa)/i);
    }
  });

  it("menciona supervisão do operador sem fingir humanidade", () => {
    const disclosure = buildIdentityDisclosure("Oi, é o Rafael?", { operatorName: "Rafael" });
    expect(disclosure.suggestedReply).toMatch(/supervisionad|acompanha/i);
    expect(disclosure.suggestedReply).toMatch(/Luminor/);
  });
});

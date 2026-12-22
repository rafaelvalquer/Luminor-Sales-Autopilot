import { describe, expect, it } from "vitest";
import { scoreLead } from "../../src/domain/lead-score.js";

describe("Lead Score 0–100", () => {
  it("pontua alto uma empresa sem site, com WhatsApp e segmento aderente", () => {
    const result = scoreLead({
      hasWebsite: false,
      hasPhone: true,
      hasWhatsApp: true,
      hasGoogleBusiness: true,
      hasInstagram: true,
      segmentFit: "high",
      cityFit: true,
      reviewCount: 25,
      contactAuthorized: true,
    });
    expect(result.score).toBe(100);
    expect(result.band).toBe("hot");
    expect(result.breakdown.reduce((total, factor) => total + factor.points, 0)).toBe(result.score);
  });

  it("pontua menos quando já existe site moderno", () => {
    const withModernSite = scoreLead({ hasWebsite: true, websiteOutdated: false, hasPhone: true, hasWhatsApp: true });
    const withoutSite = scoreLead({ hasWebsite: false, hasPhone: true, hasWhatsApp: true });
    expect(withoutSite.score).toBeGreaterThan(withModernSite.score);
  });

  it("dá algum crédito a site desatualizado", () => {
    const outdated = scoreLead({ hasWebsite: true, websiteOutdated: true, hasPhone: true, hasWhatsApp: false });
    const modern = scoreLead({ hasWebsite: true, websiteOutdated: false, hasPhone: true, hasWhatsApp: false });
    expect(outdated.score).toBeGreaterThan(modern.score);
  });

  it("nunca sai do intervalo 0–100", () => {
    const minimum = scoreLead({ hasWebsite: false, hasPhone: false, hasWhatsApp: false });
    expect(minimum.score).toBeGreaterThanOrEqual(0);
    expect(minimum.score).toBeLessThanOrEqual(100);
    expect(minimum.band).toBe("cold");
  });

  it("classifica em faixas hot/warm/cold", () => {
    expect(scoreLead({ hasWebsite: false, hasPhone: true, hasWhatsApp: true, segmentFit: "high" }).band).toBe("hot");
    const warm = scoreLead({ hasWebsite: true, websiteOutdated: true, hasPhone: true, hasWhatsApp: true });
    expect(["warm", "hot"]).toContain(warm.band);
  });
});

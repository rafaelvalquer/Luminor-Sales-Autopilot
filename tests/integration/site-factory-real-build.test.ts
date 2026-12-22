import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { brandFixture, siteContentFixture } from "../helpers/fixtures.js";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

const astroBin = resolve("site-factory", "node_modules", "astro", "astro.js");
const factoryAvailable = existsSync(astroBin);

/**
 * Build Astro REAL (sem fake). Só roda quando as dependências da Site Factory
 * estão instaladas; caso contrário é explicitamente pulado (não é homologação).
 */
describe.skipIf(!factoryAvailable)("site factory (build Astro real)", () => {
  let ctx: TestServices;
  let root: string;
  let generatedSiteId: string | null = null;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "luminor-real-build-"));
    for (const dir of ["work", "out", "assets"]) mkdirSync(join(root, dir), { recursive: true });
    ctx = createTestServices({
      siteFactory: {
        config: {
          factoryDir: resolve("site-factory"),
          workDir: join(root, "work"),
          outputDir: join(root, "out"),
          assetRoots: [join(root, "assets")],
          buildTimeoutMs: 180_000,
        },
      },
    });
    generatedSiteId = null;
  });

  afterEach(() => {
    ctx.close();
    rmSync(root, { recursive: true, force: true });
    if (generatedSiteId) {
      rmSync(resolve("site-factory", "public", "media", generatedSiteId), { recursive: true, force: true });
    }
  });

  it(
    "compila um site completo com Astro e Tailwind",
    async () => {
      const lead = ctx.services.leads.upsert({
        companyName: "Barbearia Alfa",
        phone: "11999990000",
        source: "manual",
        contactAuthorized: true,
        consentSource: "teste",
      });
      ctx.services.whatsappVerification.recordCheck({ leadId: lead.id, phone: lead.phoneE164!, registered: true });
      ctx.services.brand.upsert(lead.id, brandFixture());
      ctx.services.brand.validate(lead.id);
      const site = ctx.services.siteFactory.create({ leadId: lead.id, content: siteContentFixture() });
      generatedSiteId = site.id;

      const result = await ctx.services.siteFactory.generate(site.id);
      expect(result.site.buildStatus).toBe("built");
      expect(result.quality.ok).toBe(true);
      expect(existsSync(join(result.outputPath, "index.html"))).toBe(true);
      expect(existsSync(join(result.outputPath, "obrigado", "index.html"))).toBe(true);
    },
    180_000,
  );
});

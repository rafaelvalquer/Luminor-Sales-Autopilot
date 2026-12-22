import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BuildCommandInput, BuildCommandRunner } from "../../src/services/site-factory.js";
import { brandFixture, siteContentFixture } from "../helpers/fixtures.js";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

describe("site factory (integração, runner fake)", () => {
  let ctx: TestServices;
  let root: string;
  let calls: BuildCommandInput[];
  let mode: "ok" | "fail" | "no-noindex";
  let runner: BuildCommandRunner;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "luminor-factory-"));
    for (const dir of ["factory", "work", "out", "assets"]) {
      mkdirSync(join(root, dir), { recursive: true });
    }
    calls = [];
    mode = "ok";
    runner = async (input) => {
      calls.push(input);
      if (mode === "fail") return { exitCode: 1, stdout: "", stderr: "erro de compilação" };
      const out = input.env.SITE_OUT!;
      mkdirSync(join(out, "_astro"), { recursive: true });
      const robots = mode === "no-noindex" ? "" : '<meta name="robots" content="noindex, nofollow">';
      writeFileSync(
        join(out, "index.html"),
        `<html><head>${robots}<link rel="stylesheet" href="/_astro/app.css"></head><body><a href="/">ok</a></body></html>`,
      );
      writeFileSync(join(out, "_astro", "app.css"), "body{}");
      return { exitCode: 0, stdout: "built", stderr: "" };
    };
    ctx = createTestServices({
      siteFactory: {
        config: {
          factoryDir: join(root, "factory"),
          workDir: join(root, "work"),
          outputDir: join(root, "out"),
          assetRoots: [join(root, "assets")],
        },
        runner,
      },
    });
  });

  afterEach(() => {
    ctx.close();
    rmSync(root, { recursive: true, force: true });
  });

  function leadWithValidatedBrand() {
    const lead = ctx.services.leads.upsert({ companyName: "Barbearia Alfa", phone: "11999990000", source: "manual" });
    ctx.services.brand.upsert(lead.id, brandFixture());
    ctx.services.brand.validate(lead.id);
    return lead;
  }

  function createSite(galleryPath?: string) {
    const lead = leadWithValidatedBrand();
    return ctx.services.siteFactory.create({ leadId: lead.id, content: siteContentFixture(galleryPath) });
  }

  it("exige perfil visual validado", () => {
    const lead = ctx.services.leads.upsert({ companyName: "Sem perfil", phone: "11999990001", source: "manual" });
    expect(() =>
      ctx.services.siteFactory.create({ leadId: lead.id, content: siteContentFixture() }),
    ).toThrow(/perfil visual/i);
  });

  it("gera o build com os dados do cliente e valida a saída", async () => {
    const site = createSite();
    const result = await ctx.services.siteFactory.generate(site.id);
    expect(calls).toHaveLength(1);
    const dataPath = calls[0]!.env.SITE_DATA!;
    const data = JSON.parse(readFileSync(dataPath, "utf8"));
    expect(data.brand.companyName.value).toBe("Barbearia Alfa");
    expect(data.demo).toBe(true);
    expect(data.layout.family).toBe("barbearia");
    expect(data.layout.sections).toContain("hero");
    expect(result.site.buildStatus).toBe("built");
    expect(existsSync(join(root, "out", site.id, "index.html"))).toBe(true);
  });

  it("copia imagens da galeria para a pasta pública do site", async () => {
    const image = join(root, "assets", "fachada.jpg");
    writeFileSync(image, "img");
    const site = createSite(image);
    const result = await ctx.services.siteFactory.generate(site.id);
    expect(result.quality.ok).toBe(true);
    const data = JSON.parse(readFileSync(calls[0]!.env.SITE_DATA!, "utf8"));
    expect(data.media.gallery).toHaveLength(1);
    expect(data.media.gallery[0].src).toMatch(new RegExp(`^/media/${site.id}/`));
    const filename = data.media.gallery[0].src.split("/").pop() as string;
    expect(existsSync(join(root, "factory", "public", "media", site.id, filename))).toBe(true);
  });

  it("rejeita asset fora das raízes permitidas", async () => {
    const outside = join(root, "fora.jpg");
    writeFileSync(outside, "img");
    const site = createSite(outside);
    await expect(ctx.services.siteFactory.generate(site.id)).rejects.toThrow(/fora das raízes/);
  });

  it("atualiza conteúdo, incrementa versão e invalida o build", async () => {
    const site = createSite();
    await ctx.services.siteFactory.generate(site.id);
    const updated = ctx.services.siteFactory.updateContent(
      site.id,
      { ...siteContentFixture(), hero: { title: "Novo título do hero", ctaLabel: "WhatsApp" } },
      "cliente pediu alteração",
    );
    expect(updated.version).toBe(2);
    expect(updated.buildStatus).toBe("pending");
  });

  it("rejeita conteúdo inválido", () => {
    const lead = leadWithValidatedBrand();
    expect(() =>
      ctx.services.siteFactory.create({ leadId: lead.id, content: { hero: { title: "x" } } }),
    ).toThrow(/inválido/);
  });

  it("registra falha de build", async () => {
    const site = createSite();
    mode = "fail";
    await expect(ctx.services.siteFactory.generate(site.id)).rejects.toThrow(/Build do site falhou/);
    expect(ctx.services.siteFactory.get(site.id).buildStatus).toBe("failed");
    expect(ctx.services.siteFactory.get(site.id).lastBuildError).toContain("erro de compilação");
  });

  it("reprova build sem noindex de demonstração", async () => {
    const site = createSite();
    mode = "no-noindex";
    await expect(ctx.services.siteFactory.generate(site.id)).rejects.toThrow(/qualidade/);
    expect(ctx.services.siteFactory.get(site.id).buildStatus).toBe("quality_failed");
  });
});

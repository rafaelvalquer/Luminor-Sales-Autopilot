import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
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
  let mediaSeen: string[][];
  let mode: "ok" | "fail" | "no-noindex";

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "luminor-factory-"));
    for (const dir of ["factory", "work", "out", "assets"]) {
      mkdirSync(join(root, dir), { recursive: true });
    }
    calls = [];
    mediaSeen = [];
    mode = "ok";

    const runner: BuildCommandRunner = async (input) => {
      calls.push(input);
      // Captura o conteúdo da pasta pública DESTE build (isolamento entre clientes).
      const mediaDir = join(input.env.SITE_PUBLIC!, "media");
      mediaSeen.push(existsSync(mediaDir) ? readdirSync(mediaDir).sort() : []);
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 15));

      if (mode === "fail") return { exitCode: 1, stdout: "", stderr: "erro de compilação" };

      const out = input.env.SITE_OUT!;
      const environment = input.env.SITE_ENVIRONMENT ?? "demo";
      const isProduction = environment === "production";
      mkdirSync(join(out, "_astro"), { recursive: true });
      const robots =
        mode === "no-noindex" || isProduction ? "" : '<meta name="robots" content="noindex, nofollow">';
      const canonical = isProduction ? '<link rel="canonical" href="https://cliente.com.br/">' : "";
      writeFileSync(
        join(out, "index.html"),
        `<html><head>${robots}${canonical}<meta name="luminor-environment" content="${environment}"><link rel="stylesheet" href="/_astro/app.css"></head><body><a href="/">ok</a></body></html>`,
      );
      writeFileSync(join(out, "_astro", "app.css"), "body{}");
      if (isProduction) {
        writeFileSync(join(out, "robots.txt"), "User-agent: *\nAllow: /\n");
        writeFileSync(join(out, "sitemap.xml"), "<urlset></urlset>");
      }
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

  function leadWithValidatedBrand(name = "Barbearia Alfa", phone = "11999990000") {
    const lead = ctx.services.leads.upsert({
      companyName: name,
      phone,
      source: "manual",
      contactAuthorized: true,
      consentSource: "teste",
    });
    ctx.services.whatsappVerification.recordCheck({ leadId: lead.id, phone: lead.phoneE164!, registered: true });
    ctx.services.brand.upsert(lead.id, brandFixture({ companyName: { value: name, source: "teste", confidence: "provided" } }));
    ctx.services.brand.validate(lead.id);
    return lead;
  }

  function createSite(galleryPath?: string, leadName?: string, phone?: string) {
    const lead = leadWithValidatedBrand(leadName, phone);
    return ctx.services.siteFactory.create({ leadId: lead.id, content: siteContentFixture(galleryPath) });
  }

  it("exige perfil visual validado", () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Sem perfil",
      phone: "11999990001",
      source: "manual",
      contactAuthorized: true,
      consentSource: "teste",
    });
    ctx.services.whatsappVerification.recordCheck({ leadId: lead.id, phone: lead.phoneE164!, registered: true });
    expect(() =>
      ctx.services.siteFactory.create({ leadId: lead.id, content: siteContentFixture() }),
    ).toThrow(/perfil visual/i);
  });

  it("bloqueia site comercial sem canal WhatsApp viável ou sem autorização", () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Sem canal",
      phone: "11999990002",
      source: "manual",
      contactAuthorized: true,
      consentSource: "teste",
    });
    ctx.services.brand.upsert(lead.id, brandFixture());
    ctx.services.brand.validate(lead.id);
    expect(() =>
      ctx.services.siteFactory.create({ leadId: lead.id, content: siteContentFixture() }),
    ).toThrow(/Valide o WhatsApp/);

    ctx.services.whatsappVerification.recordCheck({ leadId: lead.id, phone: lead.phoneE164!, registered: true });
    ctx.services.leads.setContactAuthorization(lead.id, false);
    expect(() =>
      ctx.services.siteFactory.create({ leadId: lead.id, content: siteContentFixture() }),
    ).toThrow(/autorização de contato/i);
  });

  it("gera build demo com identificação e noindex", async () => {
    const site = createSite();
    const result = await ctx.services.siteFactory.generate(site.id);
    expect(calls).toHaveLength(1);
    const data = JSON.parse(readFileSync(calls[0]!.env.SITE_DATA!, "utf8"));
    expect(data.environment).toBe("demo");
    expect(data.demo).toBe(true);
    expect(data.noindex).toBe(true);
    expect(data.canonicalUrl).toBeNull();
    expect(data.layout.family).toBe("barbearia");
    expect(result.build.status).toBe("built");
    expect(result.build.environment).toBe("demo");
    expect(result.quality.ok).toBe(true);
    expect(existsSync(join(result.outputPath, "index.html"))).toBe(true);
  });

  it("gera build de produção com canonical, sem noindex e exigindo domínio", async () => {
    const site = createSite();
    await expect(
      ctx.services.siteFactory.generate(site.id, { environment: "production" }),
    ).rejects.toThrow(/domínio registrado/);

    ctx.services.domains.register({ leadId: site.leadId, fqdn: "cliente.com.br", actor: "human:test" });
    const result = await ctx.services.siteFactory.generate(site.id, { environment: "production" });
    const data = JSON.parse(readFileSync(calls.at(-1)!.env.SITE_DATA!, "utf8"));
    expect(data.environment).toBe("production");
    expect(data.demo).toBe(false);
    expect(data.noindex).toBe(false);
    expect(data.canonicalUrl).toBe("https://cliente.com.br");
    expect(result.quality.missingCanonical).toEqual([]);
    expect(result.quality.missingSeoFiles).toEqual([]);
  });

  it("reutiliza build idêntico por conteúdo + marca + ambiente", async () => {
    const site = createSite();
    const first = await ctx.services.siteFactory.generate(site.id, { environment: "staging" });
    const second = await ctx.services.siteFactory.generate(site.id, { environment: "staging" });
    expect(calls).toHaveLength(1);
    expect(second.reused).toBe(true);
    expect(second.build.id).toBe(first.build.id);
    expect(second.outputPath).toBe(first.outputPath);
  });

  it("mantém artefatos antigos quando o conteúdo muda", async () => {
    const site = createSite();
    const first = await ctx.services.siteFactory.generate(site.id);
    ctx.services.siteFactory.updateContent(
      site.id,
      { ...siteContentFixture(), hero: { title: "Novo título do hero", ctaLabel: "WhatsApp" } },
      "cliente pediu alteração",
    );
    const second = await ctx.services.siteFactory.generate(site.id);
    expect(second.build.id).not.toBe(first.build.id);
    expect(second.outputPath).not.toBe(first.outputPath);
    expect(existsSync(join(first.outputPath, "index.html"))).toBe(true);
    expect(existsSync(join(second.outputPath, "index.html"))).toBe(true);
  });

  it("isola mídia de builds concorrentes de clientes diferentes", async () => {
    const imageA = join(root, "assets", "cliente-a.jpg");
    const imageB = join(root, "assets", "cliente-b.jpg");
    writeFileSync(imageA, "a");
    writeFileSync(imageB, "b");
    const siteA = createSite(imageA, "Cliente A", "11999990010");
    const siteB = createSite(imageB, "Cliente B", "11999990011");

    const [resultA, resultB] = await Promise.all([
      ctx.services.siteFactory.generate(siteA.id),
      ctx.services.siteFactory.generate(siteB.id),
    ]);
    expect(resultA.build.status).toBe("built");
    expect(resultB.build.status).toBe("built");

    const lists = mediaSeen.map((list) => list.join(","));
    expect(lists).toHaveLength(2);
    expect(mediaSeen.every((list) => list.length === 1)).toBe(true);
    expect(mediaSeen.flat().filter((file) => file.endsWith("cliente-a.jpg"))).toHaveLength(1);
    expect(mediaSeen.flat().filter((file) => file.endsWith("cliente-b.jpg"))).toHaveLength(1);
    expect(lists.find((list) => list.includes("cliente-a"))).not.toContain("cliente-b");
    expect(lists.find((list) => list.includes("cliente-b"))).not.toContain("cliente-a");
  });

  it("copia imagens da galeria e limpa a pasta pública temporária", async () => {
    const image = join(root, "assets", "fachada.jpg");
    writeFileSync(image, "img");
    const site = createSite(image);
    const result = await ctx.services.siteFactory.generate(site.id);
    const data = JSON.parse(readFileSync(calls[0]!.env.SITE_DATA!, "utf8"));
    expect(data.media.gallery).toHaveLength(1);
    expect(data.media.gallery[0].src).toMatch(/^\/media\//);
    expect(existsSync(calls[0]!.env.SITE_PUBLIC!)).toBe(false);
    expect(result.quality.ok).toBe(true);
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

  it("reprova build demo sem noindex", async () => {
    const site = createSite();
    mode = "no-noindex";
    await expect(ctx.services.siteFactory.generate(site.id)).rejects.toThrow(/qualidade/);
    expect(ctx.services.siteFactory.get(site.id).buildStatus).toBe("quality_failed");
  });
});

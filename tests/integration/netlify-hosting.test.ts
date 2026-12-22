import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  DeployDirectoryInput,
  DeployResult,
  DeployStatus,
  HostedSite,
  HostingProvider,
  SslStatus,
} from "../../src/integrations/netlify/hosting.js";
import { createAdminAuthorization } from "../../src/services/admin-authorization.js";
import { brandFixture, siteContentFixture } from "../helpers/fixtures.js";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

class FakeHostingProvider implements HostingProvider {
  readonly id = "fake-netlify";
  readonly hostedSites = new Map<string, HostedSite>();
  readonly deploys: DeployResult[] = [];
  readonly rollbacks: Array<{ siteId: string; deployId: string }> = [];
  readonly deployedDirectories: DeployDirectoryInput[] = [];
  ssl: SslStatus = { state: "issued", valid: true };
  private counter = 0;

  async createSite(input: { name: string }): Promise<HostedSite> {
    this.counter += 1;
    const site: HostedSite = {
      siteId: `nf_${this.counter}`,
      name: input.name,
      url: `https://${input.name}.netlify.app`,
    };
    this.hostedSites.set(site.siteId, site);
    return site;
  }

  async getSite(siteId: string): Promise<HostedSite> {
    const site = this.hostedSites.get(siteId);
    if (!site) throw new Error(`site inexistente: ${siteId}`);
    return site;
  }

  async listSites(): Promise<HostedSite[]> {
    return [...this.hostedSites.values()];
  }

  async deployDirectory(input: DeployDirectoryInput): Promise<DeployResult> {
    this.deployedDirectories.push(input);
    this.counter += 1;
    const deploy: DeployResult = {
      siteId: input.siteId,
      deployId: `dep_${this.counter}`,
      deployUrl: `https://${input.siteId}.netlify.app`,
      state: "ready",
    };
    this.deploys.push(deploy);
    return deploy;
  }

  async getDeploy(deployId: string): Promise<DeployStatus> {
    const deploy = this.deploys.find((item) => item.deployId === deployId);
    return { deployId, state: deploy?.state ?? "unknown", deployUrl: deploy?.deployUrl ?? "" };
  }

  async rollback(siteId: string, deployId: string): Promise<DeployResult> {
    this.rollbacks.push({ siteId, deployId });
    return { siteId, deployId, deployUrl: "https://restored.netlify.app", state: "ready" };
  }

  async setCustomDomain(siteId: string, domain: string): Promise<HostedSite> {
    const site = await this.getSite(siteId);
    const updated = { ...site, customDomain: domain };
    this.hostedSites.set(siteId, updated);
    return updated;
  }

  async getSsl(): Promise<SslStatus> {
    return this.ssl;
  }
}

describe("hospedagem Netlify (integração com provedor fake)", () => {
  let ctx: TestServices;
  let hosting: FakeHostingProvider;
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "luminor-netlify-"));
    for (const dir of ["factory", "work", "out", "assets"]) mkdirSync(join(root, dir), { recursive: true });
    hosting = new FakeHostingProvider();
    ctx = createTestServices({
      netlify: { hosting },
      siteFactory: {
        config: {
          factoryDir: join(root, "factory"),
          workDir: join(root, "work"),
          outputDir: join(root, "out"),
          assetRoots: [join(root, "assets")],
        },
        runner: async (input) => {
          const out = input.env.SITE_OUT!;
          const environment = input.env.SITE_ENVIRONMENT ?? "demo";
          const isProduction = environment === "production";
          mkdirSync(out, { recursive: true });
          writeFileSync(
            join(out, "index.html"),
            `<html><head>${
              isProduction
                ? '<link rel="canonical" href="https://cliente.com.br/">'
                : '<meta name="robots" content="noindex, nofollow">'
            }<meta name="luminor-environment" content="${environment}"></head><body>ok</body></html>`,
          );
          if (isProduction) {
            writeFileSync(join(out, "robots.txt"), "User-agent: *\nAllow: /\n");
            writeFileSync(join(out, "sitemap.xml"), "<urlset></urlset>");
          }
          return { exitCode: 0, stdout: "built", stderr: "" };
        },
      },
    });
  });

  afterEach(() => {
    ctx.close();
    rmSync(root, { recursive: true, force: true });
  });

  function adminAuth() {
    const token = "admin-test-token-123456";
    return createAdminAuthorization({ actor: "human:test", token, expectedToken: token });
  }

  async function builtSite() {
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
    await ctx.services.siteFactory.generate(site.id);
    return { lead, site: ctx.services.siteFactory.get(site.id) };
  }

  async function createDeal(leadId: string): Promise<string> {
    const deal = ctx.services.deals.create({ leadId, modality: "full" });
    ctx.services.deals.transition(deal.id, "proposal_sent");
    ctx.services.deals.transition(deal.id, "contract_signed");
    ctx.services.deals.transition(deal.id, "awaiting_payment");
    return deal.id;
  }

  async function payDeal(dealId: string, leadId: string): Promise<void> {
    ctx.services.payments.registerInstructionsSent({ dealId });
    const conversation = ctx.services.conversations.ensureConversation(leadId);
    const reported = ctx.services.payments.reportReceived({ dealId, conversationId: conversation.id });
    ctx.services.payments.adminConfirmPayment({ paymentId: reported.payment.id, authorization: adminAuth() });
  }

  async function activateDomain(leadId: string, fqdn = "cliente.com.br") {
    const existing = ctx.services.domains.list({ leadId })[0];
    const domain = existing ?? ctx.services.domains.register({ leadId, fqdn, actor: "human:test" });
    ctx.services.domains.linkNetlify(domain.id, true, "human:test");
    return ctx.services.domains.setHttpsValid(domain.id, true, "human:test");
  }

  it("publica demonstração e reutiliza o projeto Netlify", async () => {
    const { site } = await builtSite();
    const first = await ctx.services.netlify.publishDemo(site.id);
    expect(first.site.netlifySiteId).toBe("nf_1");
    expect(first.site.deployStatus).toBe("demo_published");
    expect(first.site.previewUrl).toBe(first.hosted.url);
    expect(hosting.deployedDirectories).toHaveLength(1);

    const second = await ctx.services.netlify.publishDemo(site.id);
    expect(second.site.netlifySiteId).toBe("nf_1");
    expect(hosting.hostedSites.size).toBe(1);
    expect(hosting.deployedDirectories).toHaveLength(2);
  });

  it("exige build antes de publicar", async () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Sem build",
      phone: "11999990001",
      source: "manual",
      contactAuthorized: true,
      consentSource: "teste",
    });
    ctx.services.whatsappVerification.recordCheck({ leadId: lead.id, phone: lead.phoneE164!, registered: true });
    ctx.services.brand.upsert(lead.id, brandFixture());
    ctx.services.brand.validate(lead.id);
    const site = ctx.services.siteFactory.create({ leadId: lead.id, content: siteContentFixture() });
    await expect(ctx.services.netlify.publishDemo(site.id)).rejects.toThrow(/build/i);
  });

  it("bloqueia publicação definitiva sem pagamento, domínio, HTTPS e build de produção", async () => {
    const { lead, site } = await builtSite();
    const dealId = await createDeal(lead.id);
    ctx.services.domains.register({ leadId: lead.id, fqdn: "cliente.com.br", actor: "human:test" });
    await ctx.services.siteFactory.generate(site.id, { environment: "production" });

    await expect(ctx.services.netlify.publishProduction({ siteId: site.id, dealId })).rejects.toThrow(
      /Publicação definitiva bloqueada/,
    );

    await payDeal(dealId, lead.id);
    await activateDomain(lead.id);
    const published = await ctx.services.netlify.publishProduction({ siteId: site.id, dealId });
    expect(published.site.deployStatus).toBe("production_published");
    expect(published.site.indexable).toBe(true);
    expect(published.site.productionUrl).toBe("https://cliente.com.br");
    expect(published.build.environment).toBe("production");
  });

  it("não publica um artefato demo como produção", async () => {
    const { lead, site } = await builtSite();
    const dealId = await createDeal(lead.id);
    await payDeal(dealId, lead.id);
    await activateDomain(lead.id);
    await expect(ctx.services.netlify.publishProduction({ siteId: site.id, dealId })).rejects.toThrow(
      /build production/,
    );
  });

  it("publica staging para aprovação sem indexação", async () => {
    const { site } = await builtSite();
    await ctx.services.siteFactory.generate(site.id, { environment: "staging" });
    const staging = await ctx.services.netlify.publishStaging(site.id);
    expect(staging.site.deployStatus).toBe("staging_published");
    expect(staging.site.stagingUrl).toContain("netlify.app");
    expect(staging.build.environment).toBe("staging");
  });

  it("exige domínio registrado no CRM para configurar no Netlify", async () => {
    const { lead, site } = await builtSite();
    await expect(ctx.services.netlify.setDomain(site.id, "nao-registrado.com.br")).rejects.toThrow(/Registre o domínio/);
    await ctx.services.domains.register({ leadId: lead.id, fqdn: "registrado.com.br", actor: "human:test" });
    const hosted = await ctx.services.netlify.setDomain(site.id, "registrado.com.br");
    expect(hosted.customDomain).toBe("registrado.com.br");
    const domain = ctx.services.domains.list({ leadId: lead.id })[0];
    expect(domain?.netlifyLinked).toBe(true);
  });

  it("executa rollback auditado", async () => {
    const { site } = await builtSite();
    const demo = await ctx.services.netlify.publishDemo(site.id);
    const rollback = await ctx.services.netlify.rollback(site.id, demo.deploy.deployId);
    expect(rollback.deployId).toBe(demo.deploy.deployId);
    expect(hosting.rollbacks).toHaveLength(1);
    expect(ctx.services.siteFactory.get(site.id).deployStatus).toBe("rolled_back");
  });

  it("valida HTTPS e atualiza o domínio do CRM", async () => {
    const { lead, site } = await builtSite();
    const domain = await activateDomain(lead.id);
    expect(domain.httpsValid).toBe(true);
    await ctx.services.netlify.ensureSite(site.id);
    const ssl = await ctx.services.netlify.validateHttps(site.id);
    expect(ssl.valid).toBe(true);
  });

  it("informa honestamente a indisponibilidade de custos pela API", () => {
    expect(ctx.services.netlify.usage()).toMatchObject({ available: false });
  });
});

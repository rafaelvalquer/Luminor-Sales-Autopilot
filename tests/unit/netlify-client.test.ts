import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNetlifyClient } from "../../src/integrations/netlify/client.js";

interface Recorded {
  url: string;
  init?: RequestInit;
}

describe("cliente Netlify (contrato HTTP)", () => {
  let dir: string;
  let calls: Recorded[];

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "netlify-client-"));
    mkdirSync(join(dir, "_astro"));
    writeFileSync(join(dir, "index.html"), "<html>ok</html>");
    writeFileSync(join(dir, "_astro", "app.css"), "body{}");
    calls = [];
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("exige token configurado", async () => {
    const client = createNetlifyClient();
    await expect(client.getSite("s1")).rejects.toThrow(/NETLIFY_AUTH_TOKEN/);
  });

  it("cria site e mapeia a resposta", async () => {
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ id: "site_1", name: "demo", url: "https://demo.netlify.app" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const client = createNetlifyClient({ token: "tok", fetchImpl, baseUrl: "https://api.test/v1" });
    const site = await client.createSite({ name: "demo" });
    expect(site).toEqual({
      siteId: "site_1",
      name: "demo",
      url: "https://demo.netlify.app",
      customDomain: null,
    });
    expect(calls[0]?.url).toBe("https://api.test/v1/sites");
    expect((calls[0]?.init?.headers as Record<string, string>).authorization).toBe("Bearer tok");
  });

  it("faz deploy por digest enviando apenas os arquivos pedidos", async () => {
    const htmlHash = createHash("sha1").update("<html>ok</html>").digest("hex");
    const cssHash = createHash("sha1").update("body{}").digest("hex");
    const uploads: string[] = [];
    let polls = 0;

    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      calls.push({ url: u, init });
      if (u.endsWith("/sites/site_1/deploys")) {
        return new Response(JSON.stringify({ id: "dep_1", state: "uploading", required: [htmlHash] }), { status: 200 });
      }
      if (u.includes("/deploys/dep_1/files/")) {
        uploads.push(u);
        return new Response("{}", { status: 200 });
      }
      if (u.endsWith("/deploys/dep_1")) {
        polls += 1;
        return new Response(
          JSON.stringify({
            id: "dep_1",
            state: polls >= 2 ? "ready" : "processing",
            deploy_url: "https://demo.netlify.app",
          }),
          { status: 200 },
        );
      }
      throw new Error(`URL inesperada: ${u}`);
    }) as typeof fetch;

    const sleeps: number[] = [];
    const client = createNetlifyClient({
      token: "tok",
      fetchImpl,
      baseUrl: "https://api.test/v1",
      pollIntervalMs: 10,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    const deploy = await client.deployDirectory({ siteId: "site_1", directory: dir, draft: false, title: "demo" });
    expect(deploy).toMatchObject({ deployId: "dep_1", state: "ready", deployUrl: "https://demo.netlify.app" });
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toContain("/files/index.html");
    expect(sleeps).toHaveLength(2);

    const manifest = JSON.parse(String(calls.find((call) => call.url.endsWith("/deploys"))?.init?.body)).files;
    expect(manifest["/index.html"]).toBe(htmlHash);
    expect(manifest["/_astro/app.css"]).toBe(cssHash);
  });

  it("configura domínio próprio e consulta SSL", async () => {
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (String(url).endsWith("/sites/site_1") && init?.method === "PUT") {
        return new Response(
          JSON.stringify({ id: "site_1", name: "demo", url: "https://demo.netlify.app", custom_domain: "cliente.com.br" }),
          { status: 200 },
        );
      }
      if (String(url).endsWith("/sites/site_1/ssl")) {
        return new Response(JSON.stringify({ state: "issued", url: "https://cliente.com.br" }), { status: 200 });
      }
      throw new Error("URL inesperada");
    }) as typeof fetch;

    const client = createNetlifyClient({ token: "tok", fetchImpl, baseUrl: "https://api.test/v1" });
    const site = await client.setCustomDomain("site_1", "cliente.com.br");
    expect(site.customDomain).toBe("cliente.com.br");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ custom_domain: "cliente.com.br" });
    expect(await client.getSsl("site_1")).toEqual({ state: "issued", url: "https://cliente.com.br", valid: true });
  });

  it("faz rollback e consulta deploy", async () => {
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (String(url).includes("/restore")) {
        return new Response(JSON.stringify({ id: "dep_2", state: "ready", deploy_url: "https://x" }), { status: 200 });
      }
      if (String(url).endsWith("/deploys/dep_2")) {
        return new Response(JSON.stringify({ id: "dep_2", state: "ready", deploy_url: "https://x" }), { status: 200 });
      }
      throw new Error("URL inesperada");
    }) as typeof fetch;

    const client = createNetlifyClient({ token: "tok", fetchImpl, baseUrl: "https://api.test/v1" });
    const rollback = await client.rollback("site_1", "dep_2");
    expect(rollback.deployId).toBe("dep_2");
    expect((await client.getDeploy("dep_2")).state).toBe("ready");
  });
});

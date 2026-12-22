import pino from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApiServer } from "../../src/api/server.js";
import { loadEnv } from "../../src/config/env.js";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

const TOKEN = "test-token-1234567890";

describe("API local (Fastify inject)", () => {
  let ctx: TestServices;
  let app: Awaited<ReturnType<typeof buildApiServer>>;

  beforeEach(async () => {
    ctx = createTestServices();
    const env = loadEnv({ LUMINOR_INTERNAL_TOKEN: TOKEN } as NodeJS.ProcessEnv);
    app = await buildApiServer({ services: ctx.services, env, logger: pino({ level: "silent" }) });
  });

  afterEach(async () => {
    await app.close();
    ctx.close();
  });

  it("responde health sem autenticação", async () => {
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.ok).toBe(true);
    expect(body.automation.paused).toBe(false);
  });

  it("exige token nos endpoints internos", async () => {
    const denied = await app.inject({ method: "POST", url: "/internal/automation/pause", payload: {} });
    expect(denied.statusCode).toBe(401);

    const invalid = await app.inject({
      method: "POST",
      url: "/internal/automation/pause",
      headers: { "x-internal-token": "token-errado" },
      payload: {},
    });
    expect(invalid.statusCode).toBe(401);
  });

  it("pausa e retoma a automação com token válido", async () => {
    const pause = await app.inject({
      method: "POST",
      url: "/internal/automation/pause",
      headers: { "x-internal-token": TOKEN },
      payload: { reason: "teste" },
    });
    expect(pause.statusCode).toBe(200);
    expect(pause.json().paused).toBe(true);

    const status = await app.inject({
      method: "GET",
      url: "/internal/status",
      headers: { "x-internal-token": TOKEN },
    });
    expect(status.statusCode).toBe(200);
    expect(status.json().automation.paused).toBe(true);

    const resume = await app.inject({
      method: "POST",
      url: "/internal/automation/resume",
      headers: { "x-internal-token": TOKEN },
    });
    expect(resume.statusCode).toBe(200);
    expect(resume.json().paused).toBe(false);
  });

  it("nega endpoints internos quando o token não está configurado", async () => {
    const env = loadEnv({} as NodeJS.ProcessEnv);
    const bare = await buildApiServer({ services: ctx.services, env, logger: pino({ level: "silent" }) });
    const response = await bare.inject({ method: "GET", url: "/internal/status" });
    expect(response.statusCode).toBe(503);
    await bare.close();
  });
});

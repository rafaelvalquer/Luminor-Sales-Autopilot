import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { ExternalServiceError, ValidationError } from "../../core/errors.js";
import type {
  DeployDirectoryInput,
  DeployResult,
  DeployStatus,
  HostedSite,
  HostingProvider,
  SslStatus,
} from "./hosting.js";

/**
 * Cliente da API do Netlify (https://api.netlify.com/api/v1).
 * Deploy por digest: manifesto sha1 → upload apenas do que o Netlify pedir → polling.
 */

interface NetlifySitePayload {
  id: string;
  name: string;
  url: string;
  admin_url?: string;
  ssl_url?: string;
  custom_domain?: string | null;
}

interface NetlifyDeployPayload {
  id: string;
  deploy_url?: string;
  url?: string;
  state?: string;
  required?: string[];
  error_message?: string | null;
  created_at?: string;
}

export interface NetlifyClientOptions {
  token?: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  pollIntervalMs?: number;
  maxPollAttempts?: number;
  sleep?: (ms: number) => Promise<void>;
  requestTimeoutMs?: number;
}

function walkFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(full));
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

function mapSite(payload: NetlifySitePayload): HostedSite {
  return {
    siteId: payload.id,
    name: payload.name,
    url: payload.url,
    ...(payload.admin_url ? { adminUrl: payload.admin_url } : {}),
    ...(payload.ssl_url ? { sslUrl: payload.ssl_url } : {}),
    customDomain: payload.custom_domain ?? null,
  };
}

export function createNetlifyClient(options: NetlifyClientOptions = {}): HostingProvider {
  const fetchImpl = options.fetchImpl ?? fetch;
  const baseUrl = options.baseUrl ?? "https://api.netlify.com/api/v1";
  const pollIntervalMs = options.pollIntervalMs ?? 2_000;
  const maxPollAttempts = options.maxPollAttempts ?? 60;
  const requestTimeoutMs = options.requestTimeoutMs ?? 30_000;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolvePromise) => setTimeout(resolvePromise, ms)));

  function requireToken(): string {
    if (!options.token) {
      throw new ExternalServiceError(
        "netlify",
        "NETLIFY_AUTH_TOKEN não configurado. Rode scripts/netlify-login.ps1 ou defina o token no .env local.",
      );
    }
    return options.token;
  }

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetchImpl(`${baseUrl}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${requireToken()}`,
        accept: "application/json",
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new ExternalServiceError("netlify", `HTTP ${response.status} em ${path}: ${body.slice(0, 300)}`);
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  return {
    id: "netlify",

    async createSite(input) {
      const payload = await request<NetlifySitePayload>("/sites", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: input.name }),
      });
      return mapSite(payload);
    },

    async getSite(siteId) {
      return mapSite(await request<NetlifySitePayload>(`/sites/${encodeURIComponent(siteId)}`));
    },

    async listSites() {
      const payload = await request<NetlifySitePayload[]>("/sites");
      return payload.map(mapSite);
    },

    async deployDirectory(input: DeployDirectoryInput): Promise<DeployResult> {
      if (!statSync(input.directory).isDirectory()) {
        throw new ValidationError(`Diretório de deploy inválido: ${input.directory}`);
      }
      const files = walkFiles(input.directory);
      if (files.length === 0) throw new ValidationError("Diretório de deploy vazio.");

      const manifest: Record<string, string> = {};
      const pathsByHash = new Map<string, string[]>();
      for (const file of files) {
        const path = `/${relative(input.directory, file).replaceAll("\\", "/")}`;
        const hash = createHash("sha1").update(readFileSync(file)).digest("hex");
        manifest[path] = hash;
        pathsByHash.set(hash, [...(pathsByHash.get(hash) ?? []), path]);
      }

      const deploy = await request<NetlifyDeployPayload>(`/sites/${encodeURIComponent(input.siteId)}/deploys`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          files: manifest,
          draft: input.draft,
          ...(input.title ? { title: input.title } : {}),
        }),
      });

      const required = new Set(deploy.required ?? []);
      for (const [hash, paths] of pathsByHash) {
        if (!required.has(hash)) continue;
        for (const path of paths) {
          const upload = await fetchImpl(
            `${baseUrl}/deploys/${encodeURIComponent(deploy.id)}/files${path}`,
            {
              method: "PUT",
              headers: {
                authorization: `Bearer ${requireToken()}`,
                "content-type": "application/octet-stream",
              },
              body: readFileSync(join(input.directory, path)),
              signal: AbortSignal.timeout(requestTimeoutMs),
            },
          );
          if (!upload.ok) {
            throw new ExternalServiceError("netlify", `Falha ao enviar ${path}: HTTP ${upload.status}`);
          }
        }
      }

      let current = deploy;
      let state = deploy.state ?? "unknown";
      for (let attempt = 0; attempt < maxPollAttempts && state !== "ready" && state !== "error"; attempt += 1) {
        await sleep(pollIntervalMs);
        current = await request<NetlifyDeployPayload>(`/deploys/${encodeURIComponent(deploy.id)}`);
        state = current.state ?? "unknown";
      }
      if (state === "error") {
        throw new ExternalServiceError("netlify", current.error_message ?? "Deploy falhou no Netlify.");
      }
      return {
        siteId: input.siteId,
        deployId: current.id,
        deployUrl: current.deploy_url ?? current.url ?? "",
        state,
      };
    },

    async getDeploy(deployId): Promise<DeployStatus> {
      const payload = await request<NetlifyDeployPayload>(`/deploys/${encodeURIComponent(deployId)}`);
      return {
        deployId: payload.id,
        state: payload.state ?? "unknown",
        deployUrl: payload.deploy_url ?? payload.url ?? "",
        errorMessage: payload.error_message ?? null,
        ...(payload.created_at ? { createdAt: payload.created_at } : {}),
      };
    },

    async rollback(siteId, deployId) {
      const payload = await request<NetlifyDeployPayload>(
        `/sites/${encodeURIComponent(siteId)}/deploys/${encodeURIComponent(deployId)}/restore`,
        { method: "POST" },
      );
      return {
        siteId,
        deployId: payload.id ?? deployId,
        deployUrl: payload.deploy_url ?? payload.url ?? "",
        state: payload.state ?? "restored",
      };
    },

    async setCustomDomain(siteId, domain) {
      const payload = await request<NetlifySitePayload>(`/sites/${encodeURIComponent(siteId)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ custom_domain: domain }),
      });
      return mapSite(payload);
    },

    async getSsl(siteId): Promise<SslStatus> {
      const raw = await request<unknown>(`/sites/${encodeURIComponent(siteId)}/ssl`);
      const cert = (Array.isArray(raw) ? raw[0] : raw) as { state?: string; url?: string; domains?: string[] } | undefined;
      const state = cert?.state ?? "unknown";
      return { state, ...(cert?.url ? { url: cert.url } : {}), valid: state === "issued" };
    },
  };
}

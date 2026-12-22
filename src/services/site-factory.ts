import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { and, desc, eq, type SQL } from "drizzle-orm";
import { BusinessRuleError, NotFoundError, ValidationError } from "../core/errors.js";
import { ID_PREFIX, newId } from "../core/ids.js";
import { getLayoutFamily, suggestLayoutFamily } from "../domain/layout-families.js";
import { isCodexAccessible } from "../domain/contact-classification.js";
import { siteContentSchema, validateSiteContent, type SiteContent } from "../domain/site-content.js";
import { domains, leads, messages, siteBuilds, sites } from "../db/schema.js";
import { recordAudit, recordEvent } from "./audit.js";
import { acquireFileLock } from "./build-lock.js";
import type { BrandIntelligenceService } from "./brand-intelligence.js";
import type { ServiceContext } from "./context.js";

export type SiteRow = typeof sites.$inferSelect;
export type SiteBuildRow = typeof siteBuilds.$inferSelect;

export const SITE_ENVIRONMENTS = ["demo", "staging", "production"] as const;
export type SiteEnvironment = (typeof SITE_ENVIRONMENTS)[number];

export interface SiteFactoryConfig {
  /** Pasta da aplicação Astro compartilhada. */
  factoryDir: string;
  /** Dados e lock por build. */
  workDir: string;
  /** Artefatos imutáveis por site/ambiente/versão. */
  outputDir: string;
  /** Raízes permitidas para copiar imagens (evita leitura arbitrária de disco). */
  assetRoots: string[];
  buildTimeoutMs?: number;
}

export interface BuildCommandInput {
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
  timeoutMs: number;
}

export interface BuildCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export type BuildCommandRunner = (input: BuildCommandInput) => Promise<BuildCommandResult>;

export function createNodeBuildRunner(): BuildCommandRunner {
  return (input) =>
    new Promise((resolvePromise) => {
      execFile(
        input.command,
        input.args,
        {
          cwd: input.cwd,
          env: { ...process.env, ...input.env },
          timeout: input.timeoutMs,
          maxBuffer: 16 * 1024 * 1024,
          windowsHide: true,
        },
        (error, stdout, stderr) => {
          let exitCode = 0;
          if (error) {
            const code = (error as { code?: unknown }).code;
            exitCode = typeof code === "number" ? code : 1;
          }
          resolvePromise({ exitCode, stdout: String(stdout), stderr: String(stderr) });
        },
      );
    });
}

export interface BuildQualityReport {
  ok: boolean;
  environment: SiteEnvironment;
  checkedHtmlFiles: number;
  brokenReferences: string[];
  invalidRobots: string[];
  missingCanonical: string[];
  missingEnvironmentMarker: string[];
  missingSeoFiles: string[];
  secretFindings: string[];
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

function sha1(value: string | Buffer): string {
  return createHash("sha1").update(value).digest("hex");
}

/** Manifesto imutável de todos os arquivos do artefato. */
export function computeArtifactManifest(dir: string): Record<string, string> {
  const manifest: Record<string, string> = {};
  for (const file of walkFiles(dir)) {
    manifest[`/${relative(dir, file).replaceAll("\\", "/")}`] = sha1(readFileSync(file));
  }
  return manifest;
}

const SECRET_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: "openai_key", pattern: /sk-[A-Za-z0-9]{20,}/ },
  { label: "github_token", pattern: /ghp_[A-Za-z0-9]{20,}/ },
  { label: "google_key", pattern: /AIza[0-9A-Za-z_-]{30,}/ },
  { label: "slack_token", pattern: /xox[bp]-[A-Za-z0-9-]{10,}/ },
  { label: "private_key", pattern: /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/ },
];

/**
 * Validação pós-build por ambiente:
 * - demo/staging: noindex obrigatório;
 * - production: sem noindex, canonical obrigatório, robots.txt e sitemap.xml presentes;
 * - sempre: marcador de ambiente, links internos e varredura de segredos.
 */
export function auditBuildOutput(
  outputDir: string,
  options: { environment: SiteEnvironment },
): BuildQualityReport {
  const empty: BuildQualityReport = {
    ok: false,
    environment: options.environment,
    checkedHtmlFiles: 0,
    brokenReferences: ["diretório de saída inexistente"],
    invalidRobots: [],
    missingCanonical: [],
    missingEnvironmentMarker: [],
    missingSeoFiles: [],
    secretFindings: [],
  };
  if (!existsSync(outputDir)) return empty;

  const htmlFiles = walkFiles(outputDir).filter((file) => file.endsWith(".html"));
  const brokenReferences = new Set<string>();
  const invalidRobots = new Set<string>();
  const missingCanonical = new Set<string>();
  const missingEnvironmentMarker = new Set<string>();
  const secretFindings = new Set<string>();
  const isProduction = options.environment === "production";

  for (const file of htmlFiles) {
    const html = readFileSync(file, "utf8");
    const rel = relative(outputDir, file);

    const envMarker = /<meta[^>]+name="luminor-environment"[^>]+content="([^"]+)"/i.exec(html)?.[1];
    if (envMarker !== options.environment) missingEnvironmentMarker.add(rel);

    const hasNoindex = /name="robots"[^>]*noindex/i.test(html);
    if (isProduction) {
      if (hasNoindex) invalidRobots.add(rel);
      if (!/<link[^>]+rel="canonical"/i.test(html)) missingCanonical.add(rel);
    } else if (!hasNoindex) {
      invalidRobots.add(rel);
    }

    for (const match of html.matchAll(/(?:href|src)="(\/[^"]*)"/g)) {
      const ref = match[1]!;
      if (ref.startsWith("//")) continue;
      const clean = ref.split("#")[0]!.split("?")[0]!;
      if (!clean || clean === "/") {
        if (!existsSync(join(outputDir, "index.html"))) brokenReferences.add(`${ref} em ${rel}`);
        continue;
      }
      const target = join(outputDir, clean);
      if (!existsSync(target) && !existsSync(`${target}.html`) && !existsSync(join(target, "index.html"))) {
        brokenReferences.add(`${ref} em ${rel}`);
      }
    }

    for (const { label, pattern } of SECRET_PATTERNS) {
      if (pattern.test(html)) secretFindings.add(label);
    }
  }

  const missingSeoFiles = isProduction
    ? ["robots.txt", "sitemap.xml"].filter((file) => !existsSync(join(outputDir, file)))
    : [];

  return {
    ok:
      brokenReferences.size === 0 &&
      invalidRobots.size === 0 &&
      missingCanonical.size === 0 &&
      missingEnvironmentMarker.size === 0 &&
      missingSeoFiles.length === 0 &&
      secretFindings.size === 0,
    environment: options.environment,
    checkedHtmlFiles: htmlFiles.length,
    brokenReferences: [...brokenReferences],
    invalidRobots: [...invalidRobots],
    missingCanonical: [...missingCanonical],
    missingEnvironmentMarker: [...missingEnvironmentMarker],
    missingSeoFiles,
    secretFindings: [...secretFindings],
  };
}

export interface CreateSiteInput {
  leadId: string;
  name?: string;
  templateFamily?: string;
  content: unknown;
  dealId?: string;
  /** comercial (padrão), projeto de cliente ou finalidade alternativa autorizada. */
  purpose?: SitePurpose;
}

export type SitePurpose = "commercial_demo" | "client_project" | "authorized_other";

export interface GenerateSiteOptions {
  environment?: SiteEnvironment;
}

export interface SiteFactoryOptions {
  brand: BrandIntelligenceService;
  config: SiteFactoryConfig;
  runner?: BuildCommandRunner;
  /** Portão opcional: bloqueia desenvolvimento antes de WhatsApp validado + autorização. */
  assertCanCreate?: (leadId: string) => void;
}

export function createSiteFactoryService(ctx: ServiceContext, deps: SiteFactoryOptions) {
  const config = deps.config;
  const runner = deps.runner ?? createNodeBuildRunner();
  // Serializa builds DESTE processo; o lock de arquivo cobre MCP + API + worker.
  let buildChain: Promise<unknown> = Promise.resolve();

  function get(siteId: string): SiteRow {
    const row = ctx.db.select().from(sites).where(eq(sites.id, siteId)).get();
    if (!row) throw new NotFoundError("site", siteId);
    return row;
  }

  function getBuild(buildId: string): SiteBuildRow {
    const row = ctx.db.select().from(siteBuilds).where(eq(siteBuilds.id, buildId)).get();
    if (!row) throw new NotFoundError("build de site", buildId);
    return row;
  }

  function getLatestBuild(siteId: string, environment: SiteEnvironment): SiteBuildRow | null {
    return (
      ctx.db
        .select()
        .from(siteBuilds)
        .where(and(eq(siteBuilds.siteId, siteId), eq(siteBuilds.environment, environment)))
        .orderBy(desc(siteBuilds.createdAt))
        .limit(1)
        .get() ?? null
    );
  }

  /**
   * Não desenvolve site comercial para quem não tem canal viável e autorização.
   * Evita dezenas de demonstrações desperdiçadas (ex.: empresa sem WhatsApp).
   */
  function assertCommercialReadiness(leadId: string, purpose: SitePurpose): void {
    const lead = ctx.db.select().from(leads).where(eq(leads.id, leadId)).get();
    if (!lead) throw new NotFoundError("lead", leadId);
    if (lead.doNotContact) {
      throw new BusinessRuleError("Lead marcado do_not_contact: desenvolvimento de site bloqueado.", { leadId });
    }
    if (!isCodexAccessible(lead.classification, lead.codexAccessBlocked)) {
      throw new BusinessRuleError("Contato pessoal, não classificado ou bloqueado: site comercial bloqueado.", {
        leadId,
        classification: lead.classification,
      });
    }
    if (purpose === "authorized_other") {
      if (!lead.contactAuthorized) {
        throw new BusinessRuleError("Finalidade alternativa exige autorização de contato registrada.", { leadId });
      }
      return;
    }
    const inbound = ctx.db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.leadId, leadId), eq(messages.direction, "inbound")))
      .limit(1)
      .get();
    const channelReady = lead.whatsappStatus === "available" || Boolean(inbound);
    if (!channelReady) {
      throw new BusinessRuleError(
        "Valide o WhatsApp comercial antes de desenvolver o site. Número sem canal viável não recebe demonstração completa.",
        { leadId, whatsappStatus: lead.whatsappStatus, phone: lead.phoneE164 ? "presente" : "ausente" },
      );
    }
    if (!lead.contactAuthorized) {
      throw new BusinessRuleError("Registre a autorização de contato antes de desenvolver o site.", { leadId });
    }
  }

  function parseContent(row: SiteRow): SiteContent {
    return siteContentSchema.parse(JSON.parse(row.contentJson));
  }

  function validateContentOrThrow(raw: unknown): SiteContent {
    const parsed = siteContentSchema.safeParse(raw);
    if (!parsed.success) throw new ValidationError("conteúdo do site inválido", parsed.error.issues);
    const validation = validateSiteContent(parsed.data);
    if (!validation.ok) throw new ValidationError("conteúdo do site inconsistente", validation.errors);
    return parsed.data;
  }

  function copyAsset(sourcePath: string, targetDir: string): string {
    const absolute = resolve(sourcePath);
    const allowed = config.assetRoots.some((root) => {
      const rel = relative(resolve(root), absolute);
      return rel.length > 0 && !rel.startsWith("..") && !isAbsolute(rel);
    });
    if (!allowed) throw new ValidationError(`Asset fora das raízes permitidas: ${sourcePath}`);
    if (!existsSync(absolute) || !statSync(absolute).isFile()) {
      throw new ValidationError(`Asset inexistente: ${sourcePath}`);
    }
    const filename = `${sha1(absolute).slice(0, 8)}-${basename(absolute).replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    copyFileSync(absolute, join(targetDir, filename));
    return filename;
  }

  function recordFailure(
    buildId: string,
    siteId: string,
    message: string,
    status: "failed" | "quality_failed",
    extra: { qualityJson?: string; manifestJson?: string } = {},
  ): void {
    const now = ctx.clock();
    ctx.db
      .update(siteBuilds)
      .set({
        status,
        error: message.slice(0, 4_000),
        finishedAt: now,
        ...(extra.qualityJson ? { qualityJson: extra.qualityJson } : {}),
        ...(extra.manifestJson ? { manifestJson: extra.manifestJson } : {}),
      })
      .where(eq(siteBuilds.id, buildId))
      .run();
    ctx.db
      .update(sites)
      .set({ buildStatus: status, lastBuildAt: now, lastBuildError: message.slice(0, 4_000), updatedAt: now })
      .where(eq(sites.id, siteId))
      .run();
  }

  async function buildInternal(siteId: string, options: GenerateSiteOptions) {
    const environment: SiteEnvironment = options.environment ?? "demo";
    if (!SITE_ENVIRONMENTS.includes(environment)) {
      throw new ValidationError(`Ambiente inválido: ${String(environment)}`);
    }

    const site = get(siteId);
    if (environment === "demo") assertCommercialReadiness(site.leadId, "commercial_demo");
    const brandView = deps.brand.requireValidated(site.leadId);
    const content = parseContent(site);
    const family = getLayoutFamily(site.templateFamily ?? "servicos_gerais");
    const contentHash = sha1(JSON.stringify(content));
    const brandHash = sha1(JSON.stringify(brandView.profile));

    // Idempotência: mesmo conteúdo + marca + ambiente reutiliza artefato aprovado.
    const reusable = ctx.db
      .select()
      .from(siteBuilds)
      .where(
        and(
          eq(siteBuilds.siteId, siteId),
          eq(siteBuilds.environment, environment),
          eq(siteBuilds.contentHash, contentHash),
          eq(siteBuilds.brandHash, brandHash),
          eq(siteBuilds.status, "built"),
        ),
      )
      .orderBy(desc(siteBuilds.createdAt))
      .limit(1)
      .get();
    if (reusable?.outputPath && existsSync(reusable.outputPath)) {
      const now = ctx.clock();
      ctx.db
        .update(sites)
        .set({ buildStatus: "built", outputPath: reusable.outputPath, lastBuildAt: now, lastBuildError: null, updatedAt: now })
        .where(eq(sites.id, siteId))
        .run();
      return {
        build: reusable,
        site: get(siteId),
        outputPath: reusable.outputPath,
        quality: JSON.parse(reusable.qualityJson) as BuildQualityReport,
        reused: true,
      };
    }

    let canonicalUrl: string | null = null;
    if (environment === "production") {
      const domain = ctx.db.select().from(domains).where(eq(domains.leadId, site.leadId)).get();
      if (!domain) {
        throw new BusinessRuleError("Produção exige domínio registrado para o lead.", { leadId: site.leadId });
      }
      canonicalUrl = `https://${domain.fqdn}`;
    }

    const now = ctx.clock();
    const buildId = newId(ID_PREFIX.build);
    const shortHash = sha1(`${contentHash}:${brandHash}`).slice(0, 8);
    const artifactDir = join(
      config.outputDir,
      siteId,
      environment,
      `v${site.version}-${shortHash}-${buildId.slice(-6)}`,
    );
    const workDir = join(config.workDir, buildId);
    const publicDir = join(workDir, "public");
    const mediaDir = join(publicDir, "media");
    mkdirSync(mediaDir, { recursive: true });

    ctx.db
      .insert(siteBuilds)
      .values({
        id: buildId,
        siteId,
        environment,
        version: site.version,
        contentHash,
        brandHash,
        status: "building",
        outputPath: artifactDir,
        manifestJson: "{}",
        qualityJson: "{}",
        error: null,
        createdAt: now,
        finishedAt: null,
      })
      .run();

    try {
      const logo = brandView.profile.logoPath
        ? `/media/${copyAsset(brandView.profile.logoPath, mediaDir)}`
        : null;
      const gallery = content.gallery.map((item) => ({
        src: `/media/${copyAsset(item.path, mediaDir)}`,
        alt: item.alt,
      }));

      const data = {
        siteId: site.id,
        buildId,
        environment,
        demo: environment === "demo",
        noindex: environment !== "production",
        canonicalUrl,
        brand: brandView.profile,
        content,
        layout: {
          family: family.id,
          heroVariant: family.heroVariant,
          sections: family.sections,
          cardStyle: family.cardStyle,
          accentUsage: family.accentUsage,
          variants: family.variants,
        },
        media: { logo, gallery },
      };
      writeFileSync(join(workDir, "site.json"), JSON.stringify(data, null, 2), "utf8");

      const astroBin = join(config.factoryDir, "node_modules", "astro", "astro.js");
      const lock = await acquireFileLock(join(config.workDir, ".build.lock"), {
        timeoutMs: config.buildTimeoutMs ?? 180_000,
      });
      let result: BuildCommandResult;
      try {
        mkdirSync(artifactDir, { recursive: true });
        result = await runner({
          command: process.execPath,
          args: [astroBin, "build"],
          cwd: config.factoryDir,
          env: {
            SITE_DATA: join(workDir, "site.json"),
            SITE_OUT: artifactDir,
            SITE_PUBLIC: publicDir,
            SITE_ENVIRONMENT: environment,
          },
          timeoutMs: config.buildTimeoutMs ?? 180_000,
        });
      } finally {
        lock.release();
      }

      if (result.exitCode !== 0) {
        const log = `${result.stderr}\n${result.stdout}`.trim().slice(-4_000);
        recordFailure(buildId, siteId, `Build falhou (exit ${result.exitCode}): ${log}`, "failed");
        throw new BusinessRuleError(`Build do site falhou (exit ${result.exitCode}).`, { log, buildId });
      }

      const quality = auditBuildOutput(artifactDir, { environment });
      const manifest = computeArtifactManifest(artifactDir);
      if (!quality.ok) {
        recordFailure(buildId, siteId, "Site reprovado na validação de qualidade.", "quality_failed", {
          qualityJson: JSON.stringify(quality),
          manifestJson: JSON.stringify(manifest),
        });
        throw new BusinessRuleError("Site reprovado na validação de qualidade.", quality);
      }

      const finishedAt = ctx.clock();
      ctx.db
        .update(siteBuilds)
        .set({
          status: "built",
          manifestJson: JSON.stringify(manifest),
          qualityJson: JSON.stringify(quality),
          error: null,
          finishedAt,
        })
        .where(eq(siteBuilds.id, buildId))
        .run();
      ctx.db
        .update(sites)
        .set({ buildStatus: "built", outputPath: artifactDir, lastBuildAt: finishedAt, lastBuildError: null, updatedAt: finishedAt })
        .where(eq(sites.id, siteId))
        .run();

      recordAudit(ctx, {
        actor: "codex",
        action: "site.built",
        entityType: "site",
        entityId: siteId,
        detail: { buildId, environment, outputPath: artifactDir, files: Object.keys(manifest).length },
      });
      recordEvent(ctx, {
        type: "site.built",
        entityType: "site",
        entityId: siteId,
        payload: { buildId, environment, outputPath: artifactDir },
      });

      return { build: getBuild(buildId), site: get(siteId), outputPath: artifactDir, quality, reused: false };
    } catch (error) {
      const row = ctx.db.select().from(siteBuilds).where(eq(siteBuilds.id, buildId)).get();
      if (row?.status === "building") {
        recordFailure(
          buildId,
          siteId,
          error instanceof Error ? error.message : String(error),
          "failed",
        );
      }
      throw error;
    } finally {
      // Limpeza controlada: mídia temporária pública não pode vazar entre clientes.
      rmSync(publicDir, { recursive: true, force: true });
    }
  }

  return {
    get,
    getBuild,
    getLatestBuild,

    getContent(siteId: string): SiteContent {
      return parseContent(get(siteId));
    },

    updateDeployment(
      siteId: string,
      patch: {
        netlifySiteId?: string;
        deployStatus?: string;
        previewUrl?: string;
        stagingUrl?: string;
        productionUrl?: string;
        indexable?: boolean;
      },
    ): SiteRow {
      get(siteId);
      ctx.db
        .update(sites)
        .set({ ...patch, updatedAt: ctx.clock() })
        .where(eq(sites.id, siteId))
        .run();
      return get(siteId);
    },

    create(input: CreateSiteInput): SiteRow {
      const lead = ctx.db.select().from(leads).where(eq(leads.id, input.leadId)).get();
      if (!lead) throw new NotFoundError("lead", input.leadId);
      assertCommercialReadiness(input.leadId, input.purpose ?? "commercial_demo");
      deps.assertCanCreate?.(input.leadId);
      const brand = deps.brand.requireValidated(input.leadId);
      const content = validateContentOrThrow(input.content);
      const family = input.templateFamily
        ? getLayoutFamily(input.templateFamily)
        : suggestLayoutFamily(brand.profile.segment.value);

      const now = ctx.clock();
      const id = newId(ID_PREFIX.site);
      ctx.db
        .insert(sites)
        .values({
          id,
          leadId: input.leadId,
          dealId: input.dealId ?? null,
          name: input.name ?? `${lead.companyName} - site`,
          templateFamily: family.id,
          brandProfileJson: JSON.stringify(brand.profile),
          contentJson: JSON.stringify(content),
          version: 1,
          outputPath: null,
          buildStatus: "pending",
          lastBuildAt: null,
          lastBuildError: null,
          deployStatus: "none",
          netlifySiteId: null,
          previewUrl: null,
          stagingUrl: null,
          productionUrl: null,
          indexable: false,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      recordAudit(ctx, {
        actor: "codex",
        action: "site.created",
        entityType: "site",
        entityId: id,
        detail: { leadId: input.leadId, family: family.id },
      });
      return get(id);
    },

    /** Alteração solicitada pelo cliente: nova versão do conteúdo, builds anteriores preservados. */
    updateContent(siteId: string, content: unknown, note?: string): SiteRow {
      const site = get(siteId);
      const parsed = validateContentOrThrow(content);
      const now = ctx.clock();
      ctx.db
        .update(sites)
        .set({
          contentJson: JSON.stringify(parsed),
          version: site.version + 1,
          buildStatus: "pending",
          updatedAt: now,
        })
        .where(eq(sites.id, siteId))
        .run();
      recordAudit(ctx, {
        actor: "codex",
        action: "site.content_updated",
        entityType: "site",
        entityId: siteId,
        detail: { version: site.version + 1, note: note ?? null },
      });
      return get(siteId);
    },

    /** Gera build imutável do ambiente (padrão demo). Serializado por processo + lock de arquivo. */
    generate(siteId: string, options: GenerateSiteOptions = {}) {
      const run = buildChain.then(() => buildInternal(siteId, options));
      buildChain = run.catch(() => undefined);
      return run;
    },

    listBuilds(filter: { siteId?: string; environment?: SiteEnvironment; status?: string; limit?: number } = {}): SiteBuildRow[] {
      const conditions: SQL[] = [];
      if (filter.siteId) conditions.push(eq(siteBuilds.siteId, filter.siteId));
      if (filter.environment) conditions.push(eq(siteBuilds.environment, filter.environment));
      if (filter.status) conditions.push(eq(siteBuilds.status, filter.status));
      const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
      const query = ctx.db.select().from(siteBuilds);
      const withWhere = conditions.length > 0 ? query.where(and(...conditions)) : query;
      return withWhere.orderBy(desc(siteBuilds.createdAt)).limit(limit).all();
    },

    list(filter: { leadId?: string; buildStatus?: string; limit?: number } = {}): SiteRow[] {
      const conditions: SQL[] = [];
      if (filter.leadId) conditions.push(eq(sites.leadId, filter.leadId));
      if (filter.buildStatus) conditions.push(eq(sites.buildStatus, filter.buildStatus));
      const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
      const query = ctx.db.select().from(sites);
      const withWhere = conditions.length > 0 ? query.where(and(...conditions)) : query;
      return withWhere.orderBy(desc(sites.updatedAt)).limit(limit).all();
    },
  };
}

export type SiteFactoryService = ReturnType<typeof createSiteFactoryService>;

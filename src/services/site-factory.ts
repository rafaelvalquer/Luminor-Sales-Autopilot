import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { and, desc, eq, type SQL } from "drizzle-orm";
import { BusinessRuleError, NotFoundError, ValidationError } from "../core/errors.js";
import { ID_PREFIX, newId } from "../core/ids.js";
import { getLayoutFamily, suggestLayoutFamily } from "../domain/layout-families.js";
import { siteContentSchema, validateSiteContent, type SiteContent } from "../domain/site-content.js";
import { leads, sites } from "../db/schema.js";
import { recordAudit, recordEvent } from "./audit.js";
import type { BrandIntelligenceService } from "./brand-intelligence.js";
import type { ServiceContext } from "./context.js";

export type SiteRow = typeof sites.$inferSelect;

export interface SiteFactoryConfig {
  /** Pasta da aplicação Astro compartilhada. */
  factoryDir: string;
  /** Dados por site (JSON de build). */
  workDir: string;
  /** Saída dos builds. */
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
  checkedHtmlFiles: number;
  brokenReferences: string[];
  missingNoindex: string[];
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

const SECRET_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: "openai_key", pattern: /sk-[A-Za-z0-9]{20,}/ },
  { label: "github_token", pattern: /ghp_[A-Za-z0-9]{20,}/ },
  { label: "google_key", pattern: /AIza[0-9A-Za-z_-]{30,}/ },
  { label: "slack_token", pattern: /xox[bp]-[A-Za-z0-9-]{10,}/ },
  { label: "private_key", pattern: /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/ },
];

/** Validação pós-build: links internos, noindex de demonstração e vazamento de segredos. */
export function auditBuildOutput(outputDir: string, options: { requireNoindex?: boolean } = {}): BuildQualityReport {
  if (!existsSync(outputDir)) {
    return { ok: false, checkedHtmlFiles: 0, brokenReferences: ["diretório de saída inexistente"], missingNoindex: [], secretFindings: [] };
  }
  const htmlFiles = walkFiles(outputDir).filter((file) => file.endsWith(".html"));
  const brokenReferences = new Set<string>();
  const missingNoindex = new Set<string>();
  const secretFindings = new Set<string>();

  for (const file of htmlFiles) {
    const html = readFileSync(file, "utf8");
    if (options.requireNoindex && !/name="robots"[^>]*noindex/i.test(html)) {
      missingNoindex.add(relative(outputDir, file));
    }
    for (const match of html.matchAll(/(?:href|src)="(\/[^"]*)"/g)) {
      const ref = match[1]!;
      if (ref.startsWith("//")) continue;
      const clean = ref.split("#")[0]!.split("?")[0]!;
      if (!clean || clean === "/") {
        if (!existsSync(join(outputDir, "index.html"))) brokenReferences.add(`${ref} em ${relative(outputDir, file)}`);
        continue;
      }
      const target = join(outputDir, clean);
      if (!existsSync(target) && !existsSync(`${target}.html`) && !existsSync(join(target, "index.html"))) {
        brokenReferences.add(`${ref} em ${relative(outputDir, file)}`);
      }
    }
    for (const { label, pattern } of SECRET_PATTERNS) {
      if (pattern.test(html)) secretFindings.add(label);
    }
  }

  return {
    ok: brokenReferences.size === 0 && missingNoindex.size === 0 && secretFindings.size === 0,
    checkedHtmlFiles: htmlFiles.length,
    brokenReferences: [...brokenReferences],
    missingNoindex: [...missingNoindex],
    secretFindings: [...secretFindings],
  };
}

export interface CreateSiteInput {
  leadId: string;
  name?: string;
  templateFamily?: string;
  content: unknown;
  dealId?: string;
}

export interface SiteFactoryOptions {
  brand: BrandIntelligenceService;
  config: SiteFactoryConfig;
  runner?: BuildCommandRunner;
}

export function createSiteFactoryService(ctx: ServiceContext, deps: SiteFactoryOptions) {
  const config = deps.config;
  const runner = deps.runner ?? createNodeBuildRunner();
  // Builds compartilham a mesma aplicação Astro: serializa para evitar corrida em public/.
  let buildChain: Promise<unknown> = Promise.resolve();

  function get(siteId: string): SiteRow {
    const row = ctx.db.select().from(sites).where(eq(sites.id, siteId)).get();
    if (!row) throw new NotFoundError("site", siteId);
    return row;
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
    const hash = createHash("sha1").update(absolute).digest("hex").slice(0, 8);
    const filename = `${hash}-${basename(absolute).replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    copyFileSync(absolute, join(targetDir, filename));
    return filename;
  }

  async function buildInternal(siteId: string) {
    const site = get(siteId);
    const brandView = deps.brand.requireValidated(site.leadId);
    const content = parseContent(site);
    const family = getLayoutFamily(site.templateFamily ?? "servicos_gerais");
    const now = ctx.clock();

    const workDir = join(config.workDir, site.id);
    mkdirSync(workDir, { recursive: true });
    const mediaDir = join(config.factoryDir, "public", "media", site.id);
    rmSync(mediaDir, { recursive: true, force: true });
    mkdirSync(mediaDir, { recursive: true });

    const logo = brandView.profile.logoPath
      ? `/media/${site.id}/${copyAsset(brandView.profile.logoPath, mediaDir)}`
      : null;
    const gallery = content.gallery.map((item) => ({
      src: `/media/${site.id}/${copyAsset(item.path, mediaDir)}`,
      alt: item.alt,
    }));

    const data = {
      siteId: site.id,
      demo: true,
      brand: brandView.profile,
      content,
      layout: {
        family: family.id,
        heroVariant: family.heroVariant,
        sections: family.sections,
        cardStyle: family.cardStyle,
        accentUsage: family.accentUsage,
      },
      media: { logo, gallery },
    };
    const dataPath = join(workDir, "site.json");
    writeFileSync(dataPath, JSON.stringify(data, null, 2), "utf8");

    const outDir = resolve(config.outputDir, site.id);
    const astroBin = join(config.factoryDir, "node_modules", "astro", "astro.js");
    const result = await runner({
      command: process.execPath,
      args: [astroBin, "build"],
      cwd: config.factoryDir,
      env: { SITE_DATA: dataPath, SITE_OUT: outDir },
      timeoutMs: config.buildTimeoutMs ?? 180_000,
    });

    if (result.exitCode !== 0) {
      const log = `${result.stderr}\n${result.stdout}`.trim().slice(-4_000);
      ctx.db
        .update(sites)
        .set({ buildStatus: "failed", lastBuildAt: now, lastBuildError: log, updatedAt: now })
        .where(eq(sites.id, site.id))
        .run();
      recordAudit(ctx, { actor: "system", action: "site.build_failed", entityType: "site", entityId: site.id, detail: { exitCode: result.exitCode } });
      throw new BusinessRuleError(`Build do site falhou (exit ${result.exitCode}).`, { log });
    }

    const quality = auditBuildOutput(outDir, { requireNoindex: true });
    if (!quality.ok) {
      ctx.db
        .update(sites)
        .set({
          buildStatus: "quality_failed",
          lastBuildAt: now,
          lastBuildError: JSON.stringify(quality).slice(0, 4_000),
          updatedAt: now,
        })
        .where(eq(sites.id, site.id))
        .run();
      recordAudit(ctx, { actor: "system", action: "site.quality_failed", entityType: "site", entityId: site.id, detail: quality });
      throw new BusinessRuleError("Site reprovado na validação de qualidade.", quality);
    }

    ctx.db
      .update(sites)
      .set({ buildStatus: "built", outputPath: outDir, lastBuildAt: now, lastBuildError: null, updatedAt: now })
      .where(eq(sites.id, site.id))
      .run();
    recordAudit(ctx, {
      actor: "codex",
      action: "site.built",
      entityType: "site",
      entityId: site.id,
      detail: { outputPath: outDir, checkedHtmlFiles: quality.checkedHtmlFiles },
    });
    recordEvent(ctx, { type: "site.built", entityType: "site", entityId: site.id, payload: { outputPath: outDir } });

    return {
      site: get(site.id),
      outputPath: outDir,
      quality,
      log: { stdout: result.stdout.slice(-2_000), stderr: result.stderr.slice(-2_000) },
    };
  }

  return {
    get,

    getContent(siteId: string): SiteContent {
      return parseContent(get(siteId));
    },

    /** Atualiza metadados de deploy/publicação (Netlify). */
    updateDeployment(
      siteId: string,
      patch: {
        netlifySiteId?: string;
        deployStatus?: string;
        previewUrl?: string;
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

    /** Alteração solicitada pelo cliente: nova versão do conteúdo, build pendente. */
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

    /** Gera o build Astro real do site (serializado por processo). */
    generate(siteId: string) {
      const run = buildChain.then(() => buildInternal(siteId));
      buildChain = run.catch(() => undefined);
      return run;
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

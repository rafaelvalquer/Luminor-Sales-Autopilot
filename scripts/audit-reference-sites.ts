/**
 * Audita os 10 sites de referência com Lighthouse (Chrome instalado).
 * Uso: npm run site:lighthouse
 * Saída: sites-out/reference/lighthouse/*.json + lighthouse-report.json
 * Meta: >= 90 em performance, acessibilidade, boas práticas e SEO.
 */
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import * as chromeLauncher from "chrome-launcher";
import lighthouse from "lighthouse";

interface ManifestEntry {
  family: string;
  label: string;
  outputPath: string;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

function startServer(root: string): Promise<{ port: number; close: () => Promise<void> }> {
  return new Promise((resolvePromise, reject) => {
    const server = createServer((request, response) => {
      const urlPath = decodeURIComponent((request.url ?? "/").split("?")[0]!);
      let filePath = normalize(join(root, urlPath));
      if (filePath !== root && !filePath.startsWith(root + sep)) {
        response.writeHead(403);
        response.end();
        return;
      }
      if (existsSync(filePath) && statSync(filePath).isDirectory()) filePath = join(filePath, "index.html");
      if (!existsSync(filePath)) {
        response.writeHead(404);
        response.end("not found");
        return;
      }
      response.writeHead(200, { "content-type": MIME[extname(filePath)] ?? "application/octet-stream" });
      createReadStream(filePath).pipe(response);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolvePromise({
        port,
        close: () =>
          new Promise<void>((done) => {
            // Chrome mantém conexões keep-alive; sem isso o close nunca retorna.
            server.closeAllConnections?.();
            server.close(() => done());
          }),
      });
    });
  });
}

const referenceDir = resolve(process.argv.find((arg) => arg.startsWith("--dir="))?.slice("--dir=".length) ?? "sites-out/reference");
const manifestPath = join(referenceDir, "manifest.json");
if (!existsSync(manifestPath)) {
  console.error(`Manifesto ausente em ${manifestPath}. Rode antes: npm run site:references`);
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as ManifestEntry[];
const familyArg = process.argv.find((arg) => arg.startsWith("--family="))?.split("=")[1];
const targets = familyArg ? manifest.filter((entry) => entry.family === familyArg) : manifest;
if (targets.length === 0) {
  console.error(`Nenhuma família encontrada: ${familyArg}. Disponíveis: ${manifest.map((e) => e.family).join(", ")}`);
  process.exit(1);
}
const reportDir = join(referenceDir, "lighthouse");
mkdirSync(reportDir, { recursive: true });

const chromePath = [
  process.env.WHATSAPP_CHROMIUM_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].find((candidate): candidate is string => Boolean(candidate) && existsSync(candidate));

const chrome = await chromeLauncher.launch({
  chromeFlags: ["--headless=new", "--no-sandbox"],
  ...(chromePath ? { chromePath } : {}),
});

const report: Array<{ family: string; scores: Record<string, number>; error?: string }> = [];
try {
  for (const entry of targets) {
    const { port, close } = await startServer(entry.outputPath);
    try {
      const result = await Promise.race([
        lighthouse(`http://127.0.0.1:${port}/`, {
          port: chrome.port,
          output: "json",
          logLevel: "error",
          onlyCategories: ["performance", "accessibility", "best-practices", "seo"],
        }),
        new Promise<never>((_, reject) => {
          const timer = setTimeout(() => reject(new Error(`Lighthouse timeout em ${entry.family}`)), 90_000);
          timer.unref();
        }),
      ]);
      if (!result) throw new Error("Lighthouse não retornou resultado.");
      const scores = Object.fromEntries(
        Object.entries(result.lhr.categories).map(([id, category]) => [id, Math.round((category.score ?? 0) * 100)]),
      );
      writeFileSync(join(reportDir, `${entry.family}.json`), String(result.report));
      report.push({ family: entry.family, scores });
      console.log(`[lh] ${entry.family} ${JSON.stringify(scores)}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      report.push({ family: entry.family, scores: {}, error: message });
      console.error(`[lh] ${entry.family} ERRO: ${message}`);
    } finally {
      await close();
    }
  }
} finally {
  await chrome.kill();
}

writeFileSync(join(referenceDir, "lighthouse-report.json"), JSON.stringify(report, null, 2));
const REQUIRED_CATEGORIES = ["performance", "accessibility", "best-practices"] as const;
const failed = report.filter(
  (entry) =>
    entry.error !== undefined ||
    REQUIRED_CATEGORIES.some((category) => (entry.scores[category] ?? 0) < 90),
);
console.log(`\n${report.length} sites auditados. ${failed.length} abaixo da meta 90 (performance/acessibilidade/boas práticas).`);
console.log("SEO de demonstração é noindex por regra comercial; deve ser validado no build de produção.");
console.log(`Relatório: ${join(referenceDir, "lighthouse-report.json")}`);
if (failed.length > 0) process.exitCode = 1;

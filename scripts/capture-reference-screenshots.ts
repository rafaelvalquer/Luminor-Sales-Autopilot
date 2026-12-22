/**
 * Captura screenshots desktop/mobile e verifica overflow horizontal em 360/768/1440
 * para os 10 sites de referência. Usa o Chrome instalado (sem baixar navegador).
 * Uso: npm run site:screenshots
 */
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { chromium } from "playwright";

interface ManifestEntry {
  family: string;
  label: string;
  siteId: string;
  buildId: string;
  outputPath: string;
}

interface SiteReport {
  family: string;
  label: string;
  screenshots: string[];
  overflow: Record<string, boolean>;
  consoleErrors: string[];
  images: Array<{ src: string | null; complete: boolean; naturalWidth: number; naturalHeight: number }>;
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

function startServer(root: string): Promise<{ port: number; close: () => Promise<void>; server: Server }> {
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
        server,
        port,
        close: () =>
          new Promise<void>((done) => {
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
const screenshotsDir = join(referenceDir, "screenshots");
mkdirSync(screenshotsDir, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });
const report: SiteReport[] = [];

try {
  for (const entry of manifest) {
    const { port, close } = await startServer(entry.outputPath);
    try {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      const consoleErrors: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") consoleErrors.push(message.text());
      });
      page.on("pageerror", (error) => consoleErrors.push(error.message));

      await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });

      // Força o carregamento das imagens lazy antes do screenshot full-page.
      await page.evaluate(`Array.from(document.images).forEach((img) => {
        img.loading = "eager";
        if (!img.complete) {
          const src = img.getAttribute("src");
          if (src) img.setAttribute("src", src);
        }
      })`);
      await page.waitForTimeout(800);

      // Percorre a página para disparar imagens lazy antes do screenshot full-page.
      await page.evaluate(`new Promise((done) => {
        let y = 0;
        const step = () => {
          window.scrollBy(0, 700);
          y += 700;
          if (y < document.body.scrollHeight) setTimeout(step, 25);
          else { window.scrollTo(0, 0); setTimeout(done, 250); }
        };
        step();
      })`);
      await page.waitForTimeout(250);

      const desktop = join(screenshotsDir, `${entry.family}-desktop.png`);
      await page.screenshot({ path: desktop, fullPage: true });

      const images = (await page.evaluate(`Array.from(document.images).map((img) => ({
        src: img.getAttribute("src"),
        complete: img.complete,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight
      }))`)) as SiteReport["images"];

      const overflow: Record<string, boolean> = {};
      for (const width of [360, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(120);
        overflow[String(width)] = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1,
        );
      }

      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(120);
      const mobile = join(screenshotsDir, `${entry.family}-mobile.png`);
      await page.screenshot({ path: mobile, fullPage: true });

      report.push({ family: entry.family, label: entry.label, screenshots: [desktop, mobile], overflow, consoleErrors, images });
      console.log(
        `[ok] ${entry.family} overflow=${JSON.stringify(overflow)} consoleErrors=${consoleErrors.length}`,
      );
      await context.close();
    } finally {
      await close();
    }
  }
} finally {
  await browser.close();
}

writeFileSync(join(referenceDir, "quality-report.json"), JSON.stringify(report, null, 2));
const failures = report.filter(
  (entry) => Object.values(entry.overflow).some(Boolean) || entry.consoleErrors.length > 0,
);
console.log(`\n${report.length} sites capturados. ${failures.length} com alertas.`);
console.log(`Relatório: ${join(referenceDir, "quality-report.json")}`);
if (failures.length > 0) process.exitCode = 1;

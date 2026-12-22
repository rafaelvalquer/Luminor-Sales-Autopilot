import type { APIRoute } from "astro";
import { loadSite } from "../lib/site";

export const GET: APIRoute = () => {
  const site = loadSite();
  const urls =
    site.environment === "production" && site.canonicalUrl
      ? [`${site.canonicalUrl}/`, `${site.canonicalUrl}/obrigado/`]
          .map((url) => `  <url><loc>${url}</loc></url>`)
          .join("\n")
      : "";
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8" } });
};

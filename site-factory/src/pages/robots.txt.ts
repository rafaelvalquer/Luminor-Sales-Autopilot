import type { APIRoute } from "astro";
import { loadSite } from "../lib/site";

export const GET: APIRoute = () => {
  const site = loadSite();
  const body =
    site.environment === "production" && site.canonicalUrl
      ? `User-agent: *\nAllow: /\nSitemap: ${site.canonicalUrl}/sitemap.xml\n`
      : `User-agent: *\nDisallow: /\n`;
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });
};

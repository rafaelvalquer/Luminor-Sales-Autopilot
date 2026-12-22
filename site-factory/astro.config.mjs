import { defineConfig } from "astro/config";
import tailwind from "@tailwindcss/vite";

// Cada build recebe SITE_OUT (saída) e SITE_DATA (JSON do cliente).
export default defineConfig({
  outDir: process.env.SITE_OUT ?? "./dist",
  publicDir: process.env.SITE_PUBLIC ?? "./public",
  vite: { plugins: [tailwind()] },
});

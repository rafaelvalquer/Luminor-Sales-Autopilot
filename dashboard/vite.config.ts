import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwind()],
  server: {
    port: 5173,
    proxy: {
      "/internal": "http://127.0.0.1:4780",
      "/health": "http://127.0.0.1:4780",
      "/artifacts": "http://127.0.0.1:4780",
    },
  },
});

import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "sqlite",
  dbCredentials: {
    url: process.env.LUMINOR_DB_PATH ?? "./data/luminor.db",
  },
  strict: true,
  verbose: true,
});

import { loadEnv } from "../config/env.js";
import { openDatabase } from "./client.js";

const env = loadEnv();
const handle = openDatabase({ path: env.LUMINOR_DB_PATH });
console.log(`Migrações aplicadas em ${env.LUMINOR_DB_PATH}`);
handle.close();

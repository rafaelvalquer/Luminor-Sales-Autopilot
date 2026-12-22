/**
 * Importa a base consolidada da Central de Prospecção (D:\Projetos\Luminor-Prospeccao)
 * para o CRM do Luminor Sales Autopilot.
 *
 * - Idempotente (dedupe por telefone/site/empresa+cidade do CRM).
 * - Preserva `nao_contatar` como do_not_contact.
 * - Nunca registra consentimento de contato que não exista na base.
 * - Modo padrão: dry-run. Use --apply para gravar.
 *
 * Uso:
 *   node --import tsx scripts/import-prospeccao.ts "D:\Projetos\Luminor-Prospeccao\base\leads.csv"
 *   node --import tsx scripts/import-prospeccao.ts <csv> --apply [--all]
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadEnv } from "../src/config/env.js";
import { parseCsv } from "../src/core/csv.js";
import { openDatabase } from "../src/db/client.js";
import { createServices } from "../src/services/app.js";

interface ProspeccaoRow {
  id: string;
  empresa: string;
  segmento: string;
  cidade: string;
  bairro: string;
  uf: string;
  site: string;
  instagram: string;
  whatsapp_comercial: string;
  telefone_comercial: string;
  email_comercial: string;
  responsavel_publico: string;
  problema_principal: string;
  tipo_evidencia: string;
  dores_comprovadas: string;
  hipoteses: string;
  fontes: string;
  servicos_aderentes: string;
  score: string;
  prioridade: string;
  canal_recomendado: string;
  status: string;
  motivo_status: string;
  rodada: string;
}

/** Parser CSV em src/core/csv.ts (testado em tests/unit/csv.test.ts). */

function firstListValue(value: string): string {
  // Mantém o DDD entre parênteses: a normalização de telefone cuida dos não-dígitos.
  return (value.split(" | ")[0] ?? "").trim();
}

function truncate(value: string, max = 2_000): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

const csvPath = process.argv[2];
const apply = process.argv.includes("--apply");
const includeAll = process.argv.includes("--all");
if (!csvPath) {
  console.error("uso: node --import tsx scripts/import-prospeccao.ts <leads.csv> [--apply] [--all]");
  process.exit(1);
}

const rows = parseCsv(readFileSync(resolve(csvPath), "utf8")) as unknown as ProspeccaoRow[];
const env = loadEnv();
const handle = openDatabase({ path: env.LUMINOR_DB_PATH });
const services = createServices({
  db: handle.db,
  pixKeyType: env.PIX_KEY_TYPE,
  ...(env.PIX_KEY ? { pixKey: env.PIX_KEY } : {}),
});

const SKIPPED_BY_DEFAULT = new Set(["descartado", "perdido"]);
const report = { total: rows.length, considered: 0, skipped: 0, created: 0, merged: 0, doNotContact: 0, existingClients: 0, errors: 0 };

try {
  for (const row of rows) {
    if (!row.empresa?.trim()) {
      report.skipped += 1;
      continue;
    }
    if (!includeAll && SKIPPED_BY_DEFAULT.has(row.status)) {
      report.skipped += 1;
      continue;
    }
    report.considered += 1;
    try {
      const phone = firstListValue(row.whatsapp_comercial) || firstListValue(row.telefone_comercial);
      const website = firstListValue(row.site);
      const email = firstListValue(row.email_comercial);
      const isClient = row.status === "cliente";
      const isDnc = row.status === "nao_contatar";

      const duplicate = services.leads.findDuplicate({
        phone,
        websiteUrl: website,
        companyName: row.empresa,
        city: row.cidade,
      });

      if (!apply) {
        if (duplicate) report.merged += 1;
        else report.created += 1;
        if (isDnc) report.doNotContact += 1;
        continue;
      }

      const lead = services.leads.upsert({
        companyName: row.empresa.trim(),
        ...(phone ? { phone, whatsappId: phone } : {}),
        ...(email ? { email } : {}),
        ...(website ? { websiteUrl: website } : {}),
        ...(row.instagram ? { instagramUrl: row.instagram } : {}),
        city: row.cidade || undefined,
        state: row.uf || undefined,
        segment: row.segmento || undefined,
        source: "luminor-prospeccao",
        classification: isClient ? "existing_client" : "business",
        contactAuthorized: isClient,
        ...(isClient ? { consentSource: "Cliente existente da Luminor (base de prospecção)" } : {}),
        evidence: {
          prospectionLeadId: row.id,
          rodada: row.rodada,
          scoreOriginal: row.score,
          prioridadeOriginal: row.prioridade,
          statusOriginal: row.status,
          motivoStatus: row.motivo_status,
          problemaPrincipal: truncate(row.problema_principal),
          tipoEvidencia: row.tipo_evidencia,
          doresComprovadas: truncate(row.dores_comprovadas),
          hipoteses: truncate(row.hipoteses),
          fontes: truncate(row.fontes),
          servicosAderentes: row.servicos_aderentes,
          canalRecomendado: row.canal_recomendado,
          responsavelPublico: row.responsavel_publico,
          contactEnrichment: {
            origin: "Luminor-Prospeccao/base/leads.csv",
            phoneSource: row.whatsapp_comercial ? "whatsapp_comercial" : row.telefone_comercial ? "telefone_comercial" : null,
          },
        },
        notes: truncate(
          `[Prospecção ${row.rodada}] status original: ${row.status}${row.motivo_status ? ` (${row.motivo_status})` : ""}. ${row.problema_principal}`,
        ),
      });

      if (duplicate) report.merged += 1;
      else report.created += 1;

      if (isDnc) {
        services.leads.markDoNotContact(lead.id, "Base Luminor-Prospeccao: nao_contatar");
        report.doNotContact += 1;
      }
      if (isClient) report.existingClients += 1;
    } catch (error) {
      report.errors += 1;
      console.error(`[erro] ${row.id} ${row.empresa}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  console.log(
    JSON.stringify({ mode: apply ? "apply" : "dry-run", csv: csvPath, includeAll, ...report }, null, 2),
  );
  if (!apply) console.log("\nNada foi gravado. Rode novamente com --apply para importar.");
} finally {
  handle.close();
}

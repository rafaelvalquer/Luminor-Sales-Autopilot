/**
 * Prepara abordagens individuais (rascunhos) para os melhores leads importados.
 * NÃO envia nada. Grava tarefas `outreach.draft` e um arquivo markdown de revisão.
 *
 * Uso: node --import tsx scripts/prepare-outreach-drafts.ts [quantidade]
 */
import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { and, eq } from "drizzle-orm";
import { loadEnv } from "../src/config/env.js";
import { openDatabase } from "../src/db/client.js";
import { messages } from "../src/db/schema.js";
import { createServices } from "../src/services/app.js";

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const quantity = Number(process.argv[2] ?? 30);
const env = loadEnv();
const handle = openDatabase({ path: env.LUMINOR_DB_PATH });
const services = createServices({
  db: handle.db,
  pixKeyType: env.PIX_KEY_TYPE,
  ...(env.PIX_KEY ? { pixKey: env.PIX_KEY } : {}),
});

function buildMessage(lead: {
  companyName: string;
  segment: string | null;
  city: string | null;
  websiteUrl: string | null;
}): string {
  const segment = lead.segment ?? "seu segmento";
  const city = lead.city ?? "sua cidade";
  const siteLine = lead.websiteUrl
    ? "Vi o site de vocês e acredito que dá para modernizar a presença digital sem complicação."
    : "Não encontrei um site próprio de vocês e acho que isso pode estar limitando novos contatos.";
  return [
    "Olá! Sou Rafael, da Luminor Software (https://luminorsoftware.com.br).",
    `Estava pesquisando ${segment} em ${city} e encontrei a ${lead.companyName}.`,
    siteLine,
    "A gente cria sites profissionais personalizados: o primeiro ano fica R$ 297, já com domínio .com.br e hospedagem inclusos. A renovação é R$ 99 por ano.",
    "Posso te mostrar uma demonstração do seu segmento? É rápido e sem compromisso.",
    "Se não fizer sentido agora, é só me avisar que eu não insisto.",
  ].join(" ");
}

try {
  const allLeads = [];
  for (let offset = 0; ; offset += 200) {
    const page = services.leads.list({ limit: 200, offset, classification: "business" });
    allLeads.push(...page);
    if (page.length < 200) break;
  }

  const leads = allLeads
    .filter((lead) => lead.source === "luminor-prospeccao" && lead.phoneE164 && !lead.doNotContact)
    .map((lead) => ({
      lead,
      score: Number(parseJson<{ scoreOriginal?: string }>(lead.evidenceJson, {}).scoreOriginal ?? 0),
    }))
    .sort((a, b) => b.score - a.score)
    .filter(({ lead }) => {
      const prior = handle.db
        .select()
        .from(messages)
        .where(and(eq(messages.leadId, lead.id), eq(messages.direction, "outbound")))
        .get();
      return !prior;
    })
    .slice(0, quantity);

  const drafts: Array<{ company: string; phone: string; message: string; taskId: string }> = [];
  for (const { lead } of leads) {
    const message = buildMessage(lead);
    const task = services.tasks.enqueue({
      type: "outreach.draft",
      payload: {
        leadId: lead.id,
        company: lead.companyName,
        phone: lead.phoneE164,
        message,
        channel: "whatsapp",
      },
      priority: 30,
      dedupeKey: `outreach.draft:${lead.id}`,
    });
    drafts.push({ company: lead.companyName, phone: lead.phoneE164!, message, taskId: task.id });
  }

  const outDir = resolve("sites-out/outreach-drafts");
  mkdirSync(outDir, { recursive: true });
  const markdown = [
    "# Abordagens preparadas - leads importados (revisar antes de enviar)",
    "",
    "Nenhuma mensagem foi enviada. Rascunhos também gravados como tarefas `outreach.draft`.",
    "",
    ...drafts.map((draft, index) =>
      [
        `## ${index + 1}. ${draft.company}`,
        `- Telefone: ${draft.phone}`,
        `- Tarefa: ${draft.taskId}`,
        `- Mensagem: ${draft.message}`,
        "",
      ].join("\n"),
    ),
  ].join("\n");
  writeFileSync(join(outDir, "imported-leads.md"), markdown);

  console.log(
    JSON.stringify(
      { prepared: drafts.length, file: "sites-out/outreach-drafts/imported-leads.md", sent: 0 },
      null,
      2,
    ),
  );
} finally {
  handle.close();
}

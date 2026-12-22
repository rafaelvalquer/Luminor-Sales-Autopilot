import { useState } from "react";
import { Badge, Button, Card, ErrorBox, LoadingBlock, SectionTitle, statusTone } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { brl } from "../lib/format";
import { useApi } from "../lib/use-api";
import type { CampaignProgress, CampaignReport } from "../lib/types";

const STAGE_LABELS: Record<string, string> = {
  company_found: "Empresa encontrada",
  company_qualified: "Qualificada",
  whatsapp_identified: "WhatsApp identificado",
  whatsapp_validated: "WhatsApp validado",
  contact_authorized: "Autorização registrada",
  visual_identity_analyzed: "Identidade analisada",
  demo_site_created: "Site criado",
  demo_site_validated: "Site validado",
  demo_site_published: "Site publicado",
  outreach_sent: "Abordagem enviada",
  awaiting_response: "Aguardando resposta",
  human_response_received: "Resposta humana",
  conversation_established: "Conversa estabelecida",
  negotiating: "Negociação",
  proposal_accepted: "Proposta aceita",
  pix_sent: "PIX enviado",
  payment_reported: "Pagamento informado",
  handoff_to_rafael: "Com Rafael",
  sale_confirmed: "Venda confirmada",
  refused: "Recusada",
  failed: "Falha",
  invalid_contact: "Contato inválido",
  discarded: "Descartada",
};

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: "brand" | "warn" | "good" }) {
  const color =
    tone === "brand" ? "text-teal-700" : tone === "warn" ? "text-amber-700" : tone === "good" ? "text-emerald-700" : "text-slate-800";
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <p className={`text-lg font-semibold tabular-nums ${color}`}>{value}</p>
    </div>
  );
}

export function Campaigns() {
  const { tokens } = useAuth();
  const state = useApi(() => api.campaigns(tokens!), [tokens]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reports, setReports] = useState<Record<string, CampaignReport>>({});
  const [reportBusy, setReportBusy] = useState<string | null>(null);

  async function toggle(progress: CampaignProgress) {
    if (!tokens) return;
    setBusyId(progress.campaign.id);
    try {
      const next =
        progress.campaign.status === "active"
          ? "paused"
          : progress.campaign.status === "paused"
            ? "active"
            : progress.campaign.status;
      if (next !== progress.campaign.status) {
        await api.setCampaignStatus(tokens, progress.campaign.id, next);
        state.reload();
      }
    } finally {
      setBusyId(null);
    }
  }

  async function loadReport(progress: CampaignProgress) {
    if (!tokens) return;
    setReportBusy(progress.campaign.id);
    try {
      const report = await api.campaignReport(tokens, progress.campaign.id);
      setReports((current) => ({ ...current, [progress.campaign.id]: report }));
    } finally {
      setReportBusy(null);
    }
  }

  if (state.loading && !state.data) return <LoadingBlock />;
  if (state.error) return <ErrorBox message={state.error} onRetry={state.reload} />;
  const campaigns = state.data ?? [];

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Campanhas comerciais"
        description="A meta é de CONVERSAS estabelecidas (resposta humana relevante), não de empresas encontradas ou mensagens enviadas."
      />
      {campaigns.length === 0 && (
        <Card className="p-8 text-center text-sm text-slate-400">
          Nenhuma campanha ainda. Inicie pelo Codex: “Busque 30 clientes.”
        </Card>
      )}
      {campaigns.map((progress) => {
        const report = reports[progress.campaign.id];
        const goal = progress.goal;
        const pct = goal.goal > 0 ? Math.min(100, Math.round((goal.established / goal.goal) * 100)) : 0;
        return (
          <Card key={progress.campaign.id} className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-slate-900">{progress.campaign.name}</h3>
                  <Badge tone={statusTone(progress.campaign.status)}>{progress.campaign.status}</Badge>
                  {progress.campaign.outcome && <Badge tone="slate">{progress.campaign.outcome}</Badge>}
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  {progress.campaign.targetCity ?? "sem cidade"} · {progress.campaign.targetSegment ?? "sem segmento"} · meta{" "}
                  {goal.goal} conversa(s)
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" loading={reportBusy === progress.campaign.id} onClick={() => void loadReport(progress)}>
                  Relatório
                </Button>
                <Button variant="secondary" loading={busyId === progress.campaign.id} onClick={() => void toggle(progress)}>
                  {progress.campaign.status === "active" ? "Pausar" : progress.campaign.status === "paused" ? "Retomar" : "Reabrir"}
                </Button>
              </div>
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>
                  {goal.established} de {goal.goal} conversas estabelecidas
                </span>
                <span>{pct}%</span>
              </div>
              <div className="mt-1 h-2.5 rounded-full bg-slate-100">
                <div className="h-2.5 rounded-full bg-teal-600" style={{ width: `${pct}%` }} />
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              <Stat label="Meta" value={goal.goal} tone="brand" />
              <Stat label="Estabelecidas" value={goal.established} tone="good" />
              <Stat label="Restantes" value={goal.remaining} />
              <Stat label="Aguardando" value={progress.awaitingResponse} tone="warn" />
              <Stat label="Recusadas" value={progress.refused} />
              <Stat label="Inválidas" value={progress.invalidContacts} />
              <Stat label="Descartadas" value={progress.discarded} />
              <Stat label="Bloqueadas" value={progress.blocked} />
              <Stat label="Com Rafael" value={progress.waitingHuman} />
              <Stat label="Ganhas" value={progress.won} tone="good" />
              <Stat label="Perdidas" value={progress.lost} />
              <Stat label="Total" value={progress.total} />
            </div>

            <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
              <p className="font-semibold text-slate-700">Próxima decisão</p>
              <p className="mt-1">{goal.recommendation}</p>
              {progress.campaign.outcomeReason && <p className="mt-1 text-amber-700">{progress.campaign.outcomeReason}</p>}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {progress.limits.reached.map((item) => (
                  <Badge key={item.limit} tone="amber">
                    {item.limit} {item.used}/{item.max}
                  </Badge>
                ))}
                {progress.limits.reached.length === 0 && <Badge tone="green">limites ok</Badge>}
              </div>
            </div>

            {report && (
              <div className="mt-4 rounded-xl border border-slate-100 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Relatório da campanha</p>
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                  <Stat label="Empresas pesquisadas" value={report.prospecting.companiesResearched} />
                  <Stat label="Qualificadas" value={report.prospecting.companiesQualified} />
                  <Stat label="WhatsApp ativos" value={report.prospecting.whatsappAvailable} />
                  <Stat label="Autorizados" value={report.prospecting.authorizedContacts} />
                  <Stat label="Mensagens enviadas" value={report.contact.messagesSent} />
                  <Stat label="Entregues" value={report.contact.messagesDelivered} />
                  <Stat label="Lidas" value={report.contact.messagesRead} />
                  <Stat label="Respostas humanas" value={report.contact.humanResponses} tone="good" />
                  <Stat label="Respostas automáticas" value={report.contact.automaticResponses} />
                  <Stat label="Conversas estabelecidas" value={report.conversations.established} tone="good" />
                  <Stat label="Taxa de resposta" value={report.contact.responseRate === null ? "—" : `${report.contact.responseRate}%`} />
                  <Stat label="Taxa de conversão" value={report.conversations.conversionRate === null ? "—" : `${report.conversations.conversionRate}%`} />
                  <Stat label="Negociações abertas" value={report.negotiation.open} />
                  <Stat label="Pagamentos informados" value={report.negotiation.paymentsReported} tone="warn" />
                  <Stat label="Vendas confirmadas" value={report.sales.confirmed} tone="good" />
                  <Stat label="Receita potencial" value={brl(report.sales.potentialRevenueCents)} />
                  <Stat label="Receita confirmada" value={brl(report.sales.confirmedRevenueCents)} tone="good" />
                </div>
              </div>
            )}

            <div className="mt-4 space-y-1.5">
              {Object.entries(progress.counts)
                .filter(([, count]) => count > 0)
                .map(([stage, count]) => (
                  <div key={stage} className="flex items-center gap-2 text-xs">
                    <span className="w-44 shrink-0 truncate text-slate-500">{STAGE_LABELS[stage] ?? stage}</span>
                    <div className="h-2 flex-1 rounded-full bg-slate-100">
                      <div
                        className="h-2 rounded-full bg-teal-600"
                        style={{ width: `${Math.min(100, (count / Math.max(progress.total, 1)) * 100)}%` }}
                      />
                    </div>
                    <span className="w-6 text-right tabular-nums text-slate-500">{count}</span>
                  </div>
                ))}
            </div>

            {progress.blockedLeads.length > 0 && (
              <div className="mt-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
                <p className="font-semibold">Leads bloqueados</p>
                {progress.blockedLeads.map((blocked) => (
                  <p key={blocked.leadId} className="mt-1">
                    {blocked.leadId.slice(0, 18)} · {STAGE_LABELS[blocked.stage] ?? blocked.stage} · {blocked.reason}
                  </p>
                ))}
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}

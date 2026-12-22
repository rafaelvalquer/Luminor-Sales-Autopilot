import { useState } from "react";
import { Badge, Button, Card, ErrorBox, LoadingBlock, SectionTitle, statusTone } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi } from "../lib/use-api";
import type { CampaignProgress } from "../lib/types";

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <p className="text-lg font-semibold tabular-nums text-slate-800">{value}</p>
    </div>
  );
}

export function Campaigns() {
  const { tokens } = useAuth();
  const state = useApi(() => api.campaigns(tokens!), [tokens]);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function toggle(progress: CampaignProgress) {
    if (!tokens) return;
    setBusyId(progress.campaign.id);
    try {
      const next = progress.campaign.status === "active" ? "paused" : "active";
      await api.setCampaignStatus(tokens, progress.campaign.id, next);
      state.reload();
    } finally {
      setBusyId(null);
    }
  }

  if (state.loading && !state.data) return <LoadingBlock />;
  if (state.error) return <ErrorBox message={state.error} onRetry={state.reload} />;
  const campaigns = state.data ?? [];

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Campanhas comerciais"
        description="Progresso por etapa, bloqueios e transferências. Pausar uma campanha não apaga checkpoints."
      />
      {campaigns.length === 0 && (
        <Card className="p-8 text-center text-sm text-slate-400">
          Nenhuma campanha ainda. Inicie pelo Codex: “Faça uma campanha com 30 potenciais clientes.”
        </Card>
      )}
      {campaigns.map((progress) => (
        <Card key={progress.campaign.id} className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-slate-900">{progress.campaign.name}</h3>
                <Badge tone={statusTone(progress.campaign.status)}>{progress.campaign.status}</Badge>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                {progress.campaign.targetCity ?? "sem cidade"} · {progress.campaign.targetSegment ?? "sem segmento"} · meta{" "}
                {progress.goalLeads}
              </p>
            </div>
            <Button
              variant="secondary"
              loading={busyId === progress.campaign.id}
              onClick={() => void toggle(progress)}
            >
              {progress.campaign.status === "active" ? "Pausar" : "Retomar"}
            </Button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Total" value={progress.total} />
            <Stat label="Ativos" value={progress.active} />
            <Stat label="Ganhos" value={progress.won} />
            <Stat label="Perdidos" value={progress.lost} />
            <Stat label="Bloqueados" value={progress.blocked} />
            <Stat label="Com Rafael" value={progress.waitingHuman} />
          </div>

          <div className="mt-4 space-y-1.5">
            {Object.entries(progress.counts)
              .filter(([, count]) => count > 0)
              .map(([stage, count]) => (
                <div key={stage} className="flex items-center gap-2 text-xs">
                  <span className="w-40 shrink-0 truncate text-slate-500">{stage}</span>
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
                  {blocked.leadId.slice(0, 18)} · {blocked.stage} · {blocked.reason}
                </p>
              ))}
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}

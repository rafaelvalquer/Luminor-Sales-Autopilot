import { Badge, Card, ErrorBox, LoadingBlock, Metric, SectionTitle } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { brl, dateTime } from "../lib/format";
import { useApi } from "../lib/use-api";

export function Overview() {
  const { tokens } = useAuth();
  const state = useApi(() => api.overview(tokens!), [tokens]);

  if (state.loading && !state.data) return <LoadingBlock />;
  if (state.error) return <ErrorBox message={state.error} onRetry={state.reload} />;
  const data = state.data!;

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Leads" value={data.totalLeads} hint="Base do CRM" />
        <Metric label="Campanhas ativas" value={data.activeCampaigns} tone="brand" />
        <Metric label="Sites criados" value={data.sitesCreated} hint={`${data.sitesPublished} publicados`} />
        <Metric label="Contatos realizados" value={data.contactsMade} hint={`${data.responsesReceived} respostas`} />
        <Metric
          label="Conversas estabelecidas"
          value={data.conversationsEstablished}
          tone="brand"
          hint="Meta real de campanha"
        />
        <Metric label="Negociações" value={data.negotiationsInProgress} hint="Negócios abertos" />
        <Metric label="Pagamentos informados" value={data.reportedPayments} tone={data.reportedPayments > 0 ? "warn" : "default"} />
        <Metric label="Vendas confirmadas" value={data.salesConfirmed} tone="good" />
        <Metric label="Receita confirmada" value={brl(data.revenueConfirmedCents)} tone="good" />
        <Metric label="Receita potencial" value={brl(data.potentialRevenueCents)} />
        <Metric label="Conversão" value={data.conversionRate === null ? "—" : `${data.conversionRate}%`} hint="Ganhos / encerrados" />
        <Metric label="Transferências pendentes" value={data.pendingHandoffs} tone={data.pendingHandoffs > 0 ? "warn" : "default"} />
        <Metric label="Tarefas pendentes" value={data.pendingTasks} />
      </div>

      <Card className="p-5">
        <SectionTitle title="Atividade recente" description="Últimos eventos auditados no banco local." />
        <ul className="mt-4 divide-y divide-slate-100">
          {data.recentActivity.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="slate">{item.actor}</Badge>
                <span className="font-medium text-slate-700">{item.action}</span>
                {item.entityType && (
                  <span className="text-xs text-slate-400">
                    {item.entityType} {item.entityId ? `· ${item.entityId.slice(0, 16)}` : ""}
                  </span>
                )}
              </div>
              <span className="text-xs text-slate-400">{dateTime(item.createdAt)}</span>
            </li>
          ))}
          {data.recentActivity.length === 0 && (
            <li className="py-6 text-center text-sm text-slate-400">Sem atividades ainda.</li>
          )}
        </ul>
      </Card>
    </div>
  );
}

import { Fragment, useState } from "react";
import { Badge, Button, Card, ErrorBox, Input, LoadingBlock, Select, SectionTitle, tableClass, tdClass, thClass } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dateTime, parseJsonSafe, titleCase } from "../lib/format";
import { useApi } from "../lib/use-api";
import type { Lead } from "../lib/types";

function scoreTone(score: number): "green" | "amber" | "slate" {
  return score >= 70 ? "green" : score >= 40 ? "amber" : "slate";
}

export function Leads() {
  const { tokens } = useAuth();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [classification, setClassification] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);

  const state = useApi(
    () =>
      api.leads(tokens!, {
        search,
        status,
        classification,
        limit: 200,
      }),
    [tokens, search, status, classification],
  );

  if (state.loading && !state.data) return <LoadingBlock />;
  if (state.error) return <ErrorBox message={state.error} onRetry={state.reload} />;
  const leads = state.data ?? [];

  return (
    <div className="space-y-4">
      <SectionTitle title="Leads e CRM" description="Empresas registradas com score, evidências e classificação de contato." />

      <Card className="p-4">
        <form
          className="grid gap-3 sm:grid-cols-[1fr_180px_180px_auto]"
          onSubmit={(event) => {
            event.preventDefault();
            setSearch(searchInput.trim());
          }}
        >
          <Input placeholder="Buscar por empresa ou telefone" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} />
          <Select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">Todos os status</option>
            {["new", "qualified", "contacted", "engaged", "negotiating", "won", "lost", "do_not_contact"].map((value) => (
              <option key={value} value={value}>
                {titleCase(value)}
              </option>
            ))}
          </Select>
          <Select value={classification} onChange={(event) => setClassification(event.target.value)}>
            <option value="">Todas as classificações</option>
            {["business", "existing_client", "unclassified", "personal"].map((value) => (
              <option key={value} value={value}>
                {titleCase(value)}
              </option>
            ))}
          </Select>
          <Button type="submit" variant="secondary">
            Filtrar
          </Button>
        </form>
      </Card>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={thClass}>Empresa</th>
                <th className={thClass}>Segmento / cidade</th>
                <th className={thClass}>Telefone</th>
                <th className={thClass}>Score</th>
                <th className={thClass}>Status</th>
                <th className={thClass}>Classificação</th>
                <th className={thClass}>Contato</th>
                <th className={thClass}>Atualizado</th>
              </tr>
            </thead>
            <tbody>
              {leads.map((lead: Lead) => (
                <Fragment key={lead.id}>
                  <tr
                    className="cursor-pointer transition hover:bg-slate-50"
                    onClick={() => setExpanded(expanded === lead.id ? null : lead.id)}
                  >
                    <td className={tdClass}>
                      <p className="font-semibold text-slate-800">{lead.companyName}</p>
                      {lead.doNotContact && <Badge tone="red">do_not_contact</Badge>}
                    </td>
                    <td className={tdClass}>
                      <p>{lead.segment ?? "—"}</p>
                      <p className="text-xs text-slate-400">
                        {lead.city ?? "—"} {lead.state ? `· ${lead.state}` : ""}
                      </p>
                    </td>
                    <td className={tdClass}>{lead.phoneE164 ?? lead.whatsappId ?? "—"}</td>
                    <td className={tdClass}>
                      <Badge tone={scoreTone(lead.leadScore)}>{lead.leadScore}</Badge>
                    </td>
                    <td className={tdClass}>
                      <Badge tone={lead.status === "won" ? "green" : lead.status === "lost" || lead.status === "do_not_contact" ? "red" : "slate"}>
                        {titleCase(lead.status)}
                      </Badge>
                    </td>
                    <td className={tdClass}>
                      <Badge tone={lead.classification === "personal" ? "red" : lead.classification === "business" ? "teal" : "amber"}>
                        {titleCase(lead.classification)}
                      </Badge>
                    </td>
                    <td className={tdClass}>
                      {lead.contactAuthorized ? <Badge tone="green">autorizado</Badge> : <Badge tone="slate">não autorizado</Badge>}
                    </td>
                    <td className={`${tdClass} text-xs text-slate-400`}>{dateTime(lead.updatedAt)}</td>
                  </tr>
                  {expanded === lead.id && (
                    <tr key={`${lead.id}-detail`}>
                      <td className={`${tdClass} bg-slate-50`} colSpan={8}>
                        <div className="grid gap-4 md:grid-cols-2">
                          <div className="text-xs">
                            <p className="font-semibold text-slate-600">Origem e consentimento</p>
                            <p className="mt-1 text-slate-500">Fonte: {lead.source}{lead.sourceUrl ? ` · ${lead.sourceUrl}` : ""}</p>
                            <p className="text-slate-500">Consentimento: {lead.consentSource ?? "não registrado"}</p>
                            <p className="text-slate-500">Classificação: {lead.classification}{lead.codexAccessBlocked ? " · acesso bloqueado" : ""}</p>
                            {lead.notes && <p className="mt-2 whitespace-pre-wrap text-slate-500">{lead.notes}</p>}
                          </div>
                          <div className="text-xs">
                            <p className="font-semibold text-slate-600">Evidências (JSON)</p>
                            <pre className="mt-1 max-h-48 overflow-auto rounded-lg bg-white p-3 text-[11px] text-slate-600">
                              {JSON.stringify(parseJsonSafe(lead.evidenceJson, {}), null, 2)}
                            </pre>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
              {leads.length === 0 && (
                <tr>
                  <td className={`${tdClass} py-8 text-center text-slate-400`} colSpan={8}>
                    Nenhum lead encontrado com os filtros atuais.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

import { Badge, Button, Card, ErrorBox, LoadingBlock, SectionTitle, statusTone, tableClass, tdClass, thClass } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dateTime, titleCase } from "../lib/format";
import { useApi } from "../lib/use-api";
import type { SiteBuild } from "../lib/types";

const ENVIRONMENTS = ["demo", "staging", "production"] as const;

function latestByEnvironment(builds: SiteBuild[]): Record<string, SiteBuild | undefined> {
  const result: Record<string, SiteBuild | undefined> = {};
  for (const environment of ENVIRONMENTS) {
    result[environment] = builds.find((build) => build.environment === environment);
  }
  return result;
}

export function Sites() {
  const { tokens } = useAuth();
  const sites = useApi(() => api.sites(tokens!), [tokens]);
  const references = useApi(() => api.referenceSites(tokens!), [tokens]);

  return (
    <div className="space-y-6">
      <SectionTitle title="Sites demonstrativos" description="Projetos por lead com builds imutáveis por ambiente e links publicados." />

      {sites.loading && !sites.data && <LoadingBlock />}
      {sites.error && <ErrorBox message={sites.error} onRetry={sites.reload} />}
      {sites.data && sites.data.length === 0 && (
        <Card className="p-8 text-center text-sm text-slate-400">Nenhum site criado ainda.</Card>
      )}

      <div className="space-y-4">
        {sites.data?.map(({ site, builds }) => {
          const latest = latestByEnvironment(builds);
          return (
            <Card key={site.id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-slate-900">{site.name}</h3>
                    <Badge tone="violet">{site.templateFamily ?? "sem família"}</Badge>
                    <Badge tone={statusTone(site.deployStatus)}>{titleCase(site.deployStatus)}</Badge>
                    {site.indexable && <Badge tone="green">indexável</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    lead {site.leadId.slice(0, 18)} · versão {site.version} · atualizado {dateTime(site.updatedAt)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  {site.previewUrl && <a className="rounded-lg border border-slate-200 px-2 py-1 font-medium hover:bg-slate-50" href={site.previewUrl} target="_blank" rel="noreferrer">Demo ↗</a>}
                  {site.stagingUrl && <a className="rounded-lg border border-slate-200 px-2 py-1 font-medium hover:bg-slate-50" href={site.stagingUrl} target="_blank" rel="noreferrer">Staging ↗</a>}
                  {site.productionUrl && <a className="rounded-lg border border-slate-200 px-2 py-1 font-medium hover:bg-slate-50" href={site.productionUrl} target="_blank" rel="noreferrer">Produção ↗</a>}
                </div>
              </div>

              <div className="mt-4 grid gap-2 sm:grid-cols-3">
                {ENVIRONMENTS.map((environment) => {
                  const build = latest[environment];
                  return (
                    <div key={environment} className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs">
                      <p className="font-semibold uppercase tracking-wide text-slate-400">{environment}</p>
                      {build ? (
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <Badge tone={statusTone(build.status)}>{build.status}</Badge>
                          <span className="text-slate-400">v{build.version}</span>
                        </div>
                      ) : (
                        <p className="mt-1 text-slate-400">sem build</p>
                      )}
                    </div>
                  );
                })}
              </div>

              {site.outputPath && (
                <p className="mt-3 break-all rounded-lg bg-slate-900 px-3 py-2 font-mono text-[10px] text-slate-300">
                  {site.outputPath}
                </p>
              )}
            </Card>
          );
        })}
      </div>

      <Card className="p-5">
        <SectionTitle
          title="Sites de referência"
          description="Um site real por família de layout, com screenshots desktop e mobile gerados localmente."
          action={
            <Button variant="secondary" onClick={references.reload}>
              Atualizar
            </Button>
          }
        />
        {references.loading && !references.data && <div className="mt-4"><LoadingBlock /></div>}
        {references.error && <div className="mt-4"><ErrorBox message={references.error} onRetry={references.reload} /></div>}
        {references.data && references.data.length === 0 && (
          <p className="mt-4 text-sm text-slate-400">
            Gere com <code className="rounded bg-slate-100 px-1">npm run site:references</code> e capture com{" "}
            <code className="rounded bg-slate-100 px-1">npm run site:screenshots</code>.
          </p>
        )}
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {references.data?.map((reference) => (
            <div key={reference.family} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              {reference.desktopScreenshot ? (
                <img src={reference.desktopScreenshot} alt={`Screenshot desktop ${reference.label}`} loading="lazy" className="h-40 w-full object-cover object-top" />
              ) : (
                <div className="grid h-40 place-items-center bg-slate-100 text-xs text-slate-400">sem screenshot</div>
              )}
              <div className="flex items-center justify-between gap-2 p-3">
                <div>
                  <p className="text-sm font-semibold">{reference.label}</p>
                  <p className="text-[11px] text-slate-400">{reference.family}</p>
                </div>
                <div className="flex gap-2">
                  {reference.mobileScreenshot && (
                    <a href={reference.mobileScreenshot} target="_blank" rel="noreferrer" className="text-xs font-medium text-slate-500 underline">mobile</a>
                  )}
                  <a href={reference.demoUrl} target="_blank" rel="noreferrer" className="text-xs font-medium text-teal-700 underline">abrir</a>
                </div>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

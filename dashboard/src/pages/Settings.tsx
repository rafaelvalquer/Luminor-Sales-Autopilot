import { useEffect, useState } from "react";
import { Badge, Button, Card, ErrorBox, Field, Input, LoadingBlock, SectionTitle, Select, statusTone, tableClass, tdClass, thClass } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dateTime, titleCase } from "../lib/format";
import { useApi } from "../lib/use-api";

export function Settings() {
  const { tokens, logout } = useAuth();
  const settings = useApi(() => api.settings(tokens!), [tokens]);
  const diagnostics = useApi(() => api.diagnostics(tokens!), [tokens]);
  const backups = useApi(() => api.backups(tokens!), [tokens]);
  const audit = useApi(() => api.audit(tokens!, 50), [tokens]);

  const [keyType, setKeyType] = useState("PHONE");
  const [pixKey, setPixKey] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (settings.data) {
      setKeyType(settings.data.pix.keyType);
      setPixKey(settings.data.pix.key ?? "");
    }
  }, [settings.data]);

  async function run(name: string, fn: () => Promise<string>) {
    setBusy(name);
    setError(null);
    setFeedback(null);
    try {
      setFeedback(await fn());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  }

  const paused = settings.data?.automation.paused ?? false;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <SectionTitle title="Chave PIX" description="Fica no banco local (ou .env) e nunca é versionada. A última configuração prevalece." />
          {settings.loading && !settings.data ? (
            <LoadingBlock />
          ) : (
            <div className="mt-4 grid gap-3">
              <Field label="Tipo de chave">
                <Select value={keyType} onChange={(event) => setKeyType(event.target.value)}>
                  {["PHONE", "EMAIL", "CPF", "CNPJ", "RANDOM"].map((value) => (
                    <option key={value} value={value}>{value}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Chave PIX" hint="Confirme no app do banco antes de enviar ao cliente.">
                <Input value={pixKey} onChange={(event) => setPixKey(event.target.value)} placeholder="+55..." />
              </Field>
              <Button
                loading={busy === "pix"}
                onClick={() =>
                  void run("pix", async () => {
                    await api.updatePix(tokens!, keyType, pixKey.trim());
                    settings.reload();
                    return "Chave PIX atualizada.";
                  })
                }
              >
                Salvar chave
              </Button>
            </div>
          )}
        </Card>

        <Card className="p-5">
          <SectionTitle title="Automação" description="Pausa geral interrompe envios; mensagens recebidas continuam sendo armazenadas." />
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Badge tone={paused ? "amber" : "green"}>{paused ? "pausada" : "ativa"}</Badge>
            <Button
              variant={paused ? "primary" : "danger"}
              loading={busy === "pause"}
              onClick={() =>
                void run("pause", async () => {
                  if (settings.data?.automation.paused) {
                    const state = await api.resume(tokens!);
                    settings.reload();
                    return state.paused ? "Automação pausada." : "Automação retomada.";
                  }
                  const state = await api.pause(tokens!, "Pausa pelo painel");
                  settings.reload();
                  return state.paused ? "Automação pausada." : "Automação retomada.";
                })
              }
            >
              {paused ? "Retomar automação" : "Pausar automação"}
            </Button>
          </div>
          {settings.data?.automation.reason && <p className="mt-2 text-xs text-slate-400">Motivo: {settings.data.automation.reason}</p>}
        </Card>
      </div>

      {(feedback || error) && (
        <div className={`rounded-xl px-4 py-3 text-sm ${error ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}>
          {error ?? feedback}
        </div>
      )}

      <Card className="p-5">
        <SectionTitle
          title="Diagnóstico"
          description="Presença de credenciais e dependências, sem exibir segredos."
          action={<Button variant="secondary" onClick={diagnostics.reload}>Atualizar</Button>}
        />
        {diagnostics.loading && !diagnostics.data && <div className="mt-4"><LoadingBlock /></div>}
        {diagnostics.error && <div className="mt-4"><ErrorBox message={diagnostics.error} onRetry={diagnostics.reload} /></div>}
        {diagnostics.data && (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Credenciais</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {Object.entries(diagnostics.data.configured).map(([name, ok]) => (
                  <Badge key={name} tone={ok ? "green" : "amber"}>{name}: {ok ? "ok" : "ausente"}</Badge>
                ))}
              </div>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Ambiente</p>
              <ul className="mt-2 space-y-1 text-xs text-slate-500">
                {Object.entries(diagnostics.data.env).map(([key, value]) => <li key={key}>{key}: {String(value)}</li>)}
                <li>Site Factory instalada: {diagnostics.data.siteFactoryInstalled ? "sim" : "não"}</li>
                <li>Dashboard compilado: {diagnostics.data.dashboardBuilt ? "sim" : "não"}</li>
                {diagnostics.data.whatsapp && <li>WhatsApp: {diagnostics.data.whatsapp.state}</li>}
              </ul>
            </div>
          </div>
        )}
      </Card>

      <Card className="p-5">
        <SectionTitle
          title="Backups"
          description="Cópias consistentes do SQLite em backups/. A restauração é feita pelos scripts, com os serviços parados."
          action={
            <Button
              variant="secondary"
              loading={busy === "backup"}
              onClick={() =>
                void run("backup", async () => {
                  const result = await api.runBackup(tokens!);
                  backups.reload();
                  audit.reload();
                  return `Backup criado: ${result.path}`;
                })
              }
            >
              Executar backup
            </Button>
          }
        />
        {backups.error && <p className="mt-3 text-xs text-slate-400">Backup pela API indisponível: {backups.error}</p>}
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
          {backups.data?.slice(0, 8).map((backup) => (
            <li key={backup.name} className="flex items-center justify-between gap-3 py-2">
              <span className="break-all text-slate-600">{backup.name}</span>
              <span className="shrink-0 text-xs text-slate-400">{(backup.size / 1024).toFixed(1)} KB · {dateTime(backup.modifiedAt)}</span>
            </li>
          ))}
          {backups.data?.length === 0 && <li className="py-2 text-sm text-slate-400">Nenhum backup ainda.</li>}
        </ul>
      </Card>

      <Card className="overflow-hidden">
        <div className="p-4"><SectionTitle title="Logs de auditoria" action={<Button variant="secondary" onClick={audit.reload}>Atualizar</Button>} /></div>
        <div className="max-h-96 overflow-auto">
          <table className={tableClass}>
            <thead><tr><th className={thClass}>Quando</th><th className={thClass}>Ator</th><th className={thClass}>Ação</th><th className={thClass}>Entidade</th></tr></thead>
            <tbody>
              {audit.data?.map((entry) => (
                <tr key={entry.id}>
                  <td className={`${tdClass} whitespace-nowrap text-xs text-slate-400`}>{dateTime(entry.createdAt)}</td>
                  <td className={tdClass}><Badge tone="slate">{entry.actor}</Badge></td>
                  <td className={tdClass}>{entry.action}</td>
                  <td className={`${tdClass} text-xs text-slate-400`}>{entry.entityType} {entry.entityId?.slice(0, 14)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <p className="text-sm font-semibold">Sessão do painel</p>
          <p className="text-xs text-slate-400">Tokens apenas em sessionStorage desta aba. O acesso do Codex é separado.</p>
        </div>
        <Button variant="secondary" onClick={logout}>Sair</Button>
      </Card>
    </div>
  );
}

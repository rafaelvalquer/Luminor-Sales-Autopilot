import { useState } from "react";
import { Badge, Button, Card, EmptyState, ErrorBox, Input, LoadingBlock, SectionTitle, statusTone, tableClass, tdClass, thClass } from "../components/ui";
import { api, type Tokens } from "../lib/api";
import { useAuth } from "../lib/auth";
import { brl, dateOnly, dateTime, titleCase } from "../lib/format";
import { useApi } from "../lib/use-api";
import type { AwaitingPayment, Handoff } from "../lib/types";

function AwaitingCard({ item, tokens, onDone }: { item: AwaitingPayment; tokens: Tokens; onDone: () => void }) {
  const [amount, setAmount] = useState(String(item.reportedCents));
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy("confirm");
    setError(null);
    try {
      await api.confirmPayment(tokens, item.paymentId, Number(amount) || undefined, note || undefined);
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  }

  async function reject() {
    if (reason.trim().length < 3) {
      setError("Informe o motivo da rejeição.");
      return;
    }
    setBusy("reject");
    setError(null);
    try {
      await api.rejectPayment(tokens, item.paymentId, reason.trim());
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-slate-900">{item.companyName}</h3>
          <p className="text-xs text-slate-400">
            {item.phone ?? "sem telefone"} · {item.stage} · {item.modality ?? "sem modalidade"}
          </p>
        </div>
        <div className="text-right text-sm">
          <p className="font-semibold">{item.reportedAmount}</p>
          <p className="text-[11px] text-slate-400">esperado {brl(item.expectedCents)}</p>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        <Badge tone="amber">informado pelo cliente</Badge>
        <Badge tone={item.proofReceived ? "green" : "slate"}>{item.proofReceived ? "comprovante recebido" : "sem comprovante"}</Badge>
      </div>
      {item.note && <p className="mt-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-500">{item.note}</p>}

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <label className="text-xs font-semibold text-slate-500">
          Valor recebido (centavos)
          <Input className="mt-1" inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </label>
        <label className="text-xs font-semibold text-slate-500">
          Observação da conferência
          <Input className="mt-1" value={note} onChange={(event) => setNote(event.target.value)} placeholder="extrato conferido" />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button loading={busy === "confirm"} onClick={() => void confirm()}>
          Confirmar pagamento
        </Button>
        <Input className="max-w-56" placeholder="motivo da rejeição" value={reason} onChange={(event) => setReason(event.target.value)} />
        <Button variant="danger" loading={busy === "reject"} onClick={() => void reject()}>
          Rejeitar
        </Button>
      </div>
      {error && <p className="mt-2 text-sm text-rose-600">{error}</p>}
    </Card>
  );
}

function HandoffCard({ handoff, tokens, onDone }: { handoff: Handoff; tokens: Tokens; onDone: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const summary = handoff.summary;

  async function run(name: string, fn: () => Promise<unknown>) {
    setBusy(name);
    try {
      await fn();
      onDone();
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-slate-900">{summary.companyName}</h3>
          <p className="text-xs text-slate-400">
            {summary.contactName ?? "sem responsável"} · {summary.phone ?? "sem telefone"} · {summary.city ?? "sem cidade"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={statusTone(handoff.status)}>{handoff.status}</Badge>
          <Badge tone="slate">{handoff.kind}</Badge>
        </div>
      </div>

      <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div><p className="text-[10px] uppercase text-slate-400">Contratado</p><p className="font-medium">{summary.contractedValue ?? "—"}</p></div>
        <div><p className="text-[10px] uppercase text-slate-400">Modalidade</p><p className="font-medium">{summary.modality ?? "—"}</p></div>
        <div><p className="text-[10px] uppercase text-slate-400">Informado</p><p className="font-medium">{summary.reportedAmount}</p></div>
        <div><p className="text-[10px] uppercase text-slate-400">Comprovante</p><p className="font-medium">{summary.proofReceived ? "recebido" : "não"}</p></div>
      </div>

      {summary.demoUrl && (
        <p className="mt-2 text-xs">
          Site: <a className="text-teal-700 underline" href={summary.demoUrl} target="_blank" rel="noreferrer">{summary.demoUrl}</a>
        </p>
      )}

      <details className="mt-3 rounded-xl bg-slate-50 p-3 text-xs">
        <summary className="cursor-pointer font-semibold text-slate-600">Resumo completo</summary>
        <div className="mt-2 space-y-3 text-slate-600">
          <div>
            <p className="font-semibold">Histórico</p>
            {summary.negotiationSummary.map((line) => <p className="mt-0.5">• {line}</p>)}
          </div>
          {summary.requestedChanges.length > 0 && (
            <div><p className="font-semibold">Alterações solicitadas</p>{summary.requestedChanges.map((line) => <p>• {line}</p>)}</div>
          )}
          <div><p className="font-semibold">Pendências</p>{summary.pendingItems.map((line) => <p>• {line}</p>)}</div>
          <div><p className="font-semibold">Próximas ações</p>{summary.nextActions.map((line) => <p>• {line}</p>)}</div>
        </div>
      </details>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" loading={busy === "accept"} onClick={() => void run("accept", () => api.acceptHandoff(tokens, handoff.id))}>
          Marcar como aceita
        </Button>
        <Button variant="ghost" loading={busy === "return"} onClick={() => void run("return", () => api.returnHandoff(tokens, handoff.id))}>
          Devolver ao Codex
        </Button>
      </div>
    </Card>
  );
}

export function Finance() {
  const { tokens } = useAuth();
  const awaiting = useApi(() => api.awaitingPayments(tokens!), [tokens]);
  const payments = useApi(() => api.payments(tokens!), [tokens]);
  const handoffs = useApi(() => api.handoffs(tokens!), [tokens]);
  const renewals = useApi(() => api.renewals(tokens!), [tokens]);

  function reloadAll() {
    awaiting.reload();
    payments.reload();
    handoffs.reload();
  }

  return (
    <div className="space-y-6">
      <div>
        <SectionTitle title="Pagamentos informados" description="O Codex nunca confirma dinheiro: a confirmação é manual, com valor, data e auditoria." />
        <div className="mt-3 space-y-3">
          {awaiting.loading && !awaiting.data && <LoadingBlock />}
          {awaiting.error && <ErrorBox message={awaiting.error} onRetry={awaiting.reload} />}
          {awaiting.data?.length === 0 && <EmptyState title="Nenhum pagamento aguardando confirmação" />}
          {awaiting.data?.map((item) => <AwaitingCard key={item.paymentId} item={item} tokens={tokens!} onDone={reloadAll} />)}
        </div>
      </div>

      <div>
        <SectionTitle title="Transferências para Rafael" description="Atendimentos humanos abertos após informação de pagamento ou pedido do cliente." />
        <div className="mt-3 space-y-3">
          {handoffs.loading && !handoffs.data && <LoadingBlock />}
          {handoffs.error && <ErrorBox message={handoffs.error} onRetry={handoffs.reload} />}
          {handoffs.data?.length === 0 && <EmptyState title="Nenhuma transferência" />}
          {handoffs.data?.map((handoff) => <HandoffCard key={handoff.id} handoff={handoff} tokens={tokens!} onDone={reloadAll} />)}
        </div>
      </div>

      <Card className="overflow-hidden">
        <div className="p-4"><SectionTitle title="Histórico de pagamentos" /></div>
        <div className="overflow-x-auto">
          <table className={tableClass}>
            <thead><tr><th className={thClass}>Empresa/Lead</th><th className={thClass}>Tipo</th><th className={thClass}>Esperado</th><th className={thClass}>Informado</th><th className={thClass}>Confirmado</th><th className={thClass}>Status</th><th className={thClass}>Criado</th></tr></thead>
            <tbody>
              {payments.data?.map((payment) => (
                <tr key={payment.id}>
                  <td className={tdClass}>{payment.leadId?.slice(0, 18) ?? "—"}</td>
                  <td className={tdClass}>{payment.kind}</td>
                  <td className={tdClass}>{brl(payment.amountCents)}</td>
                  <td className={tdClass}>{brl(payment.reportedAmountCents)}</td>
                  <td className={tdClass}>{payment.confirmedAmountCents ? brl(payment.confirmedAmountCents) : "—"}</td>
                  <td className={tdClass}><Badge tone={statusTone(payment.status)}>{payment.status}</Badge></td>
                  <td className={`${tdClass} text-xs text-slate-400`}>{dateTime(payment.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="p-4"><SectionTitle title="Renovações" description="R$ 99,00 por ano, conferidas manualmente pelo Rafael." /></div>
        <div className="overflow-x-auto">
          <table className={tableClass}>
            <thead><tr><th className={thClass}>Domínio</th><th className={thClass}>Valor</th><th className={thClass}>Vencimento</th><th className={thClass}>Status</th><th className={thClass}>Pagamento</th></tr></thead>
            <tbody>
              {renewals.data?.map((renewal) => (
                <tr key={renewal.id}>
                  <td className={tdClass}>{renewal.domainId.slice(0, 18)}</td>
                  <td className={tdClass}>{brl(renewal.amountCents)}</td>
                  <td className={tdClass}>{dateOnly(renewal.dueAt)}</td>
                  <td className={tdClass}><Badge tone={statusTone(renewal.status)}>{titleCase(renewal.status)}</Badge></td>
                  <td className={tdClass}>{renewal.paymentId ?? "—"}</td>
                </tr>
              ))}
              {renewals.data?.length === 0 && <tr><td className={tdClass} colSpan={5}>Nenhuma renovação programada.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

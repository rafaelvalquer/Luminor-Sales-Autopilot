import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Badge, Button, Card, EmptyState, ErrorBox, LoadingBlock, Select, SectionTitle, statusTone } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dateTime, titleCase, truncate } from "../lib/format";
import { useApi } from "../lib/use-api";

export function Conversations() {
  const { tokens } = useAuth();
  const whatsapp = useApi(() => api.whatsappStatus(tokens!), [tokens]);
  const conversations = useApi(() => api.conversations(tokens!), [tokens]);
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [classificationDraft, setClassificationDraft] = useState("business");

  const detail = useApi(
    () => (selected ? api.conversationContext(tokens!, selected) : Promise.resolve(null)),
    [tokens, selected],
  );

  useEffect(() => {
    const timer = setInterval(whatsapp.reload, 5_000);
    return () => clearInterval(timer);
  }, [whatsapp.reload]);

  useEffect(() => {
    const qr = whatsapp.data?.qr;
    if (!qr) {
      setQrDataUrl(null);
      return;
    }
    let active = true;
    QRCode.toDataURL(qr, { margin: 1, width: 300 })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [whatsapp.data?.qr]);

  useEffect(() => {
    if (detail.data) setClassificationDraft(detail.data.lead.classification);
  }, [detail.data]);

  async function action(name: string, fn: () => Promise<unknown>) {
    setBusy(name);
    setActionError(null);
    try {
      await fn();
      conversations.reload();
      detail.reload();
      whatsapp.reload();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  }

  const status = whatsapp.data;
  const rows = (conversations.data ?? []).filter((row) => !filter || row.classification === filter || row.status === filter);

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <SectionTitle
          title="Conexão WhatsApp"
          description="Sessão local via whatsapp-web.js. O QR é exibido aqui e renovado automaticamente."
          action={
            <div className="flex gap-2">
              <Button variant="secondary" loading={busy === "start"} onClick={() => void action("start", () => api.whatsappStart(tokens!))}>
                Conectar
              </Button>
              <Button variant="ghost" loading={busy === "stop"} onClick={() => void action("stop", () => api.whatsappStop(tokens!))}>
                Desconectar
              </Button>
            </div>
          }
        />
        <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
          <Badge tone={statusTone(status?.state ?? "stopped")}>{status?.state ?? "desconhecido"}</Badge>
          <span className="text-xs text-slate-400">
            {status?.connectedAt ? `Conectado em ${dateTime(status.connectedAt)}` : "Sessão ainda não autenticada"}
          </span>
          {status?.lastError && <span className="text-xs text-rose-600">{status.lastError}</span>}
        </div>
        {qrDataUrl && (
          <div className="mt-4 flex flex-col items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <img src={qrDataUrl} alt="QR Code para conectar o WhatsApp" className="h-64 w-64" />
            <p className="text-xs text-amber-800">WhatsApp → Dispositivos conectados → Conectar dispositivo</p>
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        <Card className="flex max-h-[70vh] flex-col overflow-hidden">
          <div className="border-b border-slate-100 p-3">
            <Select value={filter} onChange={(event) => setFilter(event.target.value)}>
              <option value="">Todas as conversas</option>
              {["business", "existing_client", "unclassified", "personal"].map((value) => (
                <option key={value} value={value}>
                  {titleCase(value)}
                </option>
              ))}
              {["open", "human", "paused"].map((value) => (
                <option key={value} value={value}>
                  Status: {titleCase(value)}
                </option>
              ))}
            </Select>
          </div>
          <div className="scrollbar-thin flex-1 overflow-y-auto">
            {conversations.loading && !conversations.data && <div className="p-4"><LoadingBlock /></div>}
            {conversations.error && <div className="p-4"><ErrorBox message={conversations.error} onRetry={conversations.reload} /></div>}
            {rows.map((row) => (
              <button
                key={row.id}
                type="button"
                onClick={() => setSelected(row.id)}
                className={`block w-full border-b border-slate-100 px-4 py-3 text-left transition hover:bg-slate-50 ${
                  selected === row.id ? "bg-teal-50/60" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-semibold text-slate-800">{row.companyName}</p>
                  {row.unreadCount > 0 && <Badge tone="amber">{row.unreadCount}</Badge>}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <Badge tone={statusTone(row.classification)}>{row.classification}</Badge>
                  <Badge tone={statusTone(row.status)}>{row.status}</Badge>
                  {row.codexAccessBlocked && <Badge tone="red">bloqueada</Badge>}
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{truncate(row.summary ?? "sem resumo", 80)}</p>
                <p className="text-[11px] text-slate-400">{dateTime(row.lastMessageAt)}</p>
              </button>
            ))}
            {rows.length === 0 && !conversations.loading && (
              <p className="p-6 text-center text-sm text-slate-400">Nenhuma conversa.</p>
            )}
          </div>
        </Card>

        <Card className="min-h-[420px] p-5">
          {!selected && <EmptyState title="Selecione uma conversa" hint="O contexto, histórico e ações administrativas aparecem aqui." />}
          {selected && detail.loading && !detail.data && <LoadingBlock />}
          {selected && detail.error && <ErrorBox message={detail.error} onRetry={detail.reload} />}
          {detail.data && (
            <div>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-semibold">{detail.data.lead.companyName}</h3>
                  <p className="text-xs text-slate-400">
                    {detail.data.lead.phoneE164 ?? "sem telefone"} · {detail.data.lead.segment ?? "sem segmento"} ·{" "}
                    {detail.data.lead.city ?? "sem cidade"}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    <Badge tone={statusTone(detail.data.lead.classification)}>{detail.data.lead.classification}</Badge>
                    <Badge tone={statusTone(detail.data.conversation.status)}>{detail.data.conversation.status}</Badge>
                    <Badge tone={detail.data.lead.contactAuthorized ? "green" : "slate"}>
                      {detail.data.lead.contactAuthorized ? "contato autorizado" : "contato não autorizado"}
                    </Badge>
                    {detail.data.lead.doNotContact && <Badge tone="red">do_not_contact</Badge>}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" loading={busy === "assume"} onClick={() => void action("assume", () => api.assumeConversation(tokens!, detail.data!.conversation.id))}>
                    Assumir
                  </Button>
                  <Button variant="ghost" loading={busy === "return"} onClick={() => void action("return", () => api.returnConversation(tokens!, detail.data!.conversation.id))}>
                    Devolver ao Codex
                  </Button>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-3">
                <Select className="max-w-48" value={classificationDraft} onChange={(event) => setClassificationDraft(event.target.value)}>
                  {["business", "existing_client", "unclassified", "personal"].map((value) => (
                    <option key={value} value={value}>
                      {titleCase(value)}
                    </option>
                  ))}
                </Select>
                <Button
                  variant="secondary"
                  loading={busy === "classify"}
                  onClick={() =>
                    void action("classify", () =>
                      api.classifyLead(tokens!, detail.data!.lead.id, classificationDraft, "Classificação pelo painel"),
                    )
                  }
                >
                  Classificar
                </Button>
                <Button
                  variant={detail.data.lead.codexAccessBlocked ? "primary" : "danger"}
                  loading={busy === "block"}
                  onClick={() =>
                    void action("block", () =>
                      api.blockLeadAccess(
                        tokens!,
                        detail.data!.lead.id,
                        !detail.data!.lead.codexAccessBlocked,
                        "Ação do painel administrativo",
                      ),
                    )
                  }
                >
                  {detail.data.lead.codexAccessBlocked ? "Desbloquear Codex" : "Bloquear Codex"}
                </Button>
              </div>

              {actionError && <p className="mt-3 text-sm text-rose-600">{actionError}</p>}

              <div className="scrollbar-thin mt-4 max-h-[46vh] space-y-2 overflow-y-auto rounded-xl bg-slate-50 p-4">
                {detail.data.messages.map((message) => (
                  <div
                    key={message.id}
                    className={`max-w-[85%] rounded-2xl px-4 py-2 text-sm ${
                      message.direction === "inbound"
                        ? "bg-white text-slate-700 shadow-sm"
                        : "ml-auto bg-teal-600 text-white"
                    }`}
                  >
                    <p className="whitespace-pre-wrap break-words">{message.body}</p>
                    {message.mediaType && <p className="mt-1 text-[10px] opacity-70">[mídia: {message.mediaType}]</p>}
                    <p className="mt-1 text-[10px] opacity-60">
                      {dateTime(message.at)} · {message.status}
                      {message.sentBy ? ` · ${message.sentBy}` : ""}
                    </p>
                    {message.untrusted && message.riskFlags.length > 0 && (
                      <p className="mt-1 text-[10px] font-semibold text-amber-600">flags: {message.riskFlags.join(", ")}</p>
                    )}
                  </div>
                ))}
                {detail.data.messages.length === 0 && <p className="text-center text-sm text-slate-400">Sem mensagens.</p>}
              </div>
              <p className="mt-3 text-[11px] text-slate-400">{detail.data.contentTrustNote}</p>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

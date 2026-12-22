export interface Tokens {
  operator: string;
  admin: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type Kind = "admin" | "operator";

async function request<T>(
  path: string,
  tokens: Tokens,
  options: { method?: string; body?: unknown; kind?: Kind } = {},
): Promise<T> {
  const kind = options.kind ?? "admin";
  const headers: Record<string, string> = {};
  headers[kind === "admin" ? "x-admin-token" : "x-operator-token"] =
    kind === "admin" ? tokens.admin : tokens.operator;
  if (options.body !== undefined) headers["content-type"] = "application/json";

  const response = await fetch(path, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new ApiError(response.status, text.slice(0, 400) || response.statusText);
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) return (await response.json()) as T;
  return (await response.text()) as T;
}

function queryString(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

import type {
  AuditEntry,
  AwaitingPayment,
  BackupEntry,
  CampaignProgress,
  CampaignReport,
  Conversation,
  ConversationContext,
  Diagnostics,
  Handoff,
  Lead,
  Overview,
  Payment,
  ReferenceSite,
  Renewal,
  SettingsPayload,
  SiteWithBuilds,
  WhatsAppStatus,
} from "./types";

export const api = {
  // Operação
  settings: (tokens: Tokens) => request<SettingsPayload>("/internal/settings", tokens),
  pause: (tokens: Tokens, reason: string) =>
    request<SettingsPayload["automation"]>("/internal/automation/pause", tokens, { method: "POST", body: { reason }, kind: "operator" }),
  resume: (tokens: Tokens) =>
    request<SettingsPayload["automation"]>("/internal/automation/resume", tokens, { method: "POST", kind: "operator" }),
  updatePix: (tokens: Tokens, keyType: string, key: string) =>
    request<SettingsPayload["pix"]>("/internal/settings/pix", tokens, { method: "PUT", body: { keyType, key } }),

  // WhatsApp
  whatsappStatus: (tokens: Tokens) => request<WhatsAppStatus>("/internal/whatsapp/status", tokens, { kind: "operator" }),
  whatsappStart: (tokens: Tokens) => request<WhatsAppStatus>("/internal/whatsapp/start", tokens, { method: "POST", kind: "operator" }),
  whatsappStop: (tokens: Tokens) => request<WhatsAppStatus>("/internal/whatsapp/stop", tokens, { method: "POST", kind: "operator" }),

  // Dashboard
  overview: (tokens: Tokens) => request<Overview>("/internal/admin/overview", tokens),
  leads: (tokens: Tokens, filters: { search?: string; status?: string; classification?: string; limit?: number } = {}) =>
    request<Lead[]>(`/internal/admin/leads${queryString(filters)}`, tokens),
  campaigns: (tokens: Tokens) => request<CampaignProgress[]>("/internal/admin/campaigns", tokens),
  campaignReport: (tokens: Tokens, campaignId: string) =>
    request<CampaignReport>(`/internal/admin/campaigns/${campaignId}/report`, tokens),
  setCampaignStatus: (tokens: Tokens, campaignId: string, status: string) =>
    request<unknown>(`/internal/admin/campaigns/${campaignId}/status`, tokens, { method: "POST", body: { status } }),
  conversations: (tokens: Tokens) => request<Conversation[]>("/internal/admin/conversations", tokens),
  conversationContext: (tokens: Tokens, conversationId: string) =>
    request<ConversationContext>(`/internal/admin/conversations/${conversationId}/context`, tokens),
  assumeConversation: (tokens: Tokens, conversationId: string) =>
    request<Conversation>(`/internal/admin/conversations/${conversationId}/assume`, tokens, { method: "POST" }),
  returnConversation: (tokens: Tokens, conversationId: string) =>
    request<Conversation>(`/internal/admin/conversations/${conversationId}/return-to-codex`, tokens, { method: "POST" }),
  classifyLead: (tokens: Tokens, leadId: string, classification: string, note?: string) =>
    request<Lead>(`/internal/admin/leads/${leadId}/classification`, tokens, {
      method: "POST",
      body: { classification, note },
    }),
  blockLeadAccess: (tokens: Tokens, leadId: string, blocked: boolean, reason?: string) =>
    request<Lead>(`/internal/admin/leads/${leadId}/codex-access`, tokens, {
      method: "POST",
      body: { blocked, reason },
    }),
  sites: (tokens: Tokens) => request<SiteWithBuilds[]>("/internal/admin/sites", tokens),
  renewals: (tokens: Tokens) => request<Renewal[]>("/internal/admin/renewals", tokens),
  payments: (tokens: Tokens, status?: string) =>
    request<Payment[]>(`/internal/admin/payments${queryString({ status })}`, tokens),
  awaitingPayments: (tokens: Tokens) =>
    request<AwaitingPayment[]>("/internal/admin/payments/awaiting-confirmation", tokens),
  confirmPayment: (tokens: Tokens, paymentId: string, receivedAmountCents?: number, note?: string) =>
    request<Payment>(`/internal/admin/payments/${paymentId}/confirm`, tokens, {
      method: "POST",
      body: { receivedAmountCents, note },
    }),
  rejectPayment: (tokens: Tokens, paymentId: string, reason: string) =>
    request<Payment>(`/internal/admin/payments/${paymentId}/reject`, tokens, { method: "POST", body: { reason } }),
  handoffs: (tokens: Tokens, status?: string) =>
    request<Handoff[]>(`/internal/admin/handoffs${queryString({ status })}`, tokens),
  acceptHandoff: (tokens: Tokens, handoffId: string) =>
    request<Handoff>(`/internal/admin/handoffs/${handoffId}/accept`, tokens, { method: "POST" }),
  returnHandoff: (tokens: Tokens, handoffId: string) =>
    request<Handoff>(`/internal/admin/handoffs/${handoffId}/return`, tokens, { method: "POST" }),
  audit: (tokens: Tokens, limit = 50) => request<AuditEntry[]>(`/internal/admin/audit${queryString({ limit })}`, tokens),
  referenceSites: (tokens: Tokens) => request<ReferenceSite[]>("/internal/admin/reference-sites", tokens),
  diagnostics: (tokens: Tokens) => request<Diagnostics>("/internal/admin/diagnostics", tokens),
  backups: (tokens: Tokens) => request<BackupEntry[]>("/internal/admin/maintenance/backups", tokens),
  runBackup: (tokens: Tokens) =>
    request<{ path: string }>("/internal/admin/maintenance/backup", tokens, { method: "POST" }),
};

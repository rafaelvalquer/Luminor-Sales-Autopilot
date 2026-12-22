import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/**
 * Schema SQLite do Luminor Sales Autopilot (Drizzle ORM).
 * Convenções:
 * - ids com prefixo de entidade;
 * - timestamps em epoch milissegundos;
 * - dinheiro em centavos (integer);
 * - JSON em colunas *_json, validado na borda.
 */

function timestamps() {
  return {
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  };
}

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const campaigns = sqliteTable(
  "campaigns",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    status: text("status").notNull().default("active"),
    targetCity: text("target_city"),
    targetState: text("target_state"),
    targetSegment: text("target_segment"),
    /** Campo legado: mantido para compatibilidade. A meta operacional é goalConversations. */
    goalLeads: integer("goal_leads").notNull().default(0),
    /** "conversations": meta = conversas comerciais efetivamente estabelecidas. */
    goalKind: text("goal_kind").notNull().default("conversations"),
    goalConversations: integer("goal_conversations").notNull().default(0),
    limitsJson: text("limits_json").notNull().default("{}"),
    progressJson: text("progress_json").notNull().default("{}"),
    outcome: text("outcome"),
    outcomeReason: text("outcome_reason"),
    lastCheckpointAt: integer("last_checkpoint_at"),
    notes: text("notes"),
    ...timestamps(),
  },
  (t) => [index("campaigns_status_idx").on(t.status)],
);

/** Checkpoint por lead dentro de uma campanha comercial (retomável após reinício). */
export const campaignLeads = sqliteTable(
  "campaign_leads",
  {
    id: text("id").primaryKey(),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id),
    leadId: text("lead_id")
      .notNull()
      .references(() => leads.id),
    stage: text("stage").notNull().default("company_found"),
    checkpointJson: text("checkpoint_json").notNull().default("{}"),
    /** Momento em que a conversa comercial foi estabelecida (conta na meta uma única vez). */
    establishedAt: integer("established_at"),
    firstResponseAt: integer("first_response_at"),
    lastContactAt: integer("last_contact_at"),
    attemptCount: integer("attempt_count").notNull().default(0),
    lastError: text("last_error"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("campaign_leads_uq").on(t.campaignId, t.leadId),
    index("campaign_leads_stage_idx").on(t.campaignId, t.stage),
  ],
);

export const leads = sqliteTable(
  "leads",
  {
    id: text("id").primaryKey(),
    campaignId: text("campaign_id").references(() => campaigns.id),
    companyName: text("company_name").notNull(),
    contactName: text("contact_name"),
    phoneE164: text("phone_e164"),
    whatsappId: text("whatsapp_id"),
    email: text("email"),
    city: text("city"),
    state: text("state"),
    segment: text("segment"),
    websiteUrl: text("website_url"),
    hasWebsite: integer("has_website", { mode: "boolean" }).notNull().default(false),
    instagramUrl: text("instagram_url"),
    googleBusinessUrl: text("google_business_url"),
    source: text("source").notNull(),
    sourceUrl: text("source_url"),
    evidenceJson: text("evidence_json").notNull().default("{}"),
    leadScore: integer("lead_score").notNull().default(0),
    scoreBreakdownJson: text("score_breakdown_json").notNull().default("[]"),
    status: text("status").notNull().default("new"),
    contactAuthorized: integer("contact_authorized", { mode: "boolean" }).notNull().default(false),
    consentSource: text("consent_source"),
    consentAt: integer("consent_at"),
    doNotContact: integer("do_not_contact", { mode: "boolean" }).notNull().default(false),
    doNotContactReason: text("do_not_contact_reason"),
    /** unknown | unverified | available | invalid (verificação real do canal). */
    whatsappStatus: text("whatsapp_status").notNull().default("unknown"),
    whatsappCheckedAt: integer("whatsapp_checked_at"),
    lastContactAt: integer("last_contact_at"),
    classification: text("classification").notNull().default("business"),
    codexAccessBlocked: integer("codex_access_blocked", { mode: "boolean" }).notNull().default(false),
    codexAccessBlockedReason: text("codex_access_blocked_reason"),
    dedupeKey: text("dedupe_key").notNull(),
    notes: text("notes"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("leads_dedupe_key_uq").on(t.dedupeKey),
    index("leads_status_idx").on(t.status),
    index("leads_campaign_idx").on(t.campaignId),
    index("leads_score_idx").on(t.leadScore),
  ],
);

export const conversations = sqliteTable(
  "conversations",
  {
    id: text("id").primaryKey(),
    leadId: text("lead_id")
      .notNull()
      .references(() => leads.id),
    channel: text("channel").notNull().default("whatsapp"),
    status: text("status").notNull().default("open"),
    pauseReason: text("pause_reason"),
    summary: text("summary"),
    lastMessageAt: integer("last_message_at"),
    unreadCount: integer("unread_count").notNull().default(0),
    assignedTo: text("assigned_to").notNull().default("codex"),
    externalChatId: text("external_chat_id"),
    handoffAt: integer("handoff_at"),
    handoffReason: text("handoff_reason"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("conversations_lead_channel_uq").on(t.leadId, t.channel),
    index("conversations_status_idx").on(t.status),
  ],
);

export const messages = sqliteTable(
  "messages",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id),
    leadId: text("lead_id")
      .notNull()
      .references(() => leads.id),
    direction: text("direction").notNull(),
    channel: text("channel").notNull().default("whatsapp"),
    externalId: text("external_id"),
    body: text("body").notNull(),
    mediaType: text("media_type"),
    mediaPath: text("media_path"),
    status: text("status").notNull().default("received"),
    /** Classificação da resposta inbound: human_interest, auto_reply, absence, bot, invalid_number, opt_out... */
    responseKind: text("response_kind"),
    responseMetaJson: text("response_meta_json").notNull().default("{}"),
    /** Confirmação de entrega/leitura do provedor: none | sent | delivered | read | failed. */
    deliveryStatus: text("delivery_status").notNull().default("none"),
    deliveryUpdatedAt: integer("delivery_updated_at"),
    isUntrusted: integer("is_untrusted", { mode: "boolean" }).notNull().default(true),
    riskFlagsJson: text("risk_flags_json").notNull().default("[]"),
    sentBy: text("sent_by"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("messages_channel_external_uq").on(t.channel, t.externalId),
    index("messages_conversation_idx").on(t.conversationId, t.createdAt),
    index("messages_lead_idx").on(t.leadId),
  ],
);

export const deals = sqliteTable(
  "deals",
  {
    id: text("id").primaryKey(),
    leadId: text("lead_id")
      .notNull()
      .references(() => leads.id),
    campaignId: text("campaign_id").references(() => campaigns.id),
    stage: text("stage").notNull().default("draft"),
    modality: text("modality"),
    totalCents: integer("total_cents").notNull().default(29700),
    paidCents: integer("paid_cents").notNull().default(0),
    clientApprovedAt: integer("client_approved_at"),
    status: text("status").notNull().default("open"),
    lostReason: text("lost_reason"),
    ...timestamps(),
  },
  (t) => [index("deals_lead_idx").on(t.leadId), index("deals_stage_idx").on(t.stage)],
);

export const sites = sqliteTable(
  "sites",
  {
    id: text("id").primaryKey(),
    leadId: text("lead_id")
      .notNull()
      .references(() => leads.id),
    dealId: text("deal_id").references(() => deals.id),
    name: text("name").notNull(),
    templateFamily: text("template_family"),
    brandProfileJson: text("brand_profile_json").notNull().default("{}"),
    contentJson: text("content_json").notNull().default("{}"),
    version: integer("version").notNull().default(1),
    outputPath: text("output_path"),
    buildStatus: text("build_status").notNull().default("pending"),
    lastBuildAt: integer("last_build_at"),
    lastBuildError: text("last_build_error"),
    deployStatus: text("deploy_status").notNull().default("none"),
    netlifySiteId: text("netlify_site_id"),
    previewUrl: text("preview_url"),
    stagingUrl: text("staging_url"),
    productionUrl: text("production_url"),
    indexable: integer("indexable", { mode: "boolean" }).notNull().default(false),
    ...timestamps(),
  },
  (t) => [index("sites_lead_idx").on(t.leadId)],
);

/** Builds imutáveis por ambiente (demo/staging/produção), com manifesto de arquivos. */
export const siteBuilds = sqliteTable(
  "site_builds",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id),
    environment: text("environment").notNull(),
    version: integer("version").notNull(),
    contentHash: text("content_hash").notNull(),
    brandHash: text("brand_hash").notNull(),
    status: text("status").notNull().default("building"),
    outputPath: text("output_path"),
    manifestJson: text("manifest_json").notNull().default("{}"),
    qualityJson: text("quality_json").notNull().default("{}"),
    error: text("error"),
    createdAt: integer("created_at").notNull(),
    finishedAt: integer("finished_at"),
  },
  (t) => [index("site_builds_site_idx").on(t.siteId, t.environment, t.createdAt)],
);

/** Perfil de identidade visual por lead, com versionamento e status de validação. */
export const brandProfiles = sqliteTable(
  "brand_profiles",
  {
    id: text("id").primaryKey(),
    leadId: text("lead_id")
      .notNull()
      .references(() => leads.id),
    version: integer("version").notNull().default(1),
    status: text("status").notNull().default("draft"),
    profileJson: text("profile_json").notNull(),
    ...timestamps(),
  },
  (t) => [uniqueIndex("brand_profiles_lead_uq").on(t.leadId)],
);

export const payments = sqliteTable(
  "payments",
  {
    id: text("id").primaryKey(),
    dealId: text("deal_id").references(() => deals.id),
    leadId: text("lead_id").references(() => leads.id),
    kind: text("kind").notNull(),
    method: text("method").notNull().default("pix"),
    amountCents: integer("amount_cents").notNull(),
    reportedAmountCents: integer("reported_amount_cents"),
    confirmedAmountCents: integer("confirmed_amount_cents"),
    status: text("status").notNull().default("pending"),
    dueDate: text("due_date"),
    reportedAt: integer("reported_at"),
    reportedNote: text("reported_note"),
    proofPath: text("proof_path"),
    confirmedAt: integer("confirmed_at"),
    confirmedBy: text("confirmed_by"),
    rejectedAt: integer("rejected_at"),
    rejectedBy: text("rejected_by"),
    rejectionReason: text("rejection_reason"),
    idempotencyKey: text("idempotency_key").notNull(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("payments_idempotency_uq").on(t.idempotencyKey),
    index("payments_deal_idx").on(t.dealId),
    index("payments_status_idx").on(t.status),
  ],
);

export const domains = sqliteTable(
  "domains",
  {
    id: text("id").primaryKey(),
    leadId: text("lead_id")
      .notNull()
      .references(() => leads.id),
    fqdn: text("fqdn").notNull(),
    registrar: text("registrar").notNull().default("manual"),
    status: text("status").notNull().default("planned"),
    netlifyLinked: integer("netlify_linked", { mode: "boolean" }).notNull().default(false),
    httpsValid: integer("https_valid", { mode: "boolean" }).notNull().default(false),
    registeredAt: integer("registered_at"),
    expiresAt: integer("expires_at"),
    autoRenew: integer("auto_renew", { mode: "boolean" }).notNull().default(false),
    dnsJson: text("dns_json").notNull().default("{}"),
    notes: text("notes"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("domains_fqdn_uq").on(t.fqdn), index("domains_lead_idx").on(t.leadId)],
);

export const renewals = sqliteTable(
  "renewals",
  {
    id: text("id").primaryKey(),
    domainId: text("domain_id")
      .notNull()
      .references(() => domains.id),
    amountCents: integer("amount_cents").notNull().default(9900),
    status: text("status").notNull().default("scheduled"),
    dueAt: integer("due_at").notNull(),
    paymentId: text("payment_id").references(() => payments.id),
    ...timestamps(),
  },
  (t) => [index("renewals_due_idx").on(t.status, t.dueAt)],
);

/** Transferências de atendimento Codex → Rafael com resumo persistido. */
export const handoffs = sqliteTable(
  "handoffs",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id),
    dealId: text("deal_id").references(() => deals.id),
    leadId: text("lead_id")
      .notNull()
      .references(() => leads.id),
    kind: text("kind").notNull(),
    status: text("status").notNull().default("pending"),
    reason: text("reason"),
    summaryJson: text("summary_json").notNull().default("{}"),
    createdAt: integer("created_at").notNull(),
    acceptedAt: integer("accepted_at"),
    resolvedAt: integer("resolved_at"),
    resolvedBy: text("resolved_by"),
  },
  (t) => [
    index("handoffs_status_idx").on(t.status),
    index("handoffs_conversation_idx").on(t.conversationId),
  ],
);

export const tasks = sqliteTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    type: text("type").notNull(),
    payloadJson: text("payload_json").notNull().default("{}"),
    status: text("status").notNull().default("pending"),
    priority: integer("priority").notNull().default(50),
    dueAt: integer("due_at"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    lastError: text("last_error"),
    lockedBy: text("locked_by"),
    leaseToken: text("lease_token"),
    leaseExpiresAt: integer("lease_expires_at"),
    heartbeatAt: integer("heartbeat_at"),
    dedupeKey: text("dedupe_key"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("tasks_dedupe_uq").on(t.dedupeKey),
    index("tasks_status_idx").on(t.status, t.priority, t.dueAt),
  ],
);

export const auditLog = sqliteTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    detailJson: text("detail_json").notNull().default("{}"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("audit_entity_idx").on(t.entityType, t.entityId),
    index("audit_created_idx").on(t.createdAt),
  ],
);

export const idempotencyKeys = sqliteTable("idempotency_keys", {
  key: text("key").primaryKey(),
  operation: text("operation").notNull(),
  resultJson: text("result_json"),
  createdAt: integer("created_at").notNull(),
});

export const events = sqliteTable(
  "events",
  {
    id: text("id").primaryKey(),
    type: text("type").notNull(),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    payloadJson: text("payload_json").notNull().default("{}"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("events_type_idx").on(t.type), index("events_created_idx").on(t.createdAt)],
);

/**
 * Histórico de verificação de número no WhatsApp.
 * Uma verificação NUNCA é um contato comercial: registra apenas se o canal existe.
 */
export const whatsappChecks = sqliteTable(
  "whatsapp_checks",
  {
    id: text("id").primaryKey(),
    leadId: text("lead_id").references(() => leads.id),
    phoneE164: text("phone_e164").notNull(),
    /** available | invalid | unverified */
    state: text("state").notNull(),
    source: text("source").notNull().default("channel"),
    evidenceJson: text("evidence_json").notNull().default("{}"),
    checkedAt: integer("checked_at").notNull(),
  },
  (t) => [
    index("whatsapp_checks_lead_idx").on(t.leadId, t.checkedAt),
    index("whatsapp_checks_phone_idx").on(t.phoneE164, t.checkedAt),
  ],
);

/** Lotes de prospecção contínua por campanha (limites e retomada). */
export const campaignBatches = sqliteTable(
  "campaign_batches",
  {
    id: text("id").primaryKey(),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id),
    source: text("source").notNull(),
    city: text("city"),
    segment: text("segment"),
    requestedLimit: integer("requested_limit").notNull().default(0),
    found: integer("found").notNull().default(0),
    qualified: integer("qualified").notNull().default(0),
    duplicates: integer("duplicates").notNull().default(0),
    skipped: integer("skipped").notNull().default(0),
    registered: integer("registered").notNull().default(0),
    addedToCampaign: integer("added_to_campaign").notNull().default(0),
    /** completed | failed | limit_reached */
    status: text("status").notNull().default("completed"),
    error: text("error"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("campaign_batches_campaign_idx").on(t.campaignId, t.createdAt)],
);

/** Trilha append-only do funil: cada evento sustenta relatórios e retomada. */
export const campaignActivity = sqliteTable(
  "campaign_activity",
  {
    id: text("id").primaryKey(),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id),
    campaignLeadId: text("campaign_lead_id"),
    leadId: text("lead_id"),
    type: text("type").notNull(),
    fromStage: text("from_stage"),
    toStage: text("to_stage"),
    detailJson: text("detail_json").notNull().default("{}"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("campaign_activity_campaign_idx").on(t.campaignId, t.createdAt),
    index("campaign_activity_lead_idx").on(t.leadId, t.createdAt),
  ],
);

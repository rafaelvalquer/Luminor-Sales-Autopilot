/** Tipos das respostas da API local (somente os campos usados pelo painel). */

export interface Lead {
  id: string;
  companyName: string;
  contactName: string | null;
  phoneE164: string | null;
  whatsappId: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
  segment: string | null;
  websiteUrl: string | null;
  instagramUrl: string | null;
  source: string;
  sourceUrl: string | null;
  evidenceJson: string;
  leadScore: number;
  status: string;
  contactAuthorized: boolean;
  consentSource: string | null;
  doNotContact: boolean;
  doNotContactReason: string | null;
  classification: string;
  codexAccessBlocked: boolean;
  codexAccessBlockedReason: string | null;
  notes: string | null;
  updatedAt: number;
}

export interface Conversation {
  id: string;
  leadId: string;
  companyName: string;
  classification: string;
  codexAccessBlocked: boolean;
  channel: string;
  status: string;
  assignedTo: string;
  pauseReason: string | null;
  handoffAt: number | null;
  handoffReason: string | null;
  unreadCount: number;
  lastMessageAt: number | null;
  summary: string | null;
}

export interface Message {
  id: string;
  direction: "inbound" | "outbound";
  body: string;
  mediaType: string | null;
  mediaPath: string | null;
  status: string;
  externalId: string | null;
  sentBy: string | null;
  at: number;
  untrusted: boolean;
  riskFlags: string[];
}

export interface ConversationContext {
  conversation: Conversation & { externalChatId: string | null };
  lead: Lead;
  messages: Message[];
  contentTrustNote: string;
}

export interface Overview {
  totalLeads: number;
  activeCampaigns: number;
  sitesCreated: number;
  sitesPublished: number;
  contactsMade: number;
  responsesReceived: number;
  conversationsEstablished: number;
  negotiationsInProgress: number;
  reportedPayments: number;
  salesConfirmed: number;
  revenueConfirmedCents: number;
  potentialRevenueCents: number;
  conversionRate: number | null;
  pendingHandoffs: number;
  pendingTasks: number;
  recentActivity: Array<{ id: string; actor: string; action: string; entityType: string | null; entityId: string | null; createdAt: number }>;
}

export interface CampaignGoalStatus {
  goal: number;
  established: number;
  remaining: number;
  awaitingResponse: number;
  inProgress: number;
  discarded: number;
  refused: number;
  invalidContacts: number;
  goalReached: boolean;
  shouldSearchMore: boolean;
  shouldProcessResponses: boolean;
  outcome: string;
  recommendation: string;
}

export interface CampaignProgress {
  campaign: {
    id: string;
    name: string;
    status: string;
    targetCity: string | null;
    targetSegment: string | null;
    goalLeads: number;
    goalConversations: number;
    outcome: string | null;
    outcomeReason: string | null;
  };
  goal: CampaignGoalStatus;
  goalConversations: number;
  goalLeads: number;
  established: number;
  remaining: number;
  awaitingResponse: number;
  discarded: number;
  refused: number;
  invalidContacts: number;
  total: number;
  active: number;
  won: number;
  lost: number;
  blocked: number;
  waitingHuman: number;
  blockedLeads: Array<{ leadId: string; stage: string; reason: string }>;
  counts: Record<string, number>;
  limits: {
    limits: Record<string, number>;
    usage: Record<string, number>;
    reached: Array<{ limit: string; used: number; max: number }>;
    exhausted: boolean;
  };
}

export interface CampaignReport {
  goal: CampaignGoalStatus;
  prospecting: {
    companiesResearched: number;
    companiesQualified: number;
    duplicates: number;
    skipped: number;
    registeredInCrm: number;
    phonesFound: number;
    whatsappAvailable: number;
    whatsappInvalid: number;
    authorizedContacts: number;
    batches: number;
  };
  contact: {
    messagesSent: number;
    messagesDelivered: number;
    messagesRead: number;
    messagesFailed: number;
    leadsContacted: number;
    humanResponses: number;
    automaticResponses: number;
    responseRate: number | null;
  };
  conversations: { established: number; awaitingResponse: number; humanResponseLeads: number; conversionRate: number | null };
  negotiation: {
    open: number;
    proposalAccepted: number;
    pixSent: number;
    paymentsReported: number;
    awaitingConfirmation: number;
    refusals: number;
    invalidContacts: number;
    discarded: number;
  };
  sales: {
    confirmed: number;
    dealsDelivered: number;
    potentialRevenueCents: number;
    confirmedRevenueCents: number;
  };
  sites: { developed: number; published: number };
  counts: Record<string, number>;
}

export interface SiteRow {
  id: string;
  leadId: string;
  dealId: string | null;
  name: string;
  templateFamily: string | null;
  buildStatus: string;
  deployStatus: string;
  netlifySiteId: string | null;
  previewUrl: string | null;
  stagingUrl: string | null;
  productionUrl: string | null;
  indexable: boolean;
  version: number;
  outputPath: string | null;
  updatedAt: number;
}

export interface SiteBuild {
  id: string;
  siteId: string;
  environment: "demo" | "staging" | "production";
  version: number;
  status: string;
  outputPath: string | null;
  error: string | null;
  createdAt: number;
  finishedAt: number | null;
}

export interface SiteWithBuilds {
  site: SiteRow;
  builds: SiteBuild[];
}

export interface Payment {
  id: string;
  dealId: string | null;
  leadId: string | null;
  kind: string;
  method: string;
  amountCents: number;
  reportedAmountCents: number | null;
  confirmedAmountCents: number | null;
  status: string;
  reportedAt: number | null;
  reportedNote: string | null;
  proofPath: string | null;
  confirmedAt: number | null;
  confirmedBy: string | null;
  rejectedAt: number | null;
  rejectionReason: string | null;
  createdAt: number;
}

export interface HandoffSummary {
  companyName: string;
  contactName: string | null;
  phone: string | null;
  segment: string | null;
  city: string | null;
  demoUrl: string | null;
  negotiationSummary: string[];
  contractedValue: string | null;
  modality: string | null;
  reportedAmount: string;
  proofReceived: boolean;
  requestedChanges: string[];
  pendingItems: string[];
  nextActions: string[];
}

export interface Handoff {
  id: string;
  conversationId: string;
  dealId: string | null;
  leadId: string;
  companyName: string;
  kind: string;
  status: string;
  reason: string | null;
  createdAt: number;
  acceptedAt: number | null;
  resolvedAt: number | null;
  summary: HandoffSummary;
}

export interface AwaitingPayment {
  paymentId: string;
  dealId: string;
  leadId: string;
  companyName: string;
  phone: string | null;
  stage: string;
  modality: string | null;
  expectedCents: number;
  reportedCents: number;
  reportedAmount: string;
  proofReceived: boolean;
  reportedAt: number | null;
  note: string | null;
}

export interface Renewal {
  id: string;
  domainId: string;
  amountCents: number;
  status: string;
  dueAt: number;
  paymentId: string | null;
}

export interface SettingsPayload {
  automation: { paused: boolean; reason: string | null; updatedAt: number | null };
  pix: { keyType: string; key: string | null; configured: boolean };
}

export interface WhatsAppStatus {
  enabled?: boolean;
  state: string;
  qr: string | null;
  lastError: string | null;
  connectedAt: number | null;
  updatedAt: number;
  workerRunning?: boolean;
}

export interface Diagnostics {
  env: Record<string, string | number>;
  configured: Record<string, boolean>;
  automation: { paused: boolean; reason: string | null };
  whatsapp: WhatsAppStatus | null;
  siteFactoryInstalled: boolean;
  dashboardBuilt: boolean;
}

export interface ReferenceSite {
  family: string;
  label: string;
  demoUrl: string;
  desktopScreenshot: string | null;
  mobileScreenshot: string | null;
}

export interface AuditEntry {
  id: string;
  actor: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  detailJson: string;
  createdAt: number;
}

export interface BackupEntry {
  name: string;
  size: number;
  modifiedAt: number;
}

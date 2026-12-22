import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { normalizePhoneE164BR } from "../../core/phone.js";
import type { Services } from "../../services/app.js";
import type { InboundWhatsAppMessage } from "./channel.js";

const MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "video/mp4": "mp4",
  "application/pdf": "pdf",
  "text/plain": "txt",
};

function extensionFor(mimeType: string): string {
  return MIME_EXTENSIONS[mimeType] ?? "bin";
}

function safeName(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120);
}

/** Salva mídia inbound em disco (fora do git) e devolve o caminho. */
export function saveInboundMedia(
  mediaDir: string,
  input: { conversationId: string; messageId: string; mimeType: string; base64: string },
): string {
  const dir = join(mediaDir, safeName(input.conversationId));
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${safeName(input.messageId)}.${extensionFor(input.mimeType)}`);
  writeFileSync(path, Buffer.from(input.base64, "base64"));
  return path;
}

export interface IngestResult {
  ignored?: "group" | "no_phone";
  duplicate?: boolean;
  leadId?: string;
  conversationId?: string;
  messageId?: string;
  optOut?: boolean;
}

export interface IngestionDeps {
  services: Services;
  mediaDir: string;
}

/**
 * Converte mensagem do WhatsApp em estado persistente do CRM.
 * Funciona sem o Codex: o processo da API mantém a sessão e grava tudo no SQLite.
 */
export async function ingestWhatsAppMessage(
  deps: IngestionDeps,
  message: InboundWhatsAppMessage,
): Promise<IngestResult> {
  const { services } = deps;
  if (message.isGroup) return { ignored: "group" };

  const phone = message.fromPhone ?? normalizePhoneE164BR(message.chatId.split("@")[0] ?? "");
  if (!phone) return { ignored: "no_phone" };

  let lead = services.leads.findByPhone(phone);
  if (!lead) {
    lead = services.leads.upsert({
      companyName: `Contato WhatsApp ${phone}`,
      phone,
      whatsappId: phone,
      source: "whatsapp_inbound",
      classification: "unclassified",
      contactAuthorized: false,
      notes:
        "Contato recebido pelo WhatsApp. Aguarda classificação administrativa antes de qualquer resposta automática.",
    });
  }

  const conversation = services.conversations.ensureConversation(lead.id);

  let mediaPath: string | undefined;
  let mediaType: string | undefined;
  if (message.media) {
    mediaType = message.media.mimeType;
    mediaPath = saveInboundMedia(deps.mediaDir, {
      conversationId: conversation.id,
      messageId: message.externalId,
      mimeType: message.media.mimeType,
      base64: message.media.base64,
    });
  }

  const result = services.conversations.ingestInbound({
    leadId: lead.id,
    externalId: message.externalId,
    externalChatId: message.chatId,
    body: message.body,
    ...(mediaType ? { mediaType } : {}),
    ...(mediaPath ? { mediaPath } : {}),
    receivedAt: message.timestamp,
  });

  // Com o Codex fechado a mensagem já fica persistida; o funil é reconciliado
  // quando a campanha processar a resposta (sem contar automáticas como contato).
  if (!result.duplicate) {
    try {
      services.campaignRunner.recordInboundMessage({ leadId: lead.id, messageId: result.message.id });
    } catch {
      // A ingestão da mensagem não pode falhar por causa do bookkeeping da campanha.
    }
  }

  return {
    duplicate: result.duplicate,
    leadId: lead.id,
    conversationId: result.conversation.id,
    messageId: result.message.id,
    optOut: result.optOut,
  };
}

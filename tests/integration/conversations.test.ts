import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

describe("conversas e mensagens (integração SQLite)", () => {
  let ctx: TestServices;

  beforeEach(() => {
    ctx = createTestServices();
  });

  afterEach(() => {
    ctx.close();
  });

  function createAuthorizedLead() {
    return ctx.services.leads.upsert({
      companyName: "Clínica Sorriso",
      phone: "11988887777",
      whatsappId: "11988887777",
      source: "manual",
      contactAuthorized: true,
      consentSource: "lead pediu orçamento",
    });
  }

  it("armazena mensagem recebida sanitizada e deduplica por externalId", () => {
    const lead = createAuthorizedLead();
    const first = ctx.services.conversations.ingestInbound({
      leadId: lead.id,
      externalId: "wamid.001",
      body: "Bom dia!\r\nQuanto custa o site?\u0000",
    });
    expect(first.duplicate).toBe(false);
    expect(first.message.body).toBe("Bom dia!\nQuanto custa o site?");
    expect(first.conversation.unreadCount).toBe(1);

    const second = ctx.services.conversations.ingestInbound({
      leadId: lead.id,
      externalId: "wamid.001",
      body: "Bom dia!\r\nQuanto custa o site?\u0000",
    });
    expect(second.duplicate).toBe(true);
    expect(second.message.id).toBe(first.message.id);
    expect(ctx.services.conversations.getConversation(first.conversation.id).unreadCount).toBe(1);
  });

  it("marca do_not_contact e pausa ao detectar pedido de interrupção", () => {
    const lead = createAuthorizedLead();
    const result = ctx.services.conversations.ingestInbound({
      leadId: lead.id,
      externalId: "wamid.optout",
      body: "Pare de me mandar mensagens, por favor",
    });
    expect(result.optOut).toBe(true);
    const updatedLead = ctx.services.leads.get(lead.id);
    expect(updatedLead.doNotContact).toBe(true);
    expect(updatedLead.contactAuthorized).toBe(false);
    expect(ctx.services.conversations.getConversation(result.conversation.id).status).toBe("paused");
    expect(() =>
      ctx.services.conversations.queueReply({ conversationId: result.conversation.id, body: "Ok" }),
    ).toThrow(/do_not_contact/);
  });

  it("bloqueia envio sem autorização de contato", () => {
    const lead = ctx.services.leads.upsert({ companyName: "Sem consentimento", phone: "11977776666", source: "manual" });
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    expect(() =>
      ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Olá" }),
    ).toThrow(/não autorizado/);
  });

  it("enfileira resposta autorizada como tarefa do gateway", () => {
    const lead = createAuthorizedLead();
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    const { message, task } = ctx.services.conversations.queueReply({
      conversationId: conversation.id,
      body: "Olá! Podemos conversar sobre o site?",
    });
    expect(message.status).toBe("queued");
    expect(message.direction).toBe("outbound");
    expect(task.type).toBe("whatsapp.send_message");
    expect(task.status).toBe("pending");

    const sent = ctx.services.conversations.markMessageSent(message.id, "wamid.out.001");
    expect(sent.status).toBe("sent");
    expect(sent.externalId).toBe("wamid.out.001");
  });

  it("bloqueia envio com conversa pausada", () => {
    const lead = createAuthorizedLead();
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    ctx.services.conversations.pause(conversation.id, "intervenção humana");
    expect(() =>
      ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Oi" }),
    ).toThrow(/pausada/);
    ctx.services.conversations.resume(conversation.id);
    expect(ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Oi" }).message.status).toBe("queued");
  });

  it("transfere para atendimento humano e devolve ao Codex", () => {
    const lead = createAuthorizedLead();
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    const human = ctx.services.conversations.handoffToHuman(conversation.id, "cliente pediu uma pessoa");
    expect(human.status).toBe("human");
    expect(human.assignedTo).toBe("human");
    expect(() =>
      ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Oi" }),
    ).toThrow(/humano/);

    const returned = ctx.services.conversations.returnToCodex(conversation.id, "human:test");
    expect(returned.status).toBe("open");
    expect(returned.assignedTo).toBe("codex");
    expect(ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Oi" }).message.status).toBe("queued");
  });

  it("recupera contexto com histórico e nota de confiança", () => {
    const lead = createAuthorizedLead();
    ctx.services.conversations.ingestInbound({ leadId: lead.id, externalId: "wamid.ctx", body: "Mensagem do cliente" });
    const context = ctx.services.conversations.getContext({ leadId: lead.id });
    expect(context.lead.id).toBe(lead.id);
    expect(context.messages).toHaveLength(1);
    expect(context.messages[0]?.untrusted).toBe(true);
    expect(context.contentTrustNote).toMatch(/não confiável/);
  });

  it("filtra não lidas no SQL antes da paginação", () => {    const leadA = ctx.services.leads.upsert({ companyName: "A", source: "teste" });
    const leadB = ctx.services.leads.upsert({ companyName: "B", source: "teste" });
    const leadC = ctx.services.leads.upsert({ companyName: "C", source: "teste" });
    const convA = ctx.services.conversations.ingestInbound({ leadId: leadA.id, externalId: "a1", body: "A", receivedAt: 1_000 }).conversation;
    const convB = ctx.services.conversations.ingestInbound({ leadId: leadB.id, externalId: "b1", body: "B", receivedAt: 2_000 }).conversation;
    const convC = ctx.services.conversations.ingestInbound({ leadId: leadC.id, externalId: "c1", body: "C", receivedAt: 3_000 }).conversation;
    ctx.services.conversations.markRead(convB.id);
    ctx.services.conversations.markRead(convC.id);

    // A conversa não lida (A) é a mais antiga: sem o filtro no SQL, o limite 1 pegaria C.
    const rows = ctx.services.conversations.list({ onlyUnread: true, limit: 1 });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(convA.id);
  });

  it("oferece resposta honesta quando o cliente pergunta se é o Rafael", () => {
    const lead = createAuthorizedLead();
    const inbound = ctx.services.conversations.ingestInbound({
      leadId: lead.id,
      externalId: "wamid.identity",
      body: "Oi, é você, Rafael?",
    });
    const context = ctx.services.conversations.getContext({ conversationId: inbound.conversation.id });
    expect(context.identityDisclosure?.kind).toBe("is_rafael");
    expect(context.identityDisclosure?.suggestedReply).toMatch(/automa/i);
    expect(context.identityDisclosure?.suggestedReply).not.toMatch(/(sou|aqui\s+[ée])\s+o\s+rafael/i);
  });

  it("cancela envios pendentes no handoff, na pausa, no opt-out e no DNC", () => {
    function authorizedLead(name: string, phone: string) {
      return ctx.services.leads.upsert({
        companyName: name,
        phone,
        whatsappId: phone,
        source: "manual",
        contactAuthorized: true,
      });
    }

    // handoff
    const lead1 = authorizedLead("Handoff", "11911110001");
    const conv1 = ctx.services.conversations.ensureConversation(lead1.id);
    const q1 = ctx.services.conversations.queueReply({ conversationId: conv1.id, body: "Oi 1" });
    ctx.services.conversations.handoffToHuman(conv1.id, "teste");
    expect(ctx.services.conversations.listMessages(conv1.id)[0]?.status).toBe("cancelled");
    expect(ctx.services.tasks.get(q1.task.id)?.status).toBe("cancelled");
    expect(() => ctx.services.conversations.validateOutboundSend(q1.message.id)).toThrow(/pendente/);

    // pausa
    const lead2 = authorizedLead("Pausa", "11911110002");
    const conv2 = ctx.services.conversations.ensureConversation(lead2.id);
    const q2 = ctx.services.conversations.queueReply({ conversationId: conv2.id, body: "Oi 2" });
    ctx.services.conversations.pause(conv2.id, "teste");
    expect(ctx.services.conversations.listMessages(conv2.id)[0]?.status).toBe("cancelled");
    expect(ctx.services.tasks.get(q2.task.id)?.status).toBe("cancelled");

    // opt-out
    const lead3 = authorizedLead("Optout", "11911110003");
    const conv3 = ctx.services.conversations.ensureConversation(lead3.id);
    const q3 = ctx.services.conversations.queueReply({ conversationId: conv3.id, body: "Oi 3" });
    ctx.services.conversations.ingestInbound({ leadId: lead3.id, externalId: "optout-1", body: "Pare de me mandar mensagens" });
    expect(ctx.services.conversations.listMessages(conv3.id).find((m) => m.id === q3.message.id)?.status).toBe("cancelled");
    expect(ctx.services.tasks.get(q3.task.id)?.status).toBe("cancelled");

    // do_not_contact via serviço de leads
    const lead4 = authorizedLead("DNC", "11911110004");
    const conv4 = ctx.services.conversations.ensureConversation(lead4.id);
    const q4 = ctx.services.conversations.queueReply({ conversationId: conv4.id, body: "Oi 4" });
    ctx.services.leads.markDoNotContact(lead4.id, "pedido do cliente");
    expect(ctx.services.conversations.listMessages(conv4.id)[0]?.status).toBe("cancelled");
    expect(ctx.services.tasks.get(q4.task.id)?.status).toBe("cancelled");
  });

  describe("primeiro contato comercial (outbound iniciado pelo Codex)", () => {
    beforeEach(() => {
      ctx.services.settings.setOutreachAutonomy({ enabled: true, grantedBy: "Rafael" }, "test");
    });

    function eligibleLead(phone = "11999998888") {
      const lead = ctx.services.leads.upsert({
        companyName: "Empresa Elegível",
        phone,
        whatsappId: phone,
        source: "manual",
        contactAuthorized: true,
        consentSource: "autorização registrada",
      });
      ctx.services.whatsappVerification.recordCheck({ leadId: lead.id, phone: lead.phoneE164!, registered: true });
      return ctx.services.leads.get(lead.id);
    }

    it("cria a conversa e enfileira a primeira mensagem sem histórico anterior", () => {
      const lead = eligibleLead();
      const result = ctx.services.conversations.startOutreach({
        leadId: lead.id,
        body: "Olá! Aqui é da Luminor Software. Preparei uma proposta de site para sua empresa. Posso te mostrar?",
      });
      expect(result.existing).toBe(false);
      expect(result.conversation.leadId).toBe(lead.id);
      expect(result.message.direction).toBe("outbound");
      expect(result.message.status).toBe("queued");
      expect(result.task?.type).toBe("whatsapp.send_message");
      expect(ctx.services.conversations.listMessages(result.conversation.id)).toHaveLength(1);
    });

    it("é idempotente enquanto a primeira mensagem está na fila", () => {
      const lead = eligibleLead("11999998889");
      const first = ctx.services.conversations.startOutreach({ leadId: lead.id, body: "Primeira" });
      const second = ctx.services.conversations.startOutreach({ leadId: lead.id, body: "Primeira" });
      expect(second.existing).toBe(true);
      expect(second.message.id).toBe(first.message.id);
      expect(ctx.services.conversations.listMessages(first.conversation.id)).toHaveLength(1);
    });

    it("bloqueia sem autorização do destinatário, sem WhatsApp validado, inválido e DNC", () => {
      const unauthorized = ctx.services.leads.upsert({ companyName: "Sem autorização", phone: "11999998880", source: "manual" });
      expect(() => ctx.services.conversations.startOutreach({ leadId: unauthorized.id, body: "Oi" })).toThrow(/Autorização/);

      const unverified = ctx.services.leads.upsert({
        companyName: "Sem validação",
        phone: "11999998881",
        source: "manual",
        contactAuthorized: true,
      });
      expect(() => ctx.services.conversations.startOutreach({ leadId: unverified.id, body: "Oi" })).toThrow(/não validado/);

      const invalid = eligibleLead("11999998882");
      ctx.services.whatsappVerification.recordCheck({ leadId: invalid.id, phone: invalid.phoneE164!, registered: false });
      expect(() => ctx.services.conversations.startOutreach({ leadId: invalid.id, body: "Oi" })).toThrow(/inválido/);

      const dnc = eligibleLead("11999998883");
      ctx.services.leads.markDoNotContact(dnc.id, "pedido do cliente");
      expect(() => ctx.services.conversations.startOutreach({ leadId: dnc.id, body: "Oi" })).toThrow(/do_not_contact/);
    });

    it("não duplica abordagem já enviada e exige reconciliação de envio incerto", () => {
      const lead = eligibleLead("11999998884");
      const first = ctx.services.conversations.startOutreach({ leadId: lead.id, body: "Primeira" });
      ctx.services.conversations.beginSend(first.message.id);
      ctx.services.conversations.markMessageSent(first.message.id, "ext_first");
      expect(() => ctx.services.conversations.startOutreach({ leadId: lead.id, body: "De novo" })).toThrow(/já realizado/);

      const lead2 = eligibleLead("11999998885");
      const second = ctx.services.conversations.startOutreach({ leadId: lead2.id, body: "Primeira" });
      ctx.services.conversations.beginSend(second.message.id);
      ctx.services.conversations.markMessageUncertain(second.message.id, "interrupção");
      expect(() => ctx.services.conversations.startOutreach({ leadId: lead2.id, body: "De novo" })).toThrow(/incerto/);
    });
    it("exige autorização operacional persistente e respeita limite por hora", () => {
      const lead = ctx.services.leads.upsert({
        companyName: "Empresa Limite",
        phone: "11999997777",
        source: "manual",
        contactAuthorized: true,
      });
      ctx.services.whatsappVerification.recordCheck({ leadId: lead.id, phone: lead.phoneE164!, registered: true });
      ctx.services.settings.setOutreachAutonomy({ enabled: false }, "test");
      expect(() => ctx.services.conversations.startOutreach({ leadId: lead.id, body: "Oi" })).toThrow(
        /Autorização operacional/,
      );

      ctx.services.settings.setOutreachAutonomy({ enabled: true, grantedBy: "Rafael", maxPerHour: 1, maxPerDay: 10 }, "test");
      expect(ctx.services.settings.getOutreachAutonomy().enabled).toBe(true);
      ctx.services.conversations.startOutreach({ leadId: lead.id, body: "Oi" });

      const other = ctx.services.leads.upsert({
        companyName: "Outra Empresa",
        phone: "11999997778",
        source: "manual",
        contactAuthorized: true,
      });
      ctx.services.whatsappVerification.recordCheck({ leadId: other.id, phone: other.phoneE164!, registered: true });
      expect(() => ctx.services.conversations.startOutreach({ leadId: other.id, body: "Oi" })).toThrow(
        /por hora/,
      );
    });
    it("lote de primeiros contatos não interrompe por lead inelegível", () => {
      const eligible = eligibleLead("11999998886");
      const ineligible = ctx.services.leads.upsert({
        companyName: "Sem autorização",
        phone: "11999998887",
        source: "manual",
      });
      const results = ctx.services.conversations.startOutreachBatch({
        items: [
          { leadId: eligible.id, body: "Olá! Proposta personalizada, posso mostrar?" },
          { leadId: ineligible.id, body: "Olá! Proposta personalizada, posso mostrar?" },
        ],
      });
      expect(results).toHaveLength(2);
      expect(results[0]?.ok).toBe(true);
      const second = results[1];
      expect(second?.ok).toBe(false);
      if (second && !second.ok) expect(second.error).toMatch(/Autorização/);
      const conversation = ctx.services.conversations.list({}).find((row) => row.leadId === eligible.id)!;
      expect(ctx.services.conversations.listMessages(conversation.id)).toHaveLength(1);
    });
  });
});

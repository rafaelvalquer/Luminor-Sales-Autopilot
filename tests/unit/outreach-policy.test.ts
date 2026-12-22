import { describe, expect, it } from "vitest";
import {
  canContinueNegotiation,
  canInitiateOutreach,
  canReplyToInbound,
  evaluateOutreachEligibility,
  type OutreachPolicyContext,
} from "../../src/domain/outreach-policy.js";

function baseContext(overrides: Partial<OutreachPolicyContext> = {}): OutreachPolicyContext {
  return {
    action: "initiate_outreach",
    operationalAutonomy: { enabled: true, maxPerHour: 10, maxPerDay: 50 },
    contact: {
      classification: "business",
      codexAccessBlocked: false,
      doNotContact: false,
      recipientAuthorized: true,
      whatsappStatus: "available",
      phone: "+5511999999999",
    },
    conversation: null,
    outreach: {
      priorOutboundStatuses: [],
      sentLastHour: 0,
      sentLastDay: 0,
      attemptCount: 0,
      maxAttemptsPerLead: 3,
      campaignOutreach: 0,
      campaignMaxOutreach: 90,
    },
    inbound: { received: false },
    ...overrides,
  };
}

describe("Outreach Policy Engine", () => {
  it("permite primeira abordagem quando tudo está elegível", () => {
    const result = canInitiateOutreach(baseContext());
    expect(result.allowed).toBe(true);
    expect(result.code).toBe("allowed");
  });

  it("bloqueia por falta de autonomia operacional (persistente, separada do destinatário)", () => {
    const result = evaluateOutreachEligibility(
      baseContext({ operationalAutonomy: { enabled: false, maxPerHour: 10, maxPerDay: 50 } }),
    );
    expect(result.allowed).toBe(false);
    expect(result.code).toBe("operational_authorization_missing");
  });

  it("bloqueia sem autorização do destinatário", () => {
    const context = baseContext();
    context.contact.recipientAuthorized = false;
    expect(evaluateOutreachEligibility(context).code).toBe("recipient_authorization_missing");
  });

  it("bloqueia contato pessoal, não classificado, bloqueado ou do_not_contact", () => {
    const personal = baseContext();
    personal.contact.classification = "personal";
    expect(evaluateOutreachEligibility(personal).code).toBe("contact_not_commercial");

    const blocked = baseContext();
    blocked.contact.codexAccessBlocked = true;
    expect(evaluateOutreachEligibility(blocked).code).toBe("codex_access_blocked");

    const dnc = baseContext();
    dnc.contact.doNotContact = true;
    expect(evaluateOutreachEligibility(dnc).code).toBe("do_not_contact");
  });

  it("diferencia WhatsApp não verificado, inválido e sem telefone", () => {
    const unverified = baseContext();
    unverified.contact.whatsappStatus = "unverified";
    expect(evaluateOutreachEligibility(unverified).code).toBe("whatsapp_unverified");

    const invalid = baseContext();
    invalid.contact.whatsappStatus = "invalid";
    expect(evaluateOutreachEligibility(invalid).code).toBe("whatsapp_invalid");

    const noPhone = baseContext();
    noPhone.contact.phone = null;
    expect(evaluateOutreachEligibility(noPhone).code).toBe("no_phone");
  });

  it("bloqueia duplicidade e envio incerto", () => {
    const sent = baseContext();
    sent.outreach.priorOutboundStatuses = ["sent"];
    expect(evaluateOutreachEligibility(sent).code).toBe("prior_outreach_exists");

    const pending = baseContext();
    pending.outreach.priorOutboundStatuses = ["queued"];
    expect(evaluateOutreachEligibility(pending).code).toBe("prior_outreach_pending");

    const uncertain = baseContext();
    uncertain.outreach.priorOutboundStatuses = ["unknown"];
    expect(evaluateOutreachEligibility(uncertain).code).toBe("prior_send_uncertain");
  });

  it("respeita limites por hora/dia, tentativas e volume da campanha", () => {
    const hourly = baseContext();
    hourly.outreach.sentLastHour = 10;
    expect(evaluateOutreachEligibility(hourly).code).toBe("rate_limited_hour");

    const daily = baseContext();
    daily.outreach.sentLastDay = 50;
    expect(evaluateOutreachEligibility(daily).code).toBe("rate_limited_day");

    const attempts = baseContext();
    attempts.outreach.attemptCount = 3;
    expect(evaluateOutreachEligibility(attempts).code).toBe("attempt_limit");

    const campaign = baseContext();
    campaign.outreach.campaignOutreach = 90;
    expect(evaluateOutreachEligibility(campaign).code).toBe("campaign_limit");
  });

  it("bloqueia conversa pausada ou em atendimento humano", () => {
    const paused = baseContext({ conversation: { status: "paused", assignedTo: "codex" } });
    expect(evaluateOutreachEligibility(paused).code).toBe("conversation_paused");
    const human = baseContext({ conversation: { status: "human", assignedTo: "human" } });
    expect(evaluateOutreachEligibility(human).code).toBe("conversation_human");
  });

  it("continua negociação mesmo sem primeira abordagem pendente", () => {
    const result = canContinueNegotiation(
      baseContext({ outreach: { ...baseContext().outreach, priorOutboundStatuses: ["sent"] } }),
    );
    expect(result.allowed).toBe(true);
    expect(result.code).toBe("allowed");
  });

  it("responde inbound somente quando existe mensagem recebida", () => {
    expect(canReplyToInbound(baseContext()).code).toBe("no_inbound_message");
    const result = canReplyToInbound(baseContext({ inbound: { received: true } }));
    expect(result.allowed).toBe(true);
  });
});

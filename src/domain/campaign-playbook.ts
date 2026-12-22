/**
 * Playbook operacional da campanha comercial.
 * Cada lead avança por checkpoints persistidos; nada é pulado sem evidência no banco.
 *
 * O funil é orientado a conversas reais: a meta da campanha é a etapa
 * CONVERSA ESTABELECIDA, não a quantidade de empresas ou mensagens.
 */

import {
  OUTREACH_EXCEPTION_STAGES,
  OUTREACH_MAIN_STAGES,
  OUTREACH_STAGES,
  canAdvanceOutreach,
  isOutreachTerminal,
  outreachStageLabel,
  type OutreachStage,
} from "./outreach-funnel.js";

export const CAMPAIGN_STAGES = OUTREACH_STAGES;
export type CampaignStage = OutreachStage;

export interface PlaybookEntry {
  stage: CampaignStage;
  title: string;
  objective: string;
  tools: string[];
  rules: string[];
}

const MAIN_PLAYBOOK: Record<(typeof OUTREACH_MAIN_STAGES)[number], PlaybookEntry> = {
  company_found: {
    stage: "company_found",
    title: "Pesquisar e qualificar a empresa",
    objective:
      "Pesquisar empresas reais em lotes controlados (cidades/segmentos/fontes autorizadas), deduplicar e registrar as oportunidades no CRM e na campanha.",
    tools: ["campaign_next_batch", "prospect_search", "prospect_register", "campaign_add_leads"],
    rules: [
      "Não inventar empresas, telefones ou sites.",
      "Descartar empresas encerradas, duplicadas e sem canal possível.",
      "Priorizar empresas sem site ou com presença digital deficiente.",
    ],
  },
  company_qualified: {
    stage: "company_qualified",
    title: "Confirmar qualificação",
    objective: "Validar que a empresa tem dados mínimos (fonte, cidade/segmento e telefone ou site) e bom Lead Score.",
    tools: ["lead_get", "lead_recompute_score"],
    rules: ["Sem telefone nem site não há como iniciar contato comercial."],
  },
  whatsapp_identified: {
    stage: "whatsapp_identified",
    title: "Identificar o WhatsApp comercial",
    objective: "Registrar o telefone comercial normalizado (E.164) obtido da própria empresa/fonte autorizada.",
    tools: ["lead_get", "lead_upsert"],
    rules: ["Número de terceiro/aleatório não é canal comercial.", "Nunca inferir WhatsApp sem evidência."],
  },
  whatsapp_validated: {
    stage: "whatsapp_validated",
    title: "Validar o canal no WhatsApp",
    objective: "Verificar se o número realmente possui conta no WhatsApp usando o mecanismo permitido do provedor.",
    tools: ["whatsapp_validate_number", "whatsapp_contact_state"],
    rules: [
      "Existir conta ativa não significa autorização nem conversa estabelecida.",
      "Validação de número NUNCA conta como contato comercial.",
      "Não desenvolver site completo antes de validar o canal.",
    ],
  },
  contact_authorized: {
    stage: "contact_authorized",
    title: "Registrar autorização de contato",
    objective:
      "Registrar a autorização do destinatário para comunicação comercial (origem, data e evidência). A autorização operacional do Rafael não substitui a do destinatário.",
    tools: ["lead_set_contact_authorization", "lead_get"],
    rules: [
      "Sem autorização registrada, NÃO enviar abordagem.",
      "Respeitar políticas do WhatsApp e pedidos de não contato.",
    ],
  },
  visual_identity_analyzed: {
    stage: "visual_identity_analyzed",
    title: "Analisar identidade visual",
    objective: "Pesquisar site atual, redes e materiais autorizados; montar o brand-profile com origem e confiança.",
    tools: ["prospect_analyze_website", "brand_profile_upsert"],
    rules: ["Não inventar cores, serviços, avaliações ou depoimentos.", "Registrar origem/evidência em cada fato."],
  },
  demo_site_created: {
    stage: "demo_site_created",
    title: "Criar o site personalizado",
    objective: "Escolher família de layout adequada ao segmento e criar o projeto com conteúdo específico da empresa.",
    tools: ["layout_families_list", "site_create"],
    rules: [
      "Somente após WhatsApp validado e autorização registrada.",
      "Conteúdo próprio por empresa; não apenas trocar nome/telefone/cor.",
      "Sem depoimentos ou preços inventados.",
    ],
  },
  demo_site_validated: {
    stage: "demo_site_validated",
    title: "Compilar e testar o site",
    objective: "Executar build demo real e corrigir falhas de qualidade.",
    tools: ["site_generate", "site_builds_list"],
    rules: ["Build reprovado não avança.", "Noindex obrigatório em demonstração."],
  },
  demo_site_published: {
    stage: "demo_site_published",
    title: "Publicar demonstração",
    objective: "Publicar o build demo no Netlify e obter o link não indexável.",
    tools: ["site_publish_demo", "site_deploy_status"],
    rules: ["Demonstração é proposta não oficial.", "Nunca publicar demo como produção."],
  },
  outreach_sent: {
    stage: "outreach_sent",
    title: "Enviar abordagem individual",
    objective:
      "Enfileirar mensagem personalizada (empresa, segmento, site demonstrativo) e acompanhar o envio pelo worker.",
    tools: ["conversation_list", "message_queue_reply", "task_list"],
    rules: [
      "Mensagem individual, natural e objetiva; sem disparo em massa genérico.",
      "Respeitar autorização, recusas e limites do provedor.",
      "Envio incerto: reconciliar antes de reenviar.",
    ],
  },
  awaiting_response: {
    stage: "awaiting_response",
    title: "Aguardar resposta",
    objective: "Monitorar respostas sem travar a campanha em uma única empresa; priorizar mensagens recebidas.",
    tools: ["negotiation_inbox", "conversation_get_context", "campaign_control"],
    rules: [
      "Não abrir contatos excessivos só para compensar silêncio.",
      "Respostas automáticas/ausência/bot não contam como contato.",
    ],
  },
  human_response_received: {
    stage: "human_response_received",
    title: "Ler e classificar a resposta",
    objective: "Ler o contexto, confirmar que a resposta é humana e relevante e responder mantendo as regras.",
    tools: ["conversation_get_context", "campaign_record_response", "message_queue_reply"],
    rules: ["Recusa/opt-out: parar imediatamente.", "Nunca oferecer desconto."],
  },
  conversation_established: {
    stage: "conversation_established",
    title: "Conduzir a conversa comercial",
    objective: "Continuar o diálogo, tirar dúvidas e tratar objeções. Esta etapa cumpre a meta principal da campanha.",
    tools: ["conversation_get_context", "lead_update_status", "conversation_set_summary"],
    rules: ["Uma empresa conta uma única vez por campanha.", "Respeitar recusas e opt-out."],
  },
  negotiating: {
    stage: "negotiating",
    title: "Negociar",
    objective: "Definir modalidade, responder objeções e preparar a proposta sem alterar valores.",
    tools: ["deal_create", "deal_set_modality", "payment_conditions_get", "conversation_get_context"],
    rules: ["R$ 297,00 integral ou R$ 148,50 + R$ 148,50.", "Nunca alterar valores."],
  },
  proposal_accepted: {
    stage: "proposal_accepted",
    title: "Registrar aceite",
    objective: "Registrar o aceite do cliente e a modalidade escolhida.",
    tools: ["deal_set_modality", "deal_transition", "conversation_set_summary"],
    rules: ["Aceite verbal deve ser registrado no resumo e no negócio."],
  },
  pix_sent: {
    stage: "pix_sent",
    title: "Enviar instruções PIX",
    objective: "Consultar condições, montar a mensagem PIX, enviar e registrar o envio.",
    tools: ["payment_conditions_get", "payment_prepare_pix_message", "payment_instructions_sent", "message_queue_reply"],
    rules: ["PIX direto para o Rafael; sem gateway.", "Nunca confirmar recebimento."],
  },
  payment_reported: {
    stage: "payment_reported",
    title: "Registrar pagamento informado",
    objective: "Quando o cliente informar pagamento ou enviar comprovante, registrar e transferir para o Rafael.",
    tools: ["payment_report_received", "sales_awaiting_confirmation_list"],
    rules: ["O Codex NUNCA confirma recebimento.", "Após o informe, suspender respostas comerciais."],
  },
  handoff_to_rafael: {
    stage: "handoff_to_rafael",
    title: "Garantir a transferência",
    objective: "Garantir que o atendimento foi transferido e o resumo está disponível para o Rafael.",
    tools: ["handoff_summary_generate", "handoff_to_human"],
    rules: ["Não retomar a venda automática; aguardar decisão humana."],
  },
  sale_confirmed: {
    stage: "sale_confirmed",
    title: "Venda confirmada",
    objective: "Desfecho confirmado manualmente pelo administrador; campanha não adquire mais oportunidades.",
    tools: ["payment_status_get"],
    rules: ["Nenhuma ação financeira pelo Codex."],
  },
};

const EXCEPTION_PLAYBOOK: Record<(typeof OUTREACH_EXCEPTION_STAGES)[number], PlaybookEntry> = {
  refused: {
    stage: "refused",
    title: "Contato recusado",
    objective: "Encerrar a abordagem com respeito e registrar o motivo. Não insistir.",
    tools: ["lead_mark_do_not_contact", "campaign_block_lead"],
    rules: ["Recusa imediata não conta como conversa estabelecida."],
  },
  failed: {
    stage: "failed",
    title: "Falha operacional",
    objective: "Registrar a falha (fonte, build, envio incerto) e decidir retomada segura.",
    tools: ["task_list", "campaign_resume_lead"],
    rules: ["Envio incerto nunca é reenviado sem reconciliação."],
  },
  invalid_contact: {
    stage: "invalid_contact",
    title: "Contato inválido",
    objective: "Descartar número inválido/sem WhatsApp e substituir por outra oportunidade.",
    tools: ["whatsapp_validate_number", "campaign_next_batch"],
    rules: ["Número inválido não conta como contato."],
  },
  discarded: {
    stage: "discarded",
    title: "Oportunidade descartada",
    objective: "Registrar por que a empresa saiu do funil (encerrada, duplicada, sem potencial).",
    tools: ["campaign_block_lead"],
    rules: ["Não repetir contato com empresa descartada na mesma campanha."],
  },
};

export const CAMPAIGN_PLAYBOOK: Record<CampaignStage, PlaybookEntry> = {
  ...MAIN_PLAYBOOK,
  ...EXCEPTION_PLAYBOOK,
};

export function nextCampaignStage(stage: CampaignStage): CampaignStage | null {
  const index = OUTREACH_MAIN_STAGES.indexOf(stage as (typeof OUTREACH_MAIN_STAGES)[number]);
  if (index < 0) return null;
  return OUTREACH_MAIN_STAGES[index + 1] ?? null;
}

export function canAdvanceCampaign(from: CampaignStage, to: CampaignStage): boolean {
  return canAdvanceOutreach(from, to);
}

export function isTerminalCampaignStage(stage: CampaignStage): boolean {
  return isOutreachTerminal(stage);
}

export { outreachStageLabel };

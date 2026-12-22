/**
 * Playbook operacional da campanha comercial.
 * Cada lead avança por checkpoints persistidos; nada é pulado sem evidência no banco.
 */

export const CAMPAIGN_STAGES = [
  "registered",
  "brand_profiled",
  "brand_validated",
  "site_created",
  "site_built",
  "demo_published",
  "outreach_prepared",
  "outreach_sent",
  "negotiating",
  "pix_sent",
  "payment_reported",
  "handoff",
  "closed_won",
  "closed_lost",
] as const;

export type CampaignStage = (typeof CAMPAIGN_STAGES)[number];

const NEXT_STAGE: Record<CampaignStage, CampaignStage | null> = {
  registered: "brand_profiled",
  brand_profiled: "brand_validated",
  brand_validated: "site_created",
  site_created: "site_built",
  site_built: "demo_published",
  demo_published: "outreach_prepared",
  outreach_prepared: "outreach_sent",
  outreach_sent: "negotiating",
  negotiating: "pix_sent",
  pix_sent: "payment_reported",
  payment_reported: "handoff",
  handoff: "closed_won",
  closed_won: null,
  closed_lost: null,
};

export function nextCampaignStage(stage: CampaignStage): CampaignStage | null {
  return NEXT_STAGE[stage];
}

export function canAdvanceCampaign(from: CampaignStage, to: CampaignStage): boolean {
  if (to === "closed_lost") return from !== "closed_won" && from !== "closed_lost";
  return NEXT_STAGE[from] === to;
}

export function isTerminalCampaignStage(stage: CampaignStage): boolean {
  return stage === "closed_won" || stage === "closed_lost";
}

export interface PlaybookEntry {
  stage: CampaignStage;
  title: string;
  objective: string;
  tools: string[];
  rules: string[];
}

/**
 * Ação a executar a partir do estágio atual para chegar ao próximo.
 * O Codex consulta isso em vez de reconstruir o processo a cada campanha.
 */
export const CAMPAIGN_PLAYBOOK: Record<CampaignStage, PlaybookEntry | null> = {
  registered: {
    stage: "registered",
    title: "Analisar identidade visual",
    objective: "Pesquisar a empresa, site atual, redes e materiais autorizados; montar o brand-profile com origem e confiança.",
    tools: ["lead_get", "prospect_analyze_website", "brand_profile_upsert"],
    rules: ["Não inventar cores, serviços, avaliações ou depoimentos.", "Registrar origem/evidência em cada fato."],
  },
  brand_profiled: {
    stage: "brand_profiled",
    title: "Validar identidade visual",
    objective: "Validar o perfil (contraste, fatos sem confiança, fotos autorizadas) antes de gerar o site.",
    tools: ["brand_profile_get", "brand_profile_validate"],
    rules: ["Perfil inválido volta para draft; corrija a origem do dado."],
  },
  brand_validated: {
    stage: "brand_validated",
    title: "Criar o site personalizado",
    objective: "Escolher família de layout adequada ao segmento e criar o projeto com conteúdo específico da empresa.",
    tools: ["layout_families_list", "site_create"],
    rules: ["Conteúdo próprio por empresa; não apenas trocar nome/telefone/cor.", "Sem depoimentos ou preços inventados."],
  },
  site_created: {
    stage: "site_created",
    title: "Compilar e testar o site",
    objective: "Executar build demo real e corrigir falhas de qualidade.",
    tools: ["site_generate", "site_builds_list"],
    rules: ["Build reprovado não avança.", "Noindex obrigatório em demonstração."],
  },
  site_built: {
    stage: "site_built",
    title: "Publicar demonstração",
    objective: "Publicar o build demo no Netlify e obter o link não indexável.",
    tools: ["site_publish_demo", "site_deploy_status"],
    rules: ["Demonstração é proposta não oficial.", "Nunca publicar demo como produção."],
  },
  demo_published: {
    stage: "demo_published",
    title: "Preparar abordagem individual",
    objective: "Consultar o lead, verificar autorização de contato e redigir mensagem personalizada e honesta.",
    tools: ["lead_get", "conversation_list", "message_queue_reply"],
    rules: [
      "Sem autorização de contato registrada, NÃO enviar.",
      "Não prometer desconto nem fora do escopo.",
      "Máximo de 30 oportunidades não autoriza disparo em massa.",
    ],
  },
  outreach_prepared: {
    stage: "outreach_prepared",
    title: "Confirmar envio",
    objective: "Acompanhar o worker do WhatsApp até a mensagem ser enviada.",
    tools: ["task_list", "conversation_get_context"],
    rules: ["Se o envio ficou incerto, reconciliar antes de qualquer reenvio."],
  },
  outreach_sent: {
    stage: "outreach_sent",
    title: "Conduzir a negociação",
    objective: "Ler respostas, tirar dúvidas, tratar objeções e avançar o funil sem alterar regras.",
    tools: ["conversation_get_context", "lead_update_status", "conversation_set_summary"],
    rules: ["Respeitar recusas e opt-out imediatamente.", "Não oferecer desconto."],
  },
  negotiating: {
    stage: "negotiating",
    title: "Fechar e enviar PIX",
    objective: "Definir modalidade, consultar condições, montar a mensagem PIX e registrar o envio.",
    tools: ["deal_create", "deal_set_modality", "payment_conditions_get", "payment_prepare_pix_message", "payment_instructions_sent"],
    rules: ["R$ 297,00 integral ou R$ 148,50 + R$ 148,50.", "Nunca alterar valores."],
  },
  pix_sent: {
    stage: "pix_sent",
    title: "Aguardar informe de pagamento",
    objective: "Quando o cliente informar pagamento ou comprovante, registrar e transferir para o Rafael.",
    tools: ["payment_report_received", "sales_awaiting_confirmation_list"],
    rules: ["O Codex NUNCA confirma recebimento.", "Após o informe, suspender respostas comerciais."],
  },
  payment_reported: {
    stage: "payment_reported",
    title: "Confirmar transferência",
    objective: "Garantir que o atendimento foi transferido e o resumo está disponível para o Rafael.",
    tools: ["handoff_summary_generate", "handoff_to_human"],
    rules: ["Não retomar a venda automática; aguardar decisão humana."],
  },
  handoff: {
    stage: "handoff",
    title: "Aguardar confirmação humana",
    objective: "Rafael confere o pagamento; o desfecho é registrado no painel.",
    tools: ["payment_status_get"],
    rules: ["Nenhuma ação financeira pelo Codex."],
  },
  closed_won: null,
  closed_lost: null,
};

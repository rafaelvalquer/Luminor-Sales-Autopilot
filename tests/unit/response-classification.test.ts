import { describe, expect, it } from "vitest";
import {
  classifyInboundResponse,
  isAutomaticResponse,
  isHumanResponse,
  isRelevantHumanResponse,
} from "../../src/domain/response-classification.js";

describe("classificação de respostas inbound", () => {
  it("reconhece resposta automática e não conta como contato", () => {
    const result = classifyInboundResponse("Olá! Esta é uma mensagem automática. Retornaremos em breve.");
    expect(result.kind).toBe("auto_reply");
    expect(result.isAutomatic).toBe(true);
    expect(result.establishesConversation).toBe(false);
    expect(isAutomaticResponse(result.kind)).toBe(true);
  });

  it("reconhece ausência/férias", () => {
    const result = classifyInboundResponse("Estou de férias, retorno em 10 dias.");
    expect(result.kind).toBe("absence");
    expect(result.establishesConversation).toBe(false);
  });

  it("reconhece bot/assistente virtual", () => {
    expect(classifyInboundResponse("Sou um assistente virtual da empresa.").kind).toBe("bot");
    const menu = classifyInboundResponse("Atendimento automático: escolha uma opção");
    expect(menu.isAutomatic).toBe(true);
  });

  it("reconhece número inválido", () => {
    const result = classifyInboundResponse("Este número não existe no WhatsApp.");
    expect(result.kind).toBe("invalid_number");
    expect(result.isInvalidNumber).toBe(true);
    expect(result.establishesConversation).toBe(false);
  });

  it("reconhece recusa sem contabilizar conversa", () => {
    const result = classifyInboundResponse("Não tenho interesse, obrigado.");
    expect(result.kind).toBe("human_refusal");
    expect(result.isHuman).toBe(true);
    expect(result.isRefusal).toBe(true);
    expect(result.establishesConversation).toBe(false);
  });

  it("reconhece opt-out como recusa definitiva", () => {
    const result = classifyInboundResponse("Pare de me mandar mensagens, por favor.");
    expect(result.kind).toBe("opt_out");
    expect(result.isOptOut).toBe(true);
    expect(isHumanResponse(result.kind)).toBe(true);
  });

  it("reconhece interesse humano relevante", () => {
    for (const text of [
      "Quanto custa o site?",
      "Tenho interesse, pode me mandar mais informações",
      "Gostei da demonstração, como funciona?",
    ]) {
      const result = classifyInboundResponse(text);
      expect(result.kind).toBe("human_interest");
      expect(result.establishesConversation).toBe(true);
      expect(isRelevantHumanResponse(result.kind)).toBe(true);
    }
  });

  it("saudação isolada é humana, mas neutra", () => {
    const result = classifyInboundResponse("Oi, tudo bem?");
    expect(result.kind).toBe("human_neutral");
    expect(result.isHuman).toBe(true);
    expect(result.establishesConversation).toBe(false);
  });

  it("texto ambíguo não é contabilizado automaticamente", () => {
    const result = classifyInboundResponse("segue o arquivo em anexo");
    expect(result.kind).toBe("unknown");
    expect(result.establishesConversation).toBe(false);
  });

  it("texto vazio é desconhecido", () => {
    expect(classifyInboundResponse("   ").kind).toBe("unknown");
  });
});

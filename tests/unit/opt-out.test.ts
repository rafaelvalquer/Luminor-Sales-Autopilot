import { describe, expect, it } from "vitest";
import { detectOptOut } from "../../src/core/opt-out.js";

describe("detecção de opt-out", () => {
  it.each([
    "Pare de me mandar mensagens",
    "não quero mais receber nada",
    "me remova da lista por favor",
    "descadastrar",
    "STOP",
    "unsubscribe",
    "quero parar de receber",
  ])("reconhece pedido de interrupção: %s", (text) => {
    expect(detectOptOut(text).optOut).toBe(true);
  });

  it.each([
    "Não quero o site, obrigado",
    "O valor ficou alto",
    "Vou pensar e te chamo",
    "Qual o prazo de entrega?",
    "Bom dia, tudo bem?",
  ])("não confunde recusa comercial com opt-out: %s", (text) => {
    expect(detectOptOut(text).optOut).toBe(false);
  });
});

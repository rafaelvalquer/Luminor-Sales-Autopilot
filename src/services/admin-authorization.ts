import { AuthorizationError } from "../core/errors.js";

/**
 * Autorização administrativa de uso único em memória.
 * Só a API local autenticada (token de admin) constrói este objeto.
 * Ferramentas MCP nunca recebem nem fabricam esta autorização.
 */

const ADMIN_BRAND: unique symbol = Symbol("luminor.admin-authorization");

export interface AdminAuthorization {
  readonly [ADMIN_BRAND]: true;
  readonly actor: string;
}

export interface CreateAdminAuthorizationInput {
  actor: string;
  token: string | undefined;
  expectedToken: string | undefined;
}

export function createAdminAuthorization(input: CreateAdminAuthorizationInput): AdminAuthorization {
  if (!input.expectedToken) {
    throw new AuthorizationError("Token administrativo não configurado (LUMINOR_ADMIN_TOKEN).");
  }
  if (!input.token || input.token !== input.expectedToken) {
    throw new AuthorizationError("Autorização administrativa inválida.");
  }
  return { [ADMIN_BRAND]: true, actor: input.actor };
}

export function assertAdminAuthorization(value: unknown): asserts value is AdminAuthorization {
  if (
    typeof value !== "object" ||
    value === null ||
    (value as Record<symbol, unknown>)[ADMIN_BRAND] !== true
  ) {
    throw new AuthorizationError(
      "Ação administrativa exige autorização humana válida. O Codex não pode executá-la.",
    );
  }
}

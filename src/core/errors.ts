/** Erros tipados do domínio, traduzíveis para respostas MCP e HTTP. */
export class LuminorError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details?: unknown,
    readonly retryable = false,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends LuminorError {
  constructor(message: string, details?: unknown) {
    super("validation_error", message, details);
  }
}

export class BusinessRuleError extends LuminorError {
  constructor(message: string, details?: unknown) {
    super("business_rule_violation", message, details);
  }
}

export class AuthorizationError extends LuminorError {
  constructor(message: string, details?: unknown) {
    super("authorization_error", message, details);
  }
}

export class NotFoundError extends LuminorError {
  constructor(entity: string, id: string) {
    super("not_found", `${entity} não encontrado: ${id}`, { entity, id });
  }
}

export class ConflictError extends LuminorError {
  constructor(message: string, details?: unknown) {
    super("conflict", message, details);
  }
}

export class ExternalServiceError extends LuminorError {
  constructor(service: string, message: string, details?: unknown) {
    super("external_service_error", `[${service}] ${message}`, details, true);
  }
}

export interface SerializedError {
  code: string;
  message: string;
  details?: unknown;
  retryable: boolean;
}

export function serializeError(error: unknown): SerializedError {
  if (error instanceof LuminorError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.details === undefined ? {} : { details: error.details }),
      retryable: error.retryable,
    };
  }
  if (error instanceof Error) {
    return { code: "internal_error", message: error.message, retryable: false };
  }
  return { code: "internal_error", message: String(error), retryable: false };
}

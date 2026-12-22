import { ExternalServiceError, ValidationError } from "../../core/errors.js";

/**
 * Cliente local para controlar o gateway WhatsApp que roda no processo da API.
 * O processo MCP não possui a sessão do WhatsApp; ele apenas consulta status e
 * solicita a página de conexão (QR) via HTTP em 127.0.0.1.
 */

export interface GatewayStatus {
  enabled?: boolean;
  state: string;
  qr: string | null;
  lastError: string | null;
  connectedAt: number | null;
  updatedAt: number;
  workerRunning?: boolean;
}

export interface GatewayConnectPage {
  url: string;
  expiresAt: number;
}

export interface GatewayControlClient {
  status(): Promise<GatewayStatus>;
  connectPage(): Promise<GatewayConnectPage>;
}

export interface GatewayControlOptions {
  baseUrl: string;
  operatorToken: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export function createGatewayControlClient(options: GatewayControlOptions): GatewayControlClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const baseUrl = options.baseUrl.replace(/\/+$/, "");

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        ...init,
        headers: {
          "x-operator-token": options.operatorToken,
          ...(init.headers ?? {}),
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new ExternalServiceError("luminor-api", `API local indisponível em ${baseUrl}: ${error instanceof Error ? error.message : String(error)}`);
    }
    const text = await response.text();
    if (!response.ok) {
      throw new ExternalServiceError("luminor-api", `HTTP ${response.status} em ${path}: ${text.slice(0, 200)}`);
    }
    return (text ? JSON.parse(text) : {}) as T;
  }

  return {
    status: () => request<GatewayStatus>("/internal/whatsapp/status"),
    connectPage: () => request<GatewayConnectPage>("/internal/whatsapp/connect-page", { method: "POST" }),
  };
}

/** Monta o cliente a partir do ambiente local (a sessão da API roda na mesma máquina). */
export function gatewayControlFromEnv(source: NodeJS.ProcessEnv = process.env): GatewayControlClient {
  const token = source.LUMINOR_OPERATOR_TOKEN;
  if (!token) {
    throw new ValidationError("LUMINOR_OPERATOR_TOKEN ausente: configure o .env para controlar o gateway WhatsApp.");
  }
  const host = source.LUMINOR_API_HOST ?? "127.0.0.1";
  const port = source.LUMINOR_API_PORT ?? "4780";
  const baseUrl = source.LUMINOR_API_BASE_URL ?? `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port}`;
  return createGatewayControlClient({ baseUrl, operatorToken: token });
}

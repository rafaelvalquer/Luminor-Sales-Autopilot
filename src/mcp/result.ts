import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { serializeError } from "../core/errors.js";

export function ok(data: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

export function fail(error: unknown): CallToolResult {
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify(serializeError(error), null, 2) }],
  };
}

/** Executa um caso de uso e converte erros tipados em resposta MCP estruturada. */
export async function runTool(fn: () => unknown | Promise<unknown>): Promise<CallToolResult> {
  try {
    return ok(await fn());
  } catch (error) {
    return fail(error);
  }
}

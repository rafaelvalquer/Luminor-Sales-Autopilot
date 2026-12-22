import pino, { type Logger } from "pino";

export interface LoggerOptions {
  level?: string;
  /** MCP via stdio nunca pode escrever logs em stdout. */
  stderrOnly?: boolean;
  pretty?: boolean;
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const level = options.level ?? process.env.LOG_LEVEL ?? "info";
  const usePretty = options.pretty ?? process.env.NODE_ENV !== "production";
  const destination = options.stderrOnly ? 2 : 1;

  if (usePretty) {
    try {
      return pino(
        {
          level,
          transport: {
            target: "pino-pretty",
            options: { colorize: true, destination, singleLine: true },
          },
        },
      );
    } catch {
      // pino-pretty indisponível: usa JSON puro.
    }
  }

  return pino({ level }, pino.destination(destination));
}

export type { Logger };

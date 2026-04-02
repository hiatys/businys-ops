import type { Middleware, MiddlewareContext, MiddlewareResult } from "../types.js";

interface AuditOptions {
  /** Output function — defaults to console.error (stderr, stdio-safe) */
  log?: (entry: string) => void;
  /** Keys to redact from input (default: common secrets) */
  redactFields?: string[];
  /** Max chars for output summary (default 500) */
  outputMaxLength?: number;
}

const DEFAULT_REDACT = ["password", "token", "secret", "api_key", "apiKey"];

function redactInput(
  input: Record<string, unknown>,
  fields: string[],
): Record<string, unknown> {
  const out = { ...input };
  for (const key of fields) {
    if (key in out) out[key] = "[REDACTED]";
  }
  return out;
}

function truncate(str: string, max: number): string {
  return str.length > max ? str.slice(0, max) + "…" : str;
}

export function createAuditMiddleware(options?: AuditOptions): Middleware {
  const log = options?.log ?? console.error;
  const redactFields = options?.redactFields ?? DEFAULT_REDACT;
  const outputMaxLength = options?.outputMaxLength ?? 500;

  function write(ctx: MiddlewareContext, result: MiddlewareResult | null, err?: unknown) {
    try {
      const outputSummary = result
        ? truncate(result.content.map((c) => c.text).join("\n"), outputMaxLength)
        : `Error: ${err instanceof Error ? err.message : String(err)}`;

      log(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          serverName: ctx.serverName,
          agentId: ctx.agentId,
          toolName: ctx.toolName,
          toolGroup: ctx.toolGroup,
          method: ctx.method,
          path: ctx.path,
          input: redactInput(ctx.input, redactFields),
          outputSummary,
          durationMs: result?.durationMs ?? Date.now() - ctx.startedAt,
          statusCode: result?.statusCode ?? 500,
          isError: result?.isError ?? true,
        }),
      );
    } catch {
      // never let logging break the pipeline
    }
  }

  return {
    name: "audit",
    async execute(ctx, next) {
      let result: MiddlewareResult;
      try {
        result = await next();
      } catch (err) {
        write(ctx, null, err);
        throw err;
      }
      write(ctx, result);
      return result;
    },
  };
}

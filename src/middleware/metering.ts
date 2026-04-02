import type { Middleware } from "../types.js";
import type { StorageAdapter, ToolCallRecord } from "../types.js";

interface MeteringOptions {
  storage: StorageAdapter;
  /** Redact these input fields before storing (default: common secrets) */
  redactFields?: string[];
}

const DEFAULT_REDACT = ["password", "token", "secret", "api_key", "apiKey"];

let callIdCounter = 0;
function newId(): string {
  return `${Date.now()}-${++callIdCounter}`;
}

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

export function createMeteringMiddleware(options: MeteringOptions): Middleware {
  const { storage } = options;
  const redactFields = options.redactFields ?? DEFAULT_REDACT;

  return {
    name: "metering",
    async execute(ctx, next) {
      const result = await next();
      const durationMs = result.durationMs ?? Date.now() - ctx.startedAt;

      const record: ToolCallRecord = {
        id: newId(),
        serverName: ctx.serverName,
        agentId: ctx.agentId,
        toolName: ctx.toolName,
        toolGroup: ctx.toolGroup,
        input: redactInput(ctx.input, redactFields),
        output: result.content.map((c) => c.text).join("\n").slice(0, 500),
        isError: result.isError ?? false,
        ...(result.statusCode !== undefined && { statusCode: result.statusCode }),
        durationMs,
        timestamp: Date.now(),
      };

      // Fire-and-forget — never block the response
      storage.recordCall(record).catch(() => {});

      return { ...result, durationMs };
    },
  };
}

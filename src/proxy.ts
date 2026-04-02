import type { Middleware, StorageAdapter, MiddlewareContext, MiddlewareResult, NextFn } from "./types.js";
import { runMiddleware } from "./pipeline.js";
import { MemoryAdapter } from "./storage/memory.js";
import { createReputationMiddleware } from "./middleware/reputation.js";
import { createRateLimitMiddleware } from "./middleware/rate-limit.js";
import { createMeteringMiddleware } from "./middleware/metering.js";
import { createAuditMiddleware } from "./middleware/audit.js";
import { createConfirmationMiddleware } from "./middleware/confirmation.js";

interface ProxyOptions {
  /** Storage backend (default: in-memory) */
  storage?: StorageAdapter;
  /** Rate limit options */
  rateLimit?: {
    globalMax?: number;
    groupMax?: number;
    windowMs?: number;
  };
  /** Disable specific middleware layers */
  disable?: {
    reputation?: boolean;
    rateLimit?: boolean;
    metering?: boolean;
    audit?: boolean;
    confirmation?: boolean;
  };
  /** Audit log output function (default: stderr) */
  auditLog?: (entry: string) => void;
  /** Additional custom middleware (appended after built-ins) */
  middleware?: Middleware[];
}

interface MCPProxy {
  /** The assembled middleware pipeline */
  middleware: Middleware[];
  /** The storage adapter */
  storage: StorageAdapter;
  /**
   * Run the pipeline directly (without an MCP server).
   * Useful for testing or wrapping custom handlers.
   */
  run(ctx: MiddlewareContext, handler: NextFn): Promise<MiddlewareResult>;
}

/**
 * Assemble the full mcp-ops middleware pipeline.
 *
 * Default order:
 * 1. Reputation check (blocks/throttles bad agents)
 * 2. Rate limiting (per-agent + per-group)
 * 3. Confirmation check (destructive actions require confirm: true)
 * 4. Metering (records every call to storage)
 * 5. Audit log (structured JSON to stderr)
 * 6. Custom middleware (if provided)
 */
export function createMCPProxy(options?: ProxyOptions): MCPProxy {
  const storage = options?.storage ?? new MemoryAdapter();
  const disable = options?.disable ?? {};

  const stack: Middleware[] = [];

  if (!disable.reputation) {
    stack.push(createReputationMiddleware(storage));
  }

  if (!disable.rateLimit) {
    stack.push(createRateLimitMiddleware({
      ...options?.rateLimit,
      onLimitExceeded: (ctx) => {
        storage.updateReputation(ctx.agentId, "rate_limit").catch(() => {});
      },
    }));
  }

  if (!disable.confirmation) {
    stack.push(createConfirmationMiddleware());
  }

  if (!disable.metering) {
    stack.push(createMeteringMiddleware({ storage }));
  }

  if (!disable.audit) {
    stack.push(createAuditMiddleware(options?.auditLog !== undefined ? { log: options.auditLog } : undefined));
  }

  for (const mw of options?.middleware ?? []) {
    stack.push(mw);
  }

  return {
    middleware: stack,
    storage,
    run(ctx, handler) {
      return runMiddleware(stack, ctx, handler);
    },
  };
}

import type { Middleware } from "../types.js";

interface RateLimitOptions {
  /** Max calls per window per agent (default 100) */
  globalMax?: number;
  /** Max calls per window per agent+group (default 20) */
  groupMax?: number;
  /** Window size in ms (default 60_000) */
  windowMs?: number;
  /** Called when a limit is enforced. Fire-and-forget. */
  onLimitExceeded?: (ctx: {
    agentId: string;
    toolGroup: string;
    limitType: "global" | "group";
    limit: number;
    count: number;
    windowMs: number;
  }) => void;
}

interface WindowEntry {
  count: number;
  resetAt: number;
}

export function createRateLimitMiddleware(options?: RateLimitOptions): Middleware {
  const globalMax = options?.globalMax ?? 100;
  const groupMax = options?.groupMax ?? 20;
  const windowMs = options?.windowMs ?? 60_000;
  const onLimitExceeded = options?.onLimitExceeded;

  const store = new Map<string, WindowEntry>();
  let lastCleanup = Date.now();

  function cleanup() {
    const now = Date.now();
    if (now - lastCleanup < 60_000) return;
    lastCleanup = now;
    for (const [key, entry] of store) {
      if (entry.resetAt < now) store.delete(key);
    }
  }

  function check(key: string, max: number): { allowed: boolean; retryAfterMs: number } {
    cleanup();
    const now = Date.now();
    const entry = store.get(key);

    if (!entry || entry.resetAt < now) {
      store.set(key, { count: 1, resetAt: now + windowMs });
      return { allowed: true, retryAfterMs: 0 };
    }

    if (entry.count >= max) {
      return { allowed: false, retryAfterMs: entry.resetAt - now };
    }

    entry.count++;
    return { allowed: true, retryAfterMs: 0 };
  }

  return {
    name: "rate-limit",
    async execute(ctx, next) {
      const globalResult = check(ctx.agentId, globalMax);
      if (!globalResult.allowed) {
        const retrySeconds = Math.ceil(globalResult.retryAfterMs / 1000);
        onLimitExceeded?.({ agentId: ctx.agentId, toolGroup: ctx.toolGroup, limitType: "global", limit: globalMax, count: globalMax, windowMs });
        return {
          content: [{ type: "text", text: `Rate limit exceeded. Retry after ${retrySeconds}s.` }],
          isError: true,
          statusCode: 429,
          durationMs: Date.now() - ctx.startedAt,
        };
      }

      const groupResult = check(`${ctx.agentId}:${ctx.toolGroup}`, groupMax);
      if (!groupResult.allowed) {
        const retrySeconds = Math.ceil(groupResult.retryAfterMs / 1000);
        onLimitExceeded?.({ agentId: ctx.agentId, toolGroup: ctx.toolGroup, limitType: "group", limit: groupMax, count: groupMax, windowMs });
        return {
          content: [{ type: "text", text: `Rate limit exceeded for ${ctx.toolGroup}. Retry after ${retrySeconds}s.` }],
          isError: true,
          statusCode: 429,
          durationMs: Date.now() - ctx.startedAt,
        };
      }

      return next();
    },
  };
}

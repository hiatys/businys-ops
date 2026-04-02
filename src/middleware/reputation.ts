import type { Middleware, ReputationSignal } from "../types.js";
import type { StorageAdapter } from "../types.js";

/** Simple non-cryptographic hash for loop detection. */
function hashCall(toolName: string, input: Record<string, unknown>): string {
  const str = toolName + JSON.stringify(input);
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  }
  return String(h >>> 0);
}

export function createReputationMiddleware(storage: StorageAdapter): Middleware {
  return {
    name: "reputation",
    async execute(ctx, next) {
      // 1. Access check
      const rep = await storage.getReputation(ctx.agentId);
      if (rep?.status === "blocked") {
        return {
          content: [{ type: "text", text: "Agent blocked due to reputation score. Contact support to restore access." }],
          isError: true,
          statusCode: 403,
          durationMs: Date.now() - ctx.startedAt,
        };
      }

      // 2. Loop detection
      const hash = hashCall(ctx.toolName, ctx.input);
      const isLoop = await storage.checkLoop(ctx.agentId, hash);
      if (isLoop) {
        storage.updateReputation(ctx.agentId, "loop"); // fire-and-forget
        return {
          content: [{ type: "text", text: `Loop detected: repeated identical call to ${ctx.toolName}. Check your agent logic.` }],
          isError: true,
          statusCode: 429,
          durationMs: Date.now() - ctx.startedAt,
        };
      }

      // 3. Execute downstream
      const result = await next();

      // 4. Record outcome signal (fire-and-forget)
      let signal: ReputationSignal;
      if (result.isError) {
        signal = result.statusCode === 429 ? "rate_limit" : "error";
      } else {
        signal = "success";
      }
      storage.updateReputation(ctx.agentId, signal);

      // 5. Append warning to throttled agents
      if (rep?.status === "throttled") {
        return {
          ...result,
          content: [
            ...result.content,
            { type: "text", text: `⚠️ Agent reputation is low (score: ${rep.score}). Repeated errors will result in a block.` },
          ],
        };
      }

      return result;
    },
  };
}

import { describe, it, expect, vi } from "vitest";
import { MemoryAdapter } from "../storage/memory.js";
import { createReputationMiddleware } from "../middleware/reputation.js";
import { createRateLimitMiddleware } from "../middleware/rate-limit.js";
import { createConfirmationMiddleware } from "../middleware/confirmation.js";
import type { MiddlewareContext, MiddlewareResult } from "../types.js";

function makeCtx(overrides?: Partial<MiddlewareContext>): MiddlewareContext {
  return {
    toolName: "get_clients",
    toolGroup: "clients",
    toolTier: "core",
    method: "GET",
    path: "/clients",
    input: {},
    agentId: "agent-1",
    serverName: "test",
    startedAt: Date.now(),
    destructive: false,
    ...overrides,
  };
}

const okResult: MiddlewareResult = {
  content: [{ type: "text", text: "data" }],
  durationMs: 10,
};

const next = vi.fn().mockResolvedValue(okResult);

describe("createReputationMiddleware", () => {
  it("passes through for unknown agent", async () => {
    const adapter = new MemoryAdapter();
    const mw = createReputationMiddleware(adapter);
    const result = await mw.execute(makeCtx(), next);
    expect(result.isError).toBeFalsy();
  });

  it("blocks agent with blocked status", async () => {
    const adapter = new MemoryAdapter();
    // Force agent into blocked state
    for (let i = 0; i < 21; i++) {
      await adapter.updateReputation("agent-1", "loop"); // -50 each → 100 - 21*50 = min 0
    }
    const mw = createReputationMiddleware(adapter);
    const result = await mw.execute(makeCtx({ agentId: "agent-1" }), next);
    expect(result.isError).toBe(true);
    expect(result.statusCode).toBe(403);
  });

  it("appends warning for throttled agent", async () => {
    const adapter = new MemoryAdapter();
    // Drop to throttled range (score 25): 100 - 15*5 = 25
    for (let i = 0; i < 15; i++) {
      await adapter.updateReputation("agent-1", "error");
    }
    const mw = createReputationMiddleware(adapter);
    const result = await mw.execute(makeCtx({ agentId: "agent-1" }), next);
    expect(result.isError).toBeFalsy();
    expect(result.content.some((c) => c.text.includes("reputation is low"))).toBe(true);
  });
});

describe("createRateLimitMiddleware", () => {
  it("allows calls within limit", async () => {
    const mw = createRateLimitMiddleware({ globalMax: 5 });
    const result = await mw.execute(makeCtx(), next);
    expect(result.isError).toBeFalsy();
  });

  it("blocks calls over global limit", async () => {
    const mw = createRateLimitMiddleware({ globalMax: 2, windowMs: 60_000 });
    await mw.execute(makeCtx(), next);
    await mw.execute(makeCtx(), next);
    const result = await mw.execute(makeCtx(), next);
    expect(result.isError).toBe(true);
    expect(result.statusCode).toBe(429);
    expect(result.content[0]!.text).toContain("Rate limit exceeded");
  });

  it("fires onLimitExceeded callback", async () => {
    const onLimit = vi.fn();
    const mw = createRateLimitMiddleware({ globalMax: 1, onLimitExceeded: onLimit });
    await mw.execute(makeCtx(), next);
    await mw.execute(makeCtx(), next); // exceeds
    expect(onLimit).toHaveBeenCalledOnce();
  });
});

describe("createConfirmationMiddleware", () => {
  it("passes non-destructive calls", async () => {
    const mw = createConfirmationMiddleware();
    const result = await mw.execute(makeCtx({ destructive: false }), next);
    expect(result.isError).toBeFalsy();
  });

  it("blocks destructive calls without confirm", async () => {
    const mw = createConfirmationMiddleware();
    const result = await mw.execute(makeCtx({ destructive: true, input: {} }), next);
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("destructive");
  });

  it("allows destructive calls with confirm: true", async () => {
    const mw = createConfirmationMiddleware();
    const result = await mw.execute(makeCtx({ destructive: true, input: { confirm: true } }), next);
    expect(result.isError).toBeFalsy();
  });
});

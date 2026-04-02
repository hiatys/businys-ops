import { describe, it, expect, vi } from "vitest";
import { runMiddleware } from "../pipeline.js";
import type { Middleware, MiddlewareContext, MiddlewareResult } from "../types.js";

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
  content: [{ type: "text", text: "ok" }],
};

describe("runMiddleware", () => {
  it("calls handler when no middleware", async () => {
    const handler = vi.fn().mockResolvedValue(okResult);
    const result = await runMiddleware([], makeCtx(), handler);
    expect(result).toBe(okResult);
    expect(handler).toHaveBeenCalledOnce();
  });

  it("executes middleware in order", async () => {
    const order: string[] = [];
    const mw1: Middleware = {
      name: "first",
      async execute(ctx, next) {
        order.push("before-first");
        const r = await next();
        order.push("after-first");
        return r;
      },
    };
    const mw2: Middleware = {
      name: "second",
      async execute(ctx, next) {
        order.push("before-second");
        const r = await next();
        order.push("after-second");
        return r;
      },
    };
    const handler = vi.fn().mockImplementation(async () => {
      order.push("handler");
      return okResult;
    });

    await runMiddleware([mw1, mw2], makeCtx(), handler);
    expect(order).toEqual(["before-first", "before-second", "handler", "after-second", "after-first"]);
  });

  it("short-circuits if middleware returns early", async () => {
    const handler = vi.fn();
    const blocker: Middleware = {
      name: "blocker",
      async execute() {
        return { content: [{ type: "text", text: "blocked" }], isError: true, statusCode: 403 };
      },
    };
    await runMiddleware([blocker], makeCtx(), handler);
    expect(handler).not.toHaveBeenCalled();
  });

  it("rejects if next() called multiple times", async () => {
    const badMiddleware: Middleware = {
      name: "bad",
      async execute(ctx, next) {
        await next();
        return next(); // called twice
      },
    };
    await expect(runMiddleware([badMiddleware], makeCtx(), vi.fn().mockResolvedValue(okResult)))
      .rejects.toThrow("next() called multiple times");
  });
});

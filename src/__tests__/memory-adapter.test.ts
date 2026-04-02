import { describe, it, expect, beforeEach } from "vitest";
import { MemoryAdapter } from "../storage/memory.js";
import type { ToolCallRecord } from "../types.js";

function makeCall(overrides?: Partial<ToolCallRecord>): ToolCallRecord {
  return {
    id: Math.random().toString(36).slice(2),
    serverName: "test-server",
    agentId: "agent-1",
    toolName: "get_clients",
    toolGroup: "clients",
    input: { limit: 10 },
    output: "[]",
    isError: false,
    durationMs: 42,
    timestamp: Date.now(),
    ...overrides,
  };
}

describe("MemoryAdapter", () => {
  let adapter: MemoryAdapter;

  beforeEach(() => {
    adapter = new MemoryAdapter();
  });

  it("stores and retrieves calls", async () => {
    const call = makeCall();
    await adapter.recordCall(call);
    const calls = await adapter.getCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.id).toBe(call.id);
  });

  it("returns most recent first", async () => {
    await adapter.recordCall(makeCall({ id: "a", timestamp: 1000 }));
    await adapter.recordCall(makeCall({ id: "b", timestamp: 2000 }));
    const calls = await adapter.getCalls();
    expect(calls[0]!.id).toBe("b");
    expect(calls[1]!.id).toBe("a");
  });

  it("filters by agentId", async () => {
    await adapter.recordCall(makeCall({ agentId: "agent-1" }));
    await adapter.recordCall(makeCall({ agentId: "agent-2" }));
    const calls = await adapter.getCalls({ agentId: "agent-1" });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.agentId).toBe("agent-1");
  });

  it("respects maxCalls ring buffer", async () => {
    const small = new MemoryAdapter({ maxCalls: 3 });
    for (let i = 0; i < 5; i++) {
      await small.recordCall(makeCall({ id: `call-${i}` }));
    }
    const calls = await small.getCalls({ limit: 10 });
    expect(calls).toHaveLength(3);
  });

  it("computes stats", async () => {
    await adapter.recordCall(makeCall({ isError: false, durationMs: 100 }));
    await adapter.recordCall(makeCall({ isError: true, durationMs: 200 }));
    const stats = await adapter.getStats();
    expect(stats.totalCalls).toBe(2);
    expect(stats.errorCalls).toBe(1);
    expect(stats.errorRate).toBe(0.5);
    expect(stats.avgDurationMs).toBe(150);
  });

  it("creates reputation on first signal", async () => {
    await adapter.updateReputation("agent-1", "success");
    const rep = await adapter.getReputation("agent-1");
    expect(rep).not.toBeNull();
    expect(rep!.score).toBe(101); // 100 + 1
    expect(rep!.status).toBe("active");
    expect(rep!.successfulCalls).toBe(1);
  });

  it("applies error signal correctly", async () => {
    await adapter.updateReputation("agent-1", "error");
    const rep = await adapter.getReputation("agent-1");
    expect(rep!.score).toBe(95); // 100 - 5
    expect(rep!.errorCalls).toBe(1);
  });

  it("blocks agent at score <= 0", async () => {
    // Apply enough errors to drop below 0
    for (let i = 0; i < 25; i++) {
      await adapter.updateReputation("agent-1", "error"); // -5 each = -125
    }
    const rep = await adapter.getReputation("agent-1");
    expect(rep!.score).toBe(0);
    expect(rep!.status).toBe("blocked");
  });

  it("throttles agent at score <= 25", async () => {
    // Drop score to 25 range: start at 100, need to reach 25 range
    // 100 - (15 * 5) = 25
    for (let i = 0; i < 15; i++) {
      await adapter.updateReputation("agent-1", "error");
    }
    const rep = await adapter.getReputation("agent-1");
    expect(rep!.score).toBe(25);
    expect(rep!.status).toBe("throttled");
  });

  it("caps score at MAX_SCORE (1000)", async () => {
    for (let i = 0; i < 1100; i++) {
      await adapter.updateReputation("agent-1", "success");
    }
    const rep = await adapter.getReputation("agent-1");
    expect(rep!.score).toBe(1000);
  });

  it("detects loop after 3 identical calls", async () => {
    const hash = "abc123";
    expect(await adapter.checkLoop("agent-1", hash)).toBe(false);
    expect(await adapter.checkLoop("agent-1", hash)).toBe(false);
    expect(await adapter.checkLoop("agent-1", hash)).toBe(true);
  });

  it("does not flag loop for different calls", async () => {
    expect(await adapter.checkLoop("agent-1", "hash-a")).toBe(false);
    expect(await adapter.checkLoop("agent-1", "hash-b")).toBe(false);
    expect(await adapter.checkLoop("agent-1", "hash-c")).toBe(false);
  });

  it("notifies subscribers on recordCall", async () => {
    const received: ToolCallRecord[] = [];
    const unsub = adapter.subscribe((r) => received.push(r));
    const call = makeCall();
    await adapter.recordCall(call);
    expect(received).toHaveLength(1);
    expect(received[0]!.id).toBe(call.id);
    unsub();
    await adapter.recordCall(makeCall());
    expect(received).toHaveLength(1); // no more after unsub
  });

  it("clear resets all state", async () => {
    await adapter.recordCall(makeCall());
    await adapter.updateReputation("agent-1", "error");
    adapter.clear();
    const calls = await adapter.getCalls();
    const rep = await adapter.getReputation("agent-1");
    expect(calls).toHaveLength(0);
    expect(rep).toBeNull();
  });
});

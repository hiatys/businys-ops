import type {
  StorageAdapter,
  ToolCallRecord,
  CallStats,
  ReputationRecord,
  ReputationSignal,
  ReputationStatus,
  RecentCall,
} from "../types.js";

const SIGNAL_IMPACT: Record<ReputationSignal, number> = {
  success: +1,
  error: -5,
  loop: -50,
  rate_limit: -25,
  schema_violation: -25,
};

const MAX_SCORE = 1000;
const THROTTLE_THRESHOLD = 25; // score ≤ 25 → throttled
const BLOCK_THRESHOLD = 0;     // score ≤ 0  → blocked
const LOOP_BUFFER_SIZE = 5;
const LOOP_THRESHOLD = 3;      // 3+ of last 5 identical → loop

function computeStatus(score: number): ReputationStatus {
  if (score <= BLOCK_THRESHOLD) return "blocked";
  if (score <= THROTTLE_THRESHOLD) return "throttled";
  return "active";
}

interface AgentLoopState {
  buffer: RecentCall[];
}

export class MemoryAdapter implements StorageAdapter {
  private calls: ToolCallRecord[] = [];
  private readonly maxCalls: number;
  private reputations = new Map<string, ReputationRecord>();
  private loopState = new Map<string, AgentLoopState>();
  private listeners = new Set<(record: ToolCallRecord) => void>();

  constructor(options?: { maxCalls?: number }) {
    this.maxCalls = options?.maxCalls ?? 1000;
  }

  async recordCall(record: ToolCallRecord): Promise<void> {
    this.calls.push(record);
    if (this.calls.length > this.maxCalls) {
      this.calls = this.calls.slice(-this.maxCalls);
    }
    for (const listener of this.listeners) {
      try {
        listener(record);
      } catch {
        // never let a listener break storage
      }
    }
  }

  async getCalls(options?: {
    limit?: number;
    offset?: number;
    agentId?: string;
  }): Promise<ToolCallRecord[]> {
    let result = [...this.calls].reverse(); // most recent first
    if (options?.agentId) {
      result = result.filter((c) => c.agentId === options.agentId);
    }
    const offset = options?.offset ?? 0;
    const limit = options?.limit ?? 50;
    return result.slice(offset, offset + limit);
  }

  async getStats(): Promise<CallStats> {
    const total = this.calls.length;
    if (total === 0) {
      return {
        totalCalls: 0,
        errorCalls: 0,
        errorRate: 0,
        avgDurationMs: 0,
        callsLastMinute: 0,
        topTools: [],
        topAgents: [],
      };
    }

    const errors = this.calls.filter((c) => c.isError).length;
    const totalDuration = this.calls.reduce((s, c) => s + c.durationMs, 0);
    const oneMinuteAgo = Date.now() - 60_000;
    const recent = this.calls.filter((c) => c.timestamp >= oneMinuteAgo).length;

    const toolCounts = new Map<string, number>();
    const agentCounts = new Map<string, number>();
    for (const c of this.calls) {
      toolCounts.set(c.toolName, (toolCounts.get(c.toolName) ?? 0) + 1);
      agentCounts.set(c.agentId, (agentCounts.get(c.agentId) ?? 0) + 1);
    }

    const topTools = [...toolCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([toolName, count]) => ({ toolName, count }));

    const topAgents = [...agentCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([agentId, count]) => ({ agentId, count }));

    return {
      totalCalls: total,
      errorCalls: errors,
      errorRate: errors / total,
      avgDurationMs: totalDuration / total,
      callsLastMinute: recent,
      topTools,
      topAgents,
    };
  }

  async getReputation(agentId: string): Promise<ReputationRecord | null> {
    const rep = this.reputations.get(agentId);
    return rep ? { ...rep } : null;
  }

  async updateReputation(agentId: string, signal: ReputationSignal): Promise<void> {
    const now = Date.now();
    const existing = this.reputations.get(agentId);

    if (!existing) {
      const score = Math.min(MAX_SCORE, Math.max(0, 100 + (SIGNAL_IMPACT[signal] ?? 0)));
      const rep: ReputationRecord = {
        agentId,
        score,
        status: computeStatus(score),
        totalCalls: signal === "success" || signal === "error" ? 1 : 0,
        successfulCalls: signal === "success" ? 1 : 0,
        errorCalls: signal === "error" ? 1 : 0,
        loopDetections: signal === "loop" ? 1 : 0,
        rateLimitBreaches: signal === "rate_limit" ? 1 : 0,
        schemaViolations: signal === "schema_violation" ? 1 : 0,
        createdAt: now,
        updatedAt: now,
      };
      this.reputations.set(agentId, rep);
      return;
    }

    const delta = SIGNAL_IMPACT[signal] ?? 0;
    const newScore = Math.min(MAX_SCORE, Math.max(0, existing.score + delta));

    existing.score = newScore;
    existing.status = computeStatus(newScore);
    existing.updatedAt = now;
    if (signal === "success") { existing.totalCalls++; existing.successfulCalls++; }
    else if (signal === "error") { existing.totalCalls++; existing.errorCalls++; }
    else if (signal === "loop") { existing.loopDetections++; }
    else if (signal === "rate_limit") { existing.rateLimitBreaches++; }
    else if (signal === "schema_violation") { existing.schemaViolations++; }
  }

  async checkLoop(agentId: string, hash: string): Promise<boolean> {
    const now = Date.now();
    let state = this.loopState.get(agentId);
    if (!state) {
      state = { buffer: [] };
      this.loopState.set(agentId, state);
    }

    // Add current call to ring buffer
    state.buffer.push({ hash, at: now });
    if (state.buffer.length > LOOP_BUFFER_SIZE) {
      state.buffer = state.buffer.slice(-LOOP_BUFFER_SIZE);
    }

    // Count matching hashes in the buffer (including the one just added)
    const matchCount = state.buffer.filter((c) => c.hash === hash).length;
    return matchCount >= LOOP_THRESHOLD;
  }

  subscribe(listener: (record: ToolCallRecord) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Clear all data (useful in tests). */
  clear(): void {
    this.calls = [];
    this.reputations.clear();
    this.loopState.clear();
  }
}

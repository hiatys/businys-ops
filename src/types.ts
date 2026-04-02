// Core types for @hiatys/mcp-ops.
// No external dependencies.

// ── Pipeline ──────────────────────────────────────────────────────────────────

export interface MiddlewareContext {
  toolName: string;
  toolGroup: string;
  toolTier: "core" | "craft" | "kit";
  method: string;
  path: string;
  input: Record<string, unknown>;
  agentId: string;
  serverName: string;
  startedAt: number;
  destructive: boolean;
}

export interface MiddlewareResult {
  content: Array<{ type: string; text: string }>;
  isError?: boolean;
  statusCode?: number;
  durationMs?: number;
}

export type NextFn = () => Promise<MiddlewareResult>;

export interface Middleware {
  name: string;
  execute: (ctx: MiddlewareContext, next: NextFn) => Promise<MiddlewareResult>;
}

// ── Calls ─────────────────────────────────────────────────────────────────────

export interface ToolCallRecord {
  id: string;
  serverName: string;
  agentId: string;
  toolName: string;
  toolGroup: string;
  input: Record<string, unknown>;
  output: string;
  isError: boolean;
  statusCode?: number;
  durationMs: number;
  timestamp: number; // ms since epoch
}

export interface CallStats {
  totalCalls: number;
  errorCalls: number;
  errorRate: number;
  avgDurationMs: number;
  callsLastMinute: number;
  topTools: Array<{ toolName: string; count: number }>;
  topAgents: Array<{ agentId: string; count: number }>;
}

// ── Reputation ────────────────────────────────────────────────────────────────

export type ReputationSignal =
  | "success"
  | "error"
  | "loop"
  | "rate_limit"
  | "schema_violation";

export type ReputationStatus = "active" | "throttled" | "blocked";

export interface ReputationRecord {
  agentId: string;
  score: number;
  status: ReputationStatus;
  totalCalls: number;
  successfulCalls: number;
  errorCalls: number;
  loopDetections: number;
  rateLimitBreaches: number;
  schemaViolations: number;
  createdAt: number;
  updatedAt: number;
}

// Ring buffer entry for per-agent loop detection
export interface RecentCall {
  hash: string;
  at: number;
}

// ── Storage ───────────────────────────────────────────────────────────────────

export interface StorageAdapter {
  /** Persist a completed tool call. */
  recordCall(record: ToolCallRecord): Promise<void>;

  /** Paginated call history, most recent first. */
  getCalls(options?: { limit?: number; offset?: number; agentId?: string }): Promise<ToolCallRecord[]>;

  /** Aggregated stats across all stored calls. */
  getStats(): Promise<CallStats>;

  /** Current reputation for an agent. Returns null if never seen. */
  getReputation(agentId: string): Promise<ReputationRecord | null>;

  /** Apply a signal and update the reputation record. */
  updateReputation(agentId: string, signal: ReputationSignal): Promise<void>;

  /**
   * Check the last N calls per agent for loop detection.
   * Returns true if 3+ of the last 5 calls share the same hash.
   */
  checkLoop(agentId: string, hash: string): Promise<boolean>;

  /** Subscribe to new call records (for SSE). Returns unsubscribe fn. */
  subscribe(listener: (record: ToolCallRecord) => void): () => void;
}

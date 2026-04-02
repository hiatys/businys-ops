// @businys/ops — Production MCP middleware + Observer Mode dashboard
// Part of businys.dev — See everything. Monetize anything. Trust completely.
// Zero @hiatys/* imports. Standalone npm package.

// ── Types ─────────────────────────────────────────────────────────────────────
export type {
  Middleware,
  MiddlewareContext,
  MiddlewareResult,
  NextFn,
  ToolCallRecord,
  CallStats,
  ReputationSignal,
  ReputationStatus,
  ReputationRecord,
  StorageAdapter,
} from "./types.js";

// ── Pipeline ──────────────────────────────────────────────────────────────────
export { runMiddleware } from "./pipeline.js";

// ── Storage ───────────────────────────────────────────────────────────────────
export { MemoryAdapter } from "./storage/memory.js";

// ── Middleware (individual) ───────────────────────────────────────────────────
export { createReputationMiddleware } from "./middleware/reputation.js";
export { createRateLimitMiddleware } from "./middleware/rate-limit.js";
export { createMeteringMiddleware } from "./middleware/metering.js";
export { createAuditMiddleware } from "./middleware/audit.js";
export { createConfirmationMiddleware } from "./middleware/confirmation.js";

// ── Observer Mode ─────────────────────────────────────────────────────────────
export { observe } from "./observer.js";

// ── Full pipeline (batteries-included) ───────────────────────────────────────
export { createMCPProxy } from "./proxy.js";

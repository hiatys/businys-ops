# @businys/ops

Production middleware for MCP servers. Audit logging, rate limiting, agent reputation, and **Observer Mode** — a live dashboard that shows you exactly what's happening inside your MCP server.

```
npm install @businys/ops
```

Part of [businy.dev](https://businys.dev) — See everything. Monetize anything. Trust completely.

---

## Observer Mode

One import. No account. Dashboard at `localhost:3100`.

```ts
import { observe } from '@businys/ops';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

const ops = await observe();
// Dashboard: http://localhost:3100

const server = new McpServer({ name: 'my-server', version: '1.0.0' });

server.tool('get_weather', { city: z.string() }, async ({ city }) => {
  // ops.middleware captures this call — visible in the dashboard immediately
  return { content: [{ type: 'text', text: `Weather in ${city}: sunny` }] };
});
```

The dashboard shows every tool call in real time: agent ID, tool name, duration, status, and reputation score. SSE-powered, no polling.

![Observer Mode dashboard](https://businys.dev/images/observer-screenshot.png)

---

## Full pipeline

For production use, `createMCPProxy` assembles the complete middleware stack — reputation check, rate limiting, confirmation guard, metering, and audit log — wired in the correct order with a single call.

```ts
import { createMCPProxy, MemoryAdapter } from '@businys/ops';

const proxy = createMCPProxy({
  storage: new MemoryAdapter(),
  rateLimit: { globalMax: 100, groupMax: 20 },
});

// proxy.middleware — drop into your MCP server config
// proxy.storage   — access recorded calls programmatically
```

Default pipeline order:

```
1. Reputation     — blocks/throttles agents by behavior score
2. Rate limit     — per-agent + per-group sliding window
3. Confirmation   — destructive actions require { confirm: true }
4. Metering       — records every call to StorageAdapter
5. Audit          — structured JSON to stderr
```

---

## Individual middleware

Use pieces of the stack without the full proxy:

```ts
import {
  createReputationMiddleware,
  createRateLimitMiddleware,
  createAuditMiddleware,
  createConfirmationMiddleware,
  MemoryAdapter,
} from '@businys/ops';

const storage = new MemoryAdapter();

const middleware = [
  createReputationMiddleware(storage),
  createRateLimitMiddleware({ globalMax: 60 }),
  createAuditMiddleware(),
  createConfirmationMiddleware(),
];
```

---

## Agent reputation

Agents accumulate a reputation score (0–1000, default 100) based on behavior. Scores drop on errors, loops, and rate limit breaches. Scores recover on successful calls.

| Signal | Impact |
|---|---|
| Successful call | +1 |
| Error response | −5 |
| Loop detected | −50 |
| Rate limit breach | −25 |
| Schema violation | −25 |

| Score | Status |
|---|---|
| > 25 | Active — normal operation |
| ≤ 25 | Throttled — warning appended to every response |
| ≤ 0 | Blocked — 403 on all requests |

Loop detection uses a ring buffer of the last 5 calls per agent. Three or more identical calls (same tool + same input) triggers a loop signal.

Recovery is automatic — fix the bad behavior and accumulate successful calls.

---

## CLI

```
npx @businys/ops observe          # Start dashboard at localhost:3100
npx @businys/ops observe --port 3200
npx @businys/ops status           # Print stats from a running instance
```

---

## Storage adapters

`MemoryAdapter` is the default — zero config, in-process, ideal for development and long-running servers.

Bring your own backend by implementing the `StorageAdapter` interface:

```ts
import type { StorageAdapter } from '@businys/ops';

class PostgresAdapter implements StorageAdapter {
  async recordCall(record) { /* INSERT */ }
  async getCalls(options) { /* SELECT */ }
  async getStats() { /* aggregations */ }
  async getReputation(agentId) { /* SELECT */ }
  async updateReputation(agentId, signal) { /* UPSERT */ }
  async checkLoop(agentId, hash) { /* ring buffer check */ }
  subscribe(listener) { /* real-time feed */ return () => {}; }
}
```

---

## MCP context shape

Every middleware receives a `MiddlewareContext`:

```ts
interface MiddlewareContext {
  toolName: string;
  toolGroup: string;
  toolTier: 'core' | 'craft' | 'kit';
  method: string;
  path: string;
  input: Record<string, unknown>;
  agentId: string;      // first 15 chars of API key
  serverName: string;
  startedAt: number;    // ms since epoch
  destructive: boolean;
}
```

---

## Links

- [Docs](https://businys.dev/docs)
- [businy.dev](https://businys.dev)
- [Issues](https://github.com/hiatys/businys-ops/issues)

---

MIT License © [Hiatys Systems Ltd.](https://hiatys.com)

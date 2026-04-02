import * as http from "node:http";
import type { StorageAdapter, Middleware } from "./types.js";
import { MemoryAdapter } from "./storage/memory.js";

interface ObserveOptions {
  /** Port for the Observer dashboard (default 3100) */
  port?: number;
  /** Hostname to bind to (default "localhost") */
  hostname?: string;
  /** Custom storage adapter (default: MemoryAdapter) */
  storage?: StorageAdapter;
  /** Max calls to keep in memory when using default MemoryAdapter */
  maxCalls?: number;
}

interface ObserveResult {
  /** Middleware to add to your MCP server pipeline */
  middleware: Middleware;
  /** The storage adapter (access recorded calls programmatically) */
  storage: StorageAdapter;
  /** Shut down the Observer HTTP server */
  close: () => Promise<void>;
  /** URL of the dashboard */
  url: string;
}

function dashboardHtml(port: number): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>businys.dev — observer</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'SF Mono', 'Fira Code', monospace; background: #0d1117; color: #e6edf3; font-size: 13px; }
  header { padding: 16px 24px; border-bottom: 1px solid #21262d; display: flex; align-items: center; gap: 16px; }
  header h1 { font-size: 14px; font-weight: 600; color: #58a6ff; }
  header .tag { font-size: 11px; background: #161b22; border: 1px solid #30363d; border-radius: 4px; padding: 2px 8px; color: #8b949e; }
  .stats { display: flex; gap: 1px; background: #21262d; border-bottom: 1px solid #21262d; }
  .stat { flex: 1; padding: 12px 20px; background: #0d1117; }
  .stat-label { font-size: 11px; color: #8b949e; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 4px; }
  .stat-value { font-size: 22px; font-weight: 600; color: #e6edf3; }
  .stat-value.error { color: #f85149; }
  .stat-value.ok { color: #3fb950; }
  .layout { display: grid; grid-template-columns: 1fr 300px; height: calc(100vh - 121px); }
  .calls { overflow-y: auto; border-right: 1px solid #21262d; }
  .call-row { display: grid; grid-template-columns: 80px 140px 1fr 80px 60px; gap: 12px; padding: 8px 20px; border-bottom: 1px solid #161b22; align-items: center; }
  .call-row.error-row { border-left: 2px solid #f85149; }
  .call-row.ok-row { border-left: 2px solid #21262d; }
  .time { color: #8b949e; font-size: 11px; }
  .agent-cell { color: #8b949e; font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tool-cell { color: #79c0ff; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .duration-cell { color: #8b949e; font-size: 11px; text-align: right; }
  .status-badge { font-size: 10px; font-weight: 600; padding: 1px 6px; border-radius: 9px; text-align: center; }
  .status-ok { background: #1a2e1a; color: #3fb950; }
  .status-err { background: #2e1a1a; color: #f85149; }
  .sidebar { overflow-y: auto; padding: 16px; }
  .sidebar h2 { font-size: 11px; color: #8b949e; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 12px; }
  .agent-row { display: flex; align-items: center; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid #161b22; gap: 8px; }
  .agent-name { font-size: 11px; color: #e6edf3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rep-score { font-size: 11px; font-weight: 600; padding: 1px 6px; border-radius: 9px; flex-shrink: 0; }
  .rep-active { background: #1a2e1a; color: #3fb950; }
  .rep-throttled { background: #2e2a1a; color: #e3b341; }
  .rep-blocked { background: #2e1a1a; color: #f85149; }
  .rep-unknown { background: #1c2129; color: #8b949e; }
  .empty { color: #8b949e; padding: 40px 20px; text-align: center; font-size: 12px; }
  .live-dot { width: 7px; height: 7px; background: #3fb950; border-radius: 50%; animation: pulse 2s infinite; flex-shrink: 0; }
  @keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.4; } }
</style>
</head>
<body>
<header>
  <div class="live-dot"></div>
  <h1>businys.dev</h1>
  <span class="tag">observer</span>
  <span class="tag">localhost:${port}</span>
</header>
<div class="stats">
  <div class="stat"><div class="stat-label">Total Calls</div><div class="stat-value" id="s-total">–</div></div>
  <div class="stat"><div class="stat-label">Error Rate</div><div class="stat-value" id="s-errors">–</div></div>
  <div class="stat"><div class="stat-label">Avg Duration</div><div class="stat-value" id="s-avg">–</div></div>
  <div class="stat"><div class="stat-label">Last Minute</div><div class="stat-value" id="s-recent">–</div></div>
</div>
<div class="layout">
  <div class="calls" id="calls">
    <div class="empty" id="empty-calls">Waiting for tool calls…</div>
  </div>
  <div class="sidebar">
    <h2>Agent Reputation</h2>
    <div id="agents"><div class="empty">No agents yet</div></div>
  </div>
</div>
<script>
const MAX_ROWS = 200;

function fmt(ts) {
  return new Date(ts).toLocaleTimeString('en', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function createCell(className, text, title) {
  const el = document.createElement('span');
  el.className = className;
  el.textContent = text;
  if (title) el.title = title;
  return el;
}

function renderRow(call) {
  const div = document.createElement('div');
  div.className = 'call-row ' + (call.isError ? 'error-row' : 'ok-row');

  const statusText = call.statusCode != null ? String(call.statusCode) : (call.isError ? 'ERR' : 'OK');
  const badge = document.createElement('span');
  badge.className = 'status-badge ' + (call.isError ? 'status-err' : 'status-ok');
  badge.textContent = statusText;

  div.appendChild(createCell('time', fmt(call.timestamp)));
  div.appendChild(createCell('agent-cell', call.agentId, call.agentId));
  div.appendChild(createCell('tool-cell', call.toolName, call.toolName));
  div.appendChild(createCell('duration-cell', call.durationMs + 'ms'));
  div.appendChild(badge);
  return div;
}

function renderAgentRow(agentId, rep) {
  const div = document.createElement('div');
  div.className = 'agent-row';

  const name = document.createElement('span');
  name.className = 'agent-name';
  name.textContent = agentId;
  name.title = agentId;

  const scoreClass = rep.status === 'blocked' ? 'rep-blocked'
    : rep.status === 'throttled' ? 'rep-throttled'
    : rep.status === 'active' ? 'rep-active'
    : 'rep-unknown';

  const score = document.createElement('span');
  score.className = 'rep-score ' + scoreClass;
  score.textContent = rep.score != null ? String(rep.score) : '–';

  div.appendChild(name);
  div.appendChild(score);
  return div;
}

async function loadInitial() {
  const res = await fetch('/api/calls?limit=50');
  const data = await res.json();
  const container = document.getElementById('calls');
  const emptyEl = document.getElementById('empty-calls');
  if (data.calls && data.calls.length > 0) {
    if (emptyEl) emptyEl.remove();
    for (const call of data.calls) {
      container.appendChild(renderRow(call));
    }
  }
  await updateStats();
}

async function updateStats() {
  const res = await fetch('/api/stats');
  const s = await res.json();

  document.getElementById('s-total').textContent = String(s.totalCalls);
  const errPct = (s.errorRate * 100).toFixed(1) + '%';
  const errEl = document.getElementById('s-errors');
  errEl.textContent = errPct;
  errEl.className = 'stat-value ' + (s.errorRate > 0.1 ? 'error' : 'ok');
  document.getElementById('s-avg').textContent = s.avgDurationMs.toFixed(0) + 'ms';
  document.getElementById('s-recent').textContent = String(s.callsLastMinute);

  if (s.topAgents && s.topAgents.length > 0) {
    const agentDiv = document.getElementById('agents');
    agentDiv.textContent = '';
    for (const a of s.topAgents.slice(0, 15)) {
      const scoreRes = await fetch('/api/reputation/' + encodeURIComponent(a.agentId));
      const rep = await scoreRes.json();
      agentDiv.appendChild(renderAgentRow(a.agentId, rep));
    }
  }
}

const es = new EventSource('/events');
es.onmessage = (e) => {
  const call = JSON.parse(e.data);
  const container = document.getElementById('calls');
  const emptyEl = document.getElementById('empty-calls');
  if (emptyEl) emptyEl.remove();
  container.prepend(renderRow(call));
  while (container.children.length > MAX_ROWS) {
    container.removeChild(container.lastChild);
  }
  updateStats();
};

loadInitial();
</script>
</body>
</html>`;
}

function jsonResponse(res: http.ServerResponse, data: unknown, status = 200) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
  });
  res.end(body);
}

function buildServer(storage: StorageAdapter, port: number): http.Server {
  const sseClients = new Set<http.ServerResponse>();

  storage.subscribe((record) => {
    const data = `data: ${JSON.stringify(record)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(data);
      } catch {
        sseClients.delete(client);
      }
    }
  });

  return http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://localhost:${port}`);
    const path = url.pathname;

    if (path === "/" || path === "/dashboard") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(dashboardHtml(port));
      return;
    }

    if (path === "/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
        "Access-Control-Allow-Origin": "*",
      });
      res.write(": connected\n\n");
      sseClients.add(res);
      req.on("close", () => sseClients.delete(res));
      return;
    }

    if (path === "/api/calls") {
      const limit = Math.min(Number(url.searchParams.get("limit") ?? "50"), 200);
      const offset = Number(url.searchParams.get("offset") ?? "0");
      const agentId = url.searchParams.get("agentId") ?? undefined;
      const calls = await storage.getCalls({ limit, offset, ...(agentId !== undefined && { agentId }) });
      jsonResponse(res, { calls });
      return;
    }

    if (path === "/api/stats") {
      const stats = await storage.getStats();
      jsonResponse(res, stats);
      return;
    }

    if (path.startsWith("/api/reputation/")) {
      const agentId = decodeURIComponent(path.slice("/api/reputation/".length));
      const rep = await storage.getReputation(agentId);
      jsonResponse(res, rep ?? { agentId, score: null, status: "unknown" });
      return;
    }

    res.writeHead(404);
    res.end("Not found");
  });
}

/**
 * Start the Observer Mode dashboard and return a middleware to wire into your
 * MCP server pipeline.
 *
 * @example
 * ```ts
 * import { observe } from '@hiatys/mcp-ops';
 *
 * const ops = await observe();
 * console.log('Dashboard:', ops.url); // http://localhost:3100
 *
 * // Wire ops.middleware into your MCP server pipeline
 * ```
 */
export async function observe(options?: ObserveOptions): Promise<ObserveResult> {
  const port = options?.port ?? 3100;
  const hostname = options?.hostname ?? "localhost";
  const storage = options?.storage ?? new MemoryAdapter(options?.maxCalls !== undefined ? { maxCalls: options.maxCalls } : undefined);

  const server = buildServer(storage, port);

  await new Promise<void>((resolve, reject) => {
    server.listen(port, hostname, () => resolve());
    server.once("error", reject);
  });

  const url = `http://${hostname}:${port}`;

  const middleware: Middleware = {
    name: "observer",
    async execute(ctx, next) {
      const result = await next();
      const durationMs = result.durationMs ?? Date.now() - ctx.startedAt;

      const record: import("./types.js").ToolCallRecord = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        serverName: ctx.serverName,
        agentId: ctx.agentId,
        toolName: ctx.toolName,
        toolGroup: ctx.toolGroup,
        input: ctx.input,
        output: result.content.map((c) => c.text).join("\n").slice(0, 500),
        isError: result.isError ?? false,
        ...(result.statusCode !== undefined && { statusCode: result.statusCode }),
        durationMs,
        timestamp: Date.now(),
      };

      storage.recordCall(record).catch(() => {});

      return { ...result, durationMs };
    },
  };

  const close = (): Promise<void> =>
    new Promise((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );

  return { middleware, storage, close, url };
}

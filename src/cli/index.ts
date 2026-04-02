#!/usr/bin/env node
import { observe } from "../observer.js";

const VERSION = "0.1.0";

const HELP = `
businys-ops — production MCP middleware and observer dashboard

  businys.dev — See everything. Monetize anything. Trust completely.

USAGE
  businys-ops <command> [options]

COMMANDS
  observe     Start the Observer Mode dashboard (default port: 3100)
  status      Print current stats from a running Observer instance
  help        Show this help text
  version     Show version

OBSERVE OPTIONS
  --port <n>      Dashboard port (default: 3100)
  --host <host>   Bind hostname (default: localhost)

EXAMPLES
  businys-ops observe
  businys-ops observe --port 3200
  businys-ops status --port 3100

DOCS
  https://businys.dev/docs
`.trim();

async function cmdObserve(args: string[]) {
  let port = 3100;
  let hostname = "localhost";

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--port" && args[i + 1]) {
      port = Number(args[++i]);
    } else if (args[i] === "--host" && args[i + 1]) {
      hostname = args[++i] as string;
    }
  }

  const ops = await observe({ port, hostname });
  process.stdout.write(`\nbusinys-ops observer running\n\n`);
  process.stdout.write(`  Dashboard  ${ops.url}\n`);
  process.stdout.write(`  Calls API  ${ops.url}/api/calls\n`);
  process.stdout.write(`  Stats API  ${ops.url}/api/stats\n\n`);
  process.stdout.write("Press Ctrl+C to stop.\n");

  process.on("SIGINT", async () => {
    process.stdout.write("\nShutting down…\n");
    await ops.close();
    process.exit(0);
  });

  // Keep process alive
  setInterval(() => {}, 60_000);
}

async function cmdStatus(args: string[]) {
  let port = 3100;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--port" && args[i + 1]) {
      port = Number(args[++i]);
    }
  }

  try {
    const res = await fetch(`http://localhost:${port}/api/stats`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const stats = await res.json() as Record<string, unknown>;
    process.stdout.write(`businys-ops observer at localhost:${port}\n\n`);
    process.stdout.write(`  Total calls    ${stats["totalCalls"]}\n`);
    process.stdout.write(`  Error rate     ${((Number(stats["errorRate"] ?? 0)) * 100).toFixed(1)}%\n`);
    process.stdout.write(`  Avg duration   ${Number(stats["avgDurationMs"] ?? 0).toFixed(0)}ms\n`);
    process.stdout.write(`  Last minute    ${stats["callsLastMinute"]}\n`);
  } catch {
    process.stderr.write(`Error: could not reach observer at localhost:${port}\n`);
    process.stderr.write(`Is it running? Start with: businys-ops observe\n`);
    process.exit(1);
  }
}

async function main() {
  const [, , cmd, ...rest] = process.argv;

  switch (cmd) {
    case "observe":
    case undefined:
      await cmdObserve(rest ?? []);
      break;
    case "status":
      await cmdStatus(rest ?? []);
      break;
    case "version":
    case "--version":
    case "-v":
      process.stdout.write(`businys-ops v${VERSION}\n`);
      break;
    case "help":
    case "--help":
    case "-h":
      process.stdout.write(HELP + "\n");
      break;
    default:
      process.stderr.write(`Unknown command: ${cmd}\n\nRun 'businys-ops help' for usage.\n`);
      process.exit(1);
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});

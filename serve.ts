// Production server for the built site. The TanStack Start build emits a portable
// fetch handler (dist/server/server.js) plus static client assets (dist/client);
// this wraps them in a Bun server on port 3000 — static files first, SSR for the
// rest. Run `bun run build` before starting. Restart it with `bun run publish`.
//
// Starting a new instance supersedes the old one: it frees the port no matter
// which user owns the current server (provisioning starts it as `engine`; a team
// member's `bun run publish` runs as their own user), so publish never collides
// with an already-running server. Every sandbox user has passwordless sudo, so
// the takeover works across user boundaries.
import { resolve, sep } from "node:path";

import handler from "./dist/server/server.js";
// Engine JSON API — dispatched before static/SSR. Imports the same pure grading
// module the client bundle uses (src/lib/concussion.ts), so the API and the
// live /assess flow share one engine definition (single source of truth).
import { engineApiFetch } from "./src/lib/api/engineApi.ts";

// Pinned, NOT read from the environment. The published preview URL
// (<label>.<PUBLIC_SITE_DOMAIN>) is reverse-proxied to 0.0.0.0:3000 inside the
// sandbox, so the default site MUST bind there. Bun auto-loads .env files, so
// honouring process.env.PORT/HOST would let a stray env var or a .env in the site
// dir silently move the site off :3000 (or onto loopback) and break the public URL.
const PORT = 3000;
const HOST = "0.0.0.0";
const CLIENT_DIR = resolve(import.meta.dir, "dist/client");

type FetchHandler = { fetch: (r: Request) => Response | Promise<Response> };

// Free PORT regardless of which user owns the current listener. lsof runs under
// sudo so it can see (and the kill can signal) a process owned by another user;
// the loop waits for the socket to actually release before we bind.
const freePort =
  `for _ in $(seq 1 25); do ` +
  `pids=$(lsof -t -iTCP:${String(PORT)} -sTCP:LISTEN 2>/dev/null || true); ` +
  `if [ -z "$pids" ]; then exit 0; fi; ` +
  `kill $pids 2>/dev/null || true; sleep 0.2; ` +
  `done`;

async function releasePort(): Promise<void> {
  try {
    await Bun.$`sudo -n sh -c ${freePort}`.quiet().nothrow();
  } catch {
    // Local/dev hosts may not have passwordless sudo; still try to free the
    // port as the current user so publish works outside the sandbox.
    await Bun.$`sh -c ${freePort}`.quiet().nothrow();
  }
}

/** Resolve a URL pathname to a file under dist/client, or null if it would escape. */
function clientFilePath(pathname: string): string | null {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const resolved = resolve(CLIENT_DIR, `.${decoded}`);
  if (resolved !== CLIENT_DIR && !resolved.startsWith(CLIENT_DIR + sep)) return null;
  return resolved;
}

async function serveStatic(pathname: string): Promise<Response | null> {
  if (pathname === "/") return null;
  const filePath = clientFilePath(pathname);
  if (!filePath) return new Response("Bad Request", { status: 400 });
  const file = Bun.file(filePath);
  if (await file.exists()) return new Response(file);
  return null;
}

// Take over the port, re-freeing and retrying if another publish grabbed it in the
// gap between freeing and binding (last publish wins). Bun.serve throws EADDRINUSE
// synchronously, so without this a raced publish would die while the shell already
// reported success.
for (let attempt = 1; ; attempt++) {
  await releasePort();
  try {
    Bun.serve({
      port: PORT,
      hostname: HOST,
      async fetch(req) {
        try {
          const { pathname } = new URL(req.url);
          // Engine JSON API (Bolt-hosted consumer + same-site). Handles GET
          // /api/engine, POST /api/engine/grade, OPTIONS preflight, and a JSON
          // 404 for every other /api/* path.
          if (pathname === "/api" || pathname.startsWith("/api/")) {
            return engineApiFetch(req);
          }
          const staticRes = await serveStatic(pathname);
          if (staticRes) return staticRes;
          return await (handler as FetchHandler).fetch(req);
        } catch (error) {
          console.error("[safenoggin] request failed", error);
          return new Response("Internal Server Error", {
            status: 500,
            headers: { "content-type": "text/plain; charset=utf-8" },
          });
        }
      },
    });
    break;
  } catch (err) {
    if (attempt >= 10) throw err;
    await Bun.sleep(200);
  }
}

console.log(`SafeNoggin serving on http://${HOST}:${String(PORT)}`);

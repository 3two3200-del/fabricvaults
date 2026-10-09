import { HeadContent, Outlet, Scripts, createRootRoute, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import appCss from "~/styles/app.css?url";
import { BRAND, siteUrl } from "~/lib/brand";

const ROOT_TITLE = `${BRAND} — Concussion & TBI screening aid`;
const ROOT_DESCRIPTION =
  `${BRAND} is a webcam-based concussion screening aid and decision-support tool: optical heuristics ` +
  `(pupillary response, saccade/latency, smooth pursuit, convergence) and self-reported symptoms map to an ` +
  `injury-grade estimate and next-step protocol. Not a diagnosis.`;

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: ROOT_TITLE },
      { name: "description", content: ROOT_DESCRIPTION },
      /* Social preview tags (ITEM 23). og:url is set per-route where it matters. */
      { property: "og:site_name", content: BRAND },
      { property: "og:type", content: "website" },
      { property: "og:title", content: ROOT_TITLE },
      { property: "og:description", content: ROOT_DESCRIPTION },
      { property: "og:url", content: siteUrl("/") },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: ROOT_TITLE },
      { name: "twitter:description", content: ROOT_DESCRIPTION },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      /* ITEM 23: favicon (was 404). Inline SVG served from public/. */
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "apple-touch-icon", href: "/favicon.svg" },
    ],
  }),
  notFoundComponent: () => (
    <div className="flex min-h-dvh items-center justify-center bg-slate-950 p-6 text-center">
      <div>
        <p className="font-mono text-6xl font-bold text-cyan-400">404</p>
        <p className="mt-3 text-base text-slate-300">No such route on {BRAND}.</p>
        <Link to="/" className="mt-4 inline-block text-sm font-semibold text-cyan-300 hover:underline">
          ← back to {BRAND}
        </Link>
      </div>
    </div>
  ),
  component: RootComponent,
});
function RootComponent() {
  return (
    <RootDocument>
      <Outlet />
    </RootDocument>
  );
}
function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

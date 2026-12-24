import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { BRAND, siteUrl } from "~/lib/brand";

const TITLE = `Page not found — ${BRAND}`;

/**
 * Splat route: gives the 404 surface its own unique <title> and meta tags
 * (bug-list item 23). Without it an unmatched URL renders the root document and
 * inherits the root title, so "404" was not distinguishable per-route.
 *
 * `beforeLoad` throws `notFound()` so the HTTP status is 404 rather than 200.
 */
export const Route = createFileRoute("/$")({
  beforeLoad: () => {
    throw notFound();
  },
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: `That page does not exist on ${BRAND}.` },
      { property: "og:title", content: TITLE },
      { property: "og:url", content: siteUrl("/") },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: NotFoundPage,
});

function NotFoundPage() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-slate-950 p-6 text-center">
      <div>
        <p className="font-mono text-6xl font-bold text-cyan-400">404</p>
        <p className="mt-3 text-base text-slate-300">No such route on {BRAND}.</p>
        <Link to="/" className="mt-4 inline-block text-sm font-semibold text-cyan-300 hover:underline">
          ← back to {BRAND}
        </Link>
      </div>
    </div>
  );
}

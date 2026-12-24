/**
 * Single source of truth for the USER-VISIBLE brand (owner-directed, item 16).
 *
 * The one brand name on every user-visible surface is "SafeNoggin". Nothing in
 * this module may be renamed "through" to an internal identifier — see the
 * hard boundary below.
 *
 * HARD BOUNDARY — these are NOT brand copy and must never be renamed:
 *   · the JSON field name `engine` and its technical value
 *     `"ocucognitive-engine"` (see ENGINE_NAME in src/lib/api/engineApi.ts)
 *   · internal module / file names (mergedEngine.ts, concussion.ts, …)
 * Only user-visible STRING CONTENT changes when the brand changes.
 */

export const BRAND = "SafeNoggin";

/** Operating name. No legal entity exists yet — do not invent a legal structure. */
export const COMPANY_NAME = "SafeNoggin";

/**
 * Owner's currently-reachable contact address.
 *
 * NOTE FOR A FUTURE PASS: once the safenoggin.tech domain is live (purchase in
 * progress, NOT active yet) this may be swapped for a hello@safenoggin.tech
 * address. Deliberately not rendered from a domain that cannot receive mail.
 */
export const CONTACT_EMAIL = "Gregorylawson3200@gmail.com";

/**
 * The origin the owner can actually open. Used for absolute URLs in the sitemap,
 * robots.txt and Open Graph tags (relative OG URLs are not portable).
 */
const FALLBACK_SITE_ORIGIN = "https://dfbd01f9a07b47e6a441740c35288364.ctonew.app";

function readSiteOrigin(): string {
  const fromVite =
    typeof import.meta !== "undefined"
      ? (import.meta.env?.VITE_SITE_ORIGIN as string | undefined)
      : undefined;
  const fromProcess =
    typeof process !== "undefined" ? process.env.PUBLIC_SITE_ORIGIN : undefined;
  const raw = (fromVite || fromProcess || FALLBACK_SITE_ORIGIN).trim();
  return raw.replace(/\/+$/, "");
}

export const SITE_ORIGIN = readSiteOrigin();

/** Absolute URL helper for meta tags. */
export function siteUrl(path: string): string {
  return `${SITE_ORIGIN}${path === "/" ? "" : path}`;
}

import type { ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { BRAND, COMPANY_NAME, CONTACT_EMAIL, siteUrl } from "~/lib/brand";
import { SiteFooter } from "~/components/ui";

const TITLE = `Terms of use — ${BRAND}`;
const DESCRIPTION =
  `${BRAND} is a screening aid, not a diagnosis. Plain-language terms of use: what the tool is, ` +
  `what it is not, age requirements, and the limits of any warranty.`;

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:url", content: siteUrl("/terms") },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: DESCRIPTION },
    ],
  }),
  component: TermsPage,
});

function H({ children }: { children: ReactNode }) {
  return <h2 className="mt-8 text-lg font-bold text-slate-100">{children}</h2>;
}
function P({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-sm leading-relaxed text-slate-300">{children}</p>;
}

function TermsPage() {
  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-4 py-4">
          <Link to="/" className="text-lg font-bold tracking-tight">
            SafeNoggin
          </Link>
          <Link to="/" className="shrink-0 text-sm text-slate-300 transition hover:text-cyan-300">
            ← landing
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="text-3xl font-extrabold tracking-tight">Terms of use</h1>
        <p className="mt-2 text-sm text-slate-400">
          Plain-language terms for using {BRAND}. They are not a substitute for legal advice, and they are written to be
          readable rather than to hide anything in fine print.
        </p>

        <H>What this tool is</H>
        <P>
          {BRAND} is a screening and decision-support aid. It produces an <strong>estimate</strong> of injury grade from
          webcam-based optical heuristics and self-reported symptoms, then suggests a next step. It is intended to
          supplement — never replace — evaluation by a licensed healthcare professional.
        </P>

        <H>What this tool is not</H>
        <ul className="mt-3 space-y-2 text-sm leading-relaxed text-slate-300">
          <li>· It is <strong>not a diagnosis</strong>, and it does not tell you whether someone has a concussion.</li>
          <li>· It is <strong>not medical advice</strong> and does not direct medical care.</li>
          <li>· It is <strong>not a return-to-play or return-to-activity clearing tool</strong>. Never use it to decide whether someone can keep playing or resume sport.</li>
          <li>· It is <strong>not a medical device</strong>, and its optical values are uncalibrated heuristics that have not been clinically validated.</li>
          <li>· Emergency-triage results (for example, loss of consciousness, worsening vision, severe neck tenderness) are <strong>informational and always take precedence</strong> over any grade. They are not a substitute for calling emergency services.</li>
        </ul>
        <P>
          If someone may be seriously injured, stop and get emergency help. In an emergency, call 911.
        </P>

        <H>Your responsibilities</H>
        <P>
          You must use {BRAND} only for screening and decision support, and you must apply your own judgment and your
          institution's concussion protocol. Do not rely on it as the sole basis for any care decision. If you are
          licensed (for example, an athletic trainer or team physician), you remain responsible for your evaluation and
          for anything you document or act on.
        </P>

        <H>Age requirement</H>
        <P>
          You must be <strong>13 years or older</strong> to use {BRAND}. If you are under 18, you must have the consent
          of a parent or guardian. Do not enter another person's information without their permission (or, for a minor,
          their guardian's).
        </P>

        <H>Availability and warranty</H>
        <P>
          {BRAND} is provided "as is" and "as available", without warranties of any kind, express or implied — including
          fitness for a particular purpose and accuracy. We do not promise that it will be uninterrupted, error-free, or
          that any estimate will be correct. To the extent the law allows, {COMPANY_NAME} is not liable for decisions
          made using the tool or for any resulting harm.
        </P>

        <H>Location of service</H>
        <P>
          {BRAND} is a United States-based service, operated by {COMPANY_NAME} from the United States. It is intended
          for use in the United States; other laws may not be supported.
        </P>

        <H>Changes and contact</H>
        <P>
          We may update these terms or the tool as the product develops; the current version is the one published here.
          Questions: {" "}
          <a className="font-semibold text-cyan-300 underline-offset-2 hover:underline" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>
          .
        </P>

        <p className="mt-8 text-sm leading-relaxed text-slate-300">
          See also our{" "}
          <Link to="/privacy" className="font-semibold text-cyan-300 underline-offset-2 hover:underline">
            privacy page
          </Link>{" "}
          for how we handle data.
        </p>
      </main>

      <SiteFooter />
    </div>
  );
}

import { createFileRoute, Link } from "@tanstack/react-router";
import { BRAND, COMPANY_NAME, CONTACT_EMAIL, siteUrl } from "~/lib/brand";
import { SiteFooter } from "~/components/ui";

const TITLE = `Privacy — ${BRAND}`;
const DESCRIPTION =
  `How ${BRAND} handles the information you enter: what is collected, what never leaves your device, ` +
  `where results go if you choose to send them, how long anything is kept, and our HIPAA status.`;

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:url", content: siteUrl("/privacy") },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: DESCRIPTION },
    ],
  }),
  component: PrivacyPage,
});

/** Plain-language section heading. */
function H({ children }: { children: React.ReactNode }) {
  return <h2 className="mt-8 text-lg font-bold text-slate-100">{children}</h2>;
}
function P({ children }: { children: React.ReactNode }) {
  return <p className="mt-3 text-sm leading-relaxed text-slate-300">{children}</p>;
}

function PrivacyPage() {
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
        <h1 className="text-3xl font-extrabold tracking-tight">Privacy</h1>
        <p className="mt-2 text-sm text-slate-400">
          This page explains, in plain language, how {COMPANY_NAME} handles the information you enter. It is a
          description of our practices — not legal advice, and not a contract.
        </p>

        <H>Who we are</H>
        <P>
          {COMPANY_NAME} builds {BRAND}, a webcam-based concussion screening aid and decision-support tool for
          licensed athletic trainers, team physicians, and people screening their own symptoms. You can reach us at{" "}
          <a className="font-semibold text-cyan-300 underline-offset-2 hover:underline" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>
          .
        </P>

        <H>What we collect</H>
        <P>
          Only what you actively enter or produce during an assessment, and only to produce a result:
        </P>
        <ul className="mt-3 space-y-2 text-sm leading-relaxed text-slate-300">
          <li>· <strong>Webcam-derived optical metric estimates</strong> — four numbers (pupillary response, saccade/latency, smooth pursuit, convergence) computed from brief on-screen checks.</li>
          <li>· <strong>Symptom ratings</strong> — the symptom checklist scores you select.</li>
          <li>· <strong>Red-flag answers</strong> — your answers to the emergency-triage screening questions.</li>
        </ul>
        <P>
          <strong>No raw video is stored or transmitted.</strong> Camera frames are analysed on your device while the
          check runs and are then discarded. The assessment is device-local by default: everything you enter is
          processed in your browser, and nothing is transmitted anywhere unless you explicitly choose to send it.
        </P>

        <H>Where your information goes</H>
        <P>
          By default: nowhere. Results stay in your browser and, in the self-screen, in local browser storage on your
          own device. If — and only if — you press the send button, the symptom ratings and red-flag answers you
          entered are transmitted to the {BRAND} engine API so it can compute the combined score, and nothing else is
          included: no name, no email, no camera data, no device identifiers, and no raw media. Nothing is sent
          automatically, and nothing is sent by merely using the tool.
        </P>

        <H>How long we keep it</H>
        <P>
          We do not keep raw media — there is none to keep. We do not run accounts, so there is no profile of you to
          retain. Analysis data used to validate and improve the grading estimates is kept in de-identified form (no
          direct identifiers) under our validation plan; we do not promise a specific retention period beyond that,
          because the plan is still being finalised. If you want more detail on what is retained, ask us at the
          address above and we will tell you plainly.
        </P>

        <H>HIPAA status</H>
        <P>
          {BRAND} is a screening and decision-support tool. We are <strong>not</strong> a HIPAA-covered entity and this
          is <strong>not</strong> a HIPAA-covered service — we do not act as a healthcare provider, a health plan, or a
          business associate. If you work at a school, club, or institution, your own data rules (FERPA, state law,
          institutional policy, or a covered entity's HIPAA obligations) still apply to how you handle an athlete's
          information, and it is your responsibility to follow them.
        </P>

        <H>Your choices</H>
        <P>
          You choose whether anything leaves your device: the send step is explicit and one-way. Because we do not
          create accounts and do not store identifiable records, there is usually nothing on our side to look up,
          export, or delete. If you believe we hold something about you, contact us and we will help.
        </P>

        <H>Not medical advice</H>
        <P>
          {BRAND} does not diagnose concussion, does not clear anyone to return to play, and does not direct medical
          care. Emergency-triage findings always take precedence over any estimate. In an emergency, call 911.
        </P>

        <p className="mt-8 text-sm leading-relaxed text-slate-300">
          See also our{" "}
          <Link to="/terms" className="font-semibold text-cyan-300 underline-offset-2 hover:underline">
            terms of use
          </Link>
          .
        </p>
      </main>

      <SiteFooter />
    </div>
  );
}

import React, { useEffect } from "react";
import { ArrowLeft, CheckCircle2, Mail, ShieldCheck } from "lucide-react";

export type LegalPageKind =
  | "privacy"
  | "terms"
  | "acceptable-use"
  | "safety"
  | "security"
  | "cookies"
  | "accessibility";

interface LegalSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

const pages: Record<LegalPageKind, { title: string; eyebrow: string; intro: string; sections: LegalSection[] }> = {
  privacy: {
    title: "Privacy Notice",
    eyebrow: "HOW PHANTOM CHAT HANDLES INFORMATION",
    intro: "Phantom Chat is designed to work without an account, email address, phone number, or profile name. This notice explains the information the service may process to provide, secure, and improve the site.",
    sections: [
      { heading: "Information you choose to provide", paragraphs: ["Messages, files, aliases, room codes, Device IDs, feedback, reports, and other content you submit are processed to deliver the feature you use. Do not send passwords, private keys, identity documents, financial information, or anything you would not want another participant to copy."] },
      { heading: "Device IDs are pseudonymous, not surveillance", paragraphs: ["A Device ID is an app-level identifier used for local identity, contacts, inbox delivery, and browser synchronization. It is not your name, GPS location, advertising ID, or a tool for following your physical movements. It can be stable enough to recognize a browser or device, so treat it as pseudonymous data rather than as proof of anonymity."] },
      { heading: "Technical and security information", paragraphs: ["Hosting, database, CAPTCHA, storage, and abuse-prevention providers may process connection metadata, request information, error data, and security signals. These services help prevent spam, fraud, malicious files, and room abuse. The exact retention period can vary by provider and operational need."] },
      { heading: "Rooms, messages, and deletion", paragraphs: ["Rooms are ephemeral by design, but ephemeral does not mean impossible to copy. Participants can screenshot, download, forward, or otherwise retain content. A host can close a room, and Phantom Chat may terminate rooms for safety or service protection. Temporary technical copies, backups, browser storage, and third-party provider records may not disappear at the same instant."] },
      { heading: "Legal requests and your choices", paragraphs: ["Phantom Chat may disclose information when legally required or when necessary to protect users, the service, or the public. You can stop using the service, clear local site data, and contact support about a privacy question or request. We will assess requests under the laws that apply to the request and the service."] },
    ],
  },
  terms: {
    title: "Terms of Service",
    eyebrow: "THE RULES FOR USING PHANTOM CHAT",
    intro: "By using Phantom Chat, you agree to use it lawfully, respect other people, and accept that this is an evolving free service provided without a guarantee of uninterrupted availability.",
    sections: [
      { heading: "Eligibility", paragraphs: ["You must meet the minimum age required by the laws where you live. Phantom Chat provides separate age-gated experiences; choosing an age category does not replace your legal responsibility to comply with local age rules."] },
      { heading: "The service", paragraphs: ["Phantom Chat currently provides its public chat, rooms, inbox, contacts, Global Lobby, and related features free of charge. There are no public paid tiers promised by this notice. Features, limits, and availability may change as the service evolves."] },
      { heading: "Your content and responsibility", paragraphs: ["You retain responsibility for the content you submit and must have the rights needed to share it. You grant the service the limited technical permission needed to transmit, cache, moderate, and display that content to the people and rooms you select."] },
      { heading: "Availability and termination", paragraphs: ["Rooms may be closed by their host, by automated safety controls, by a service operator, or because of maintenance or an outage. Phantom Chat may restrict or terminate access for abuse, unlawful activity, security threats, or violations of these terms."] },
      { heading: "No warranty; limitation of responsibility", paragraphs: ["The service is provided on an as-available basis. Do not rely on it for emergency communication, regulated records, guaranteed storage, or a promise that content can never be copied or disclosed. To the extent allowed by law, Phantom Chat is not responsible for losses caused by your use of the service or by content shared by other users."] },
    ],
  },
  "acceptable-use": {
    title: "Acceptable Use Policy",
    eyebrow: "WHAT IS NOT ALLOWED",
    intro: "Phantom Chat is for lawful communication and collaboration. These rules protect participants and help us respond consistently to harmful behavior.",
    sections: [
      { heading: "Do not use Phantom Chat to", paragraphs: [], bullets: ["Threaten, stalk, harass, extort, groom, exploit, or target another person.", "Share child sexual abuse material, sexual content involving minors, or content that puts a minor at risk.", "Coordinate violence, terrorism, trafficking, fraud, phishing, credential theft, malware, or other illegal activity.", "Send spam, automated abuse, malicious files, excessive requests, or attempts to bypass CAPTCHA, access controls, or room restrictions.", "Infringe copyright, impersonate another person, expose private information, or distribute content without the required permission."] },
      { heading: "Enforcement", paragraphs: ["We may remove content where the product supports removal, block Device IDs or connections, terminate rooms, preserve relevant safety evidence, and cooperate with valid legal requests. We do not promise that every violation will be detected or that every report will result in a particular outcome."] },
      { heading: "Report a concern", paragraphs: ["Use an in-product report control when available or contact support@phantomchat.space with the room or message context. For an imminent emergency, contact local emergency services instead of relying on Phantom Chat."] },
    ],
  },
  safety: {
    title: "Safety & Child Protection",
    eyebrow: "PROTECTING PEOPLE IN EPHEMERAL SPACES",
    intro: "Ephemeral rooms can reduce accidental persistence, but they do not make harmful conduct acceptable or invisible. Phantom Chat combines age gates, CAPTCHA, reporting, and abuse controls to reduce risk.",
    sections: [
      { heading: "Age-separated access", paragraphs: ["The terminal asks users to choose an 18+ or under-18 protected experience. Under-18 users cannot access the Global Lobby. Protected rooms can be terminated when abusive or unsafe language is detected. These controls are safeguards, not a substitute for supervision or a guarantee that every harmful message will be caught."] },
      { heading: "Safety by default", paragraphs: ["Do not share your address, school, workplace, passwords, private keys, identity documents, payment details, or live location. Use a nickname, share room codes only with the intended participant, and leave or report a room if you feel pressured or unsafe."] },
      { heading: "Reports and response", paragraphs: ["Reports may be reviewed to protect users and the service. Include enough context for us to investigate, but avoid sending unnecessary personal information or illegal material in an email. We may contact you only when a response is possible and appropriate."] },
    ],
  },
  security: {
    title: "Security Overview",
    eyebrow: "SECURITY TRANSPARENCY",
    intro: "Phantom Chat uses browser-side cryptographic features, room access controls, human verification, and abuse protection. Security features reduce risk; they do not make a web service invulnerable.",
    sections: [
      { heading: "Browser-side protection", paragraphs: ["The client prepares room payloads using the NullState protocol and browser cryptographic primitives before transport where supported by the current build. Participants should still verify the room and recipient because encryption cannot protect content after a trusted participant copies or shares it."] },
      { heading: "Operational controls", paragraphs: ["CAPTCHA and human verification help limit automated abuse. Room and protected-stream controls can reject unsafe traffic or terminate a room. Providers may process limited technical data needed to operate these controls."] },
      { heading: "Responsible disclosure", paragraphs: ["Please report security issues privately to support@phantomchat.space. Include reproduction steps, affected route or component, and a safe proof of impact. Do not access another person's content, destroy data, or conduct denial-of-service testing."] },
    ],
  },
  cookies: {
    title: "Cookies & Local Storage",
    eyebrow: "BROWSER STORAGE EXPLAINED",
    intro: "Phantom Chat uses browser storage for functionality rather than requiring an account-based profile.",
    sections: [
      { heading: "What may be stored locally", paragraphs: ["Your browser may store a Device ID, session or age-clearance state, preferences, update state, pairing state, and cached application data. This lets the site remember the terminal identity and operate the features you request."] },
      { heading: "Cookies and third parties", paragraphs: ["The site or its infrastructure may use essential cookies or similar mechanisms for sessions, security, CAPTCHA, delivery, and load balancing. Third-party providers may set or read their own technical storage under their policies. Phantom Chat does not require advertising cookies to use its core features."] },
      { heading: "Your controls", paragraphs: ["You can clear site data or use your browser's storage and cookie controls. Clearing storage may remove your local Device ID and pairing state, and Phantom Chat may not be able to recover them."] },
    ],
  },
  accessibility: {
    title: "Accessibility Statement",
    eyebrow: "ACCESS FOR EVERY USER",
    intro: "Phantom Chat is committed to improving access to its web application and public documentation.",
    sections: [
      { heading: "Current approach", paragraphs: ["We aim to provide keyboard-accessible controls, visible focus states, semantic labels, readable contrast, responsive layouts, and reduced-motion support where practical. Some advanced visual and real-time features may not yet be perfect in every browser or assistive technology."] },
      { heading: "Request an accommodation", paragraphs: ["If a feature blocks access, contact support@phantomchat.space and describe the page, device, browser, assistive technology, and the task you were trying to complete. We will use reports to prioritize fixes."] },
    ],
  },
};

export interface LegalPageProps {
  kind: LegalPageKind;
  onBack?: () => void;
  onNavigate?: (kind: LegalPageKind) => void;
}

export const LegalPage: React.FC<LegalPageProps> = ({ kind, onBack, onNavigate }) => {
  const page = pages[kind];

  useEffect(() => {
    document.title = `${page.title} // Phantom Chat`;
    let canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.appendChild(canonical);
    }
    canonical.href = `https://phantomchat.space/${kind}`;
  }, [kind, page.title]);

  return (
    <article className="max-w-4xl mx-auto px-4 py-8 sm:py-12 text-left font-sans w-full">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-8">
        {onBack ? (
          <button type="button" onClick={onBack} className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white bg-[#0c1017]/95 border border-slate-800 hover:border-slate-700 rounded-lg transition-colors cursor-pointer">
            <ArrowLeft className="w-3.5 h-3.5 text-cyan-400" /> Back to Terminal
          </button>
        ) : <span />}
        <a href="mailto:support@phantomchat.space" className="inline-flex items-center gap-2 text-xs text-slate-400 hover:text-cyan-300">
          <Mail className="w-3.5 h-3.5" /> support@phantomchat.space
        </a>
      </div>

      <header className="mb-8">
        <div className="inline-flex items-center gap-2 text-[10px] tracking-widest text-cyan-400 font-mono uppercase bg-cyan-950/60 border border-cyan-500/30 px-2.5 py-1 rounded-full mb-4">
          <ShieldCheck className="w-3.5 h-3.5" /> {page.eyebrow}
        </div>
        <h1 className="text-3xl sm:text-5xl font-bold text-white mb-3">{page.title}</h1>
        <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-3xl">{page.intro}</p>
        <p className="text-[11px] text-slate-500 mt-3">Last updated: December 1, 2026 · This page describes the current public web service and may change as the product evolves.</p>
      </header>

      <div className="space-y-4">
        {page.sections.map((section) => (
          <section key={section.heading} className="bg-[#0c1017]/95 border border-slate-800 rounded-xl p-5 sm:p-7 shadow-xl">
            <h2 className="text-lg sm:text-xl font-semibold text-white mb-3">{section.heading}</h2>
            {section.paragraphs.map((paragraph) => <p key={paragraph} className="text-sm text-slate-300 leading-7 mb-3 last:mb-0">{paragraph}</p>)}
            {section.bullets && <ul className="space-y-3 text-sm text-slate-300 leading-6">{section.bullets.map((bullet) => <li key={bullet} className="flex gap-2"><CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0 mt-1" /><span>{bullet}</span></li>)}</ul>}
          </section>
        ))}
      </div>

      <nav aria-label="Legal pages" className="mt-8 flex flex-wrap gap-2 border-t border-slate-800 pt-5">
        {(Object.keys(pages) as LegalPageKind[]).map((pageKind) => (
          <button key={pageKind} type="button" onClick={() => onNavigate?.(pageKind)} className={`px-3 py-2 rounded-lg border text-xs transition-colors cursor-pointer ${pageKind === kind ? "border-cyan-500 bg-cyan-950/40 text-cyan-300" : "border-slate-800 text-slate-400 hover:text-white hover:border-slate-600"}`}>
            {pages[pageKind].title}
          </button>
        ))}
      </nav>
    </article>
  );
};

export default LegalPage;

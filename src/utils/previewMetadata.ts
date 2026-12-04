export interface PreviewMetadata {
  imagePath: string;
  width: number;
  height: number;
  alt: string;
}

const ROUTE_PREVIEWS: Record<string, PreviewMetadata> = {
  terminal: { imagePath: "/preview/terminal.png", width: 1200, height: 630, alt: "Phantom Chat secure ephemeral terminal" },
  inbox: { imagePath: "/preview/inbox.png", width: 1200, height: 630, alt: "Phantom Chat Transmission Inbox" },
  ideas: { imagePath: "/preview/ideas.png", width: 1200, height: 630, alt: "Phantom Chat Ideas and Proposals" },
  contacts: { imagePath: "/preview/contacts.png", width: 1200, height: 630, alt: "Phantom Chat Verified Contacts" },
  faq: { imagePath: "/preview/faq.png", width: 1200, height: 630, alt: "Phantom Chat Frequently Asked Questions" },
  trust: { imagePath: "/preview/trust.png", width: 1200, height: 630, alt: "Phantom Chat Protocol and Security Transparency" },
  privacy: { imagePath: "/preview/privacy.png", width: 1200, height: 630, alt: "Phantom Chat Privacy Notice" },
  terms: { imagePath: "/preview/terms.png", width: 1200, height: 630, alt: "Phantom Chat Terms of Service" },
  safety: { imagePath: "/preview/safety.png", width: 1200, height: 630, alt: "Phantom Chat Safety and Child Protection" },
  security: { imagePath: "/preview/security.png", width: 1200, height: 630, alt: "Phantom Chat Security Overview" },
  cookies: { imagePath: "/preview/cookies.png", width: 1200, height: 630, alt: "Phantom Chat Cookies and Local Storage" },
  accessibility: { imagePath: "/preview/accessibility.png", width: 1200, height: 630, alt: "Phantom Chat Accessibility Statement" },
  sync: { imagePath: "/preview/sync-browser.png", width: 1200, height: 630, alt: "Phantom Chat Browser Sync Device Pairing" },
  globallobby: { imagePath: "/preview/global-lobby.png", width: 1200, height: 630, alt: "Phantom Chat Global Lobby" },
};

const LANDING_PREVIEW: PreviewMetadata = {
  imagePath: "/preview/landing-page.png?v=2",
  width: 1200,
  height: 675,
  alt: "Phantom Chat instant anonymous rooms that self-destruct",
};

const ROOM_PREVIEW: PreviewMetadata = {
  imagePath: "/preview/room-link-preview.png",
  width: 1200,
  height: 630,
  alt: "You are invited to a private Phantom Chat room",
};

function hostnameAlias(hostname: string): string | null {
  const host = hostname.toLowerCase().split(":")[0];
  const firstLabel = host.split(".")[0];
  if (["trust", "inbox", "ideas", "contacts", "friends", "faq", "privacy", "terms", "safety", "security", "cookies", "accessibility"].includes(firstLabel)) {
    return firstLabel === "friends" ? "contacts" : firstLabel;
  }
  if (firstLabel === "sync" || firstLabel === "browser-sync") return "sync";
  if (firstLabel === "globallobby" || firstLabel === "global-lobby") return "globallobby";
  return null;
}

export function getPreviewMetadata(locationLike?: Pick<Location, "hostname" | "pathname">): PreviewMetadata {
  if (typeof window === "undefined" && !locationLike) return LANDING_PREVIEW;
  const current = locationLike || window.location;
  const path = (current.pathname || "/").toLowerCase();
  const hostAlias = hostnameAlias(current.hostname || "");

  if (path.startsWith("/room/")) return ROOM_PREVIEW;
  if (hostAlias) return ROUTE_PREVIEWS[hostAlias] || LANDING_PREVIEW;
  if (path === "/terminal") return ROUTE_PREVIEWS.terminal;
  if (path === "/globallobby" || path === "/global-lobby") return ROUTE_PREVIEWS.globallobby;
  if (path === "/trust" || path.startsWith("/trust/")) return ROUTE_PREVIEWS.trust;
  if (path === "/inbox") return ROUTE_PREVIEWS.inbox;
  if (path === "/ideas" || path === "/games") return ROUTE_PREVIEWS.ideas;
  if (path === "/friends" || path === "/contacts") return ROUTE_PREVIEWS.contacts;
  if (path === "/faq") return ROUTE_PREVIEWS.faq;
  if (path === "/privacy" || path === "/terms" || path === "/acceptable-use" || path === "/safety" || path === "/security" || path === "/cookies" || path === "/accessibility") {
    const key = path.slice(1) === "acceptable-use" ? "safety" : path.slice(1);
    return ROUTE_PREVIEWS[key] || LANDING_PREVIEW;
  }
  if (path === "/sync-browser" || path === "/browser-sync") return ROUTE_PREVIEWS.sync;
  return LANDING_PREVIEW;
}

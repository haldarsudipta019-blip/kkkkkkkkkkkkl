/**
 * NullState Safety Shield — Layer 4: Two-Pass Canonical Edge Sanitizer & Anti-Grooming Relay
 *
 * Enforces two-pass canonicalization, homoglyph flattening, leetspeak resolution,
 * and a strict profanity & predatory content dictionary evaluator for all traffic
 * inside the `under_18_protected` stream (POOL: MINOR) prior to edge relay or recipient dispatch.
 *
 * Zero-Persistence Guarantee:
 * - Operates entirely in volatile RAM buffers.
 * - Zero logs or disk writes of message payloads or blocked links.
 */

export interface SanitizationResult {
  originalText: string;
  sanitizedText: string;
  isModified: boolean;
  blockedUrlsCount: number;
  blockedContactsCount: number;
  blockedProfanitiesCount: number;
  violationFlags: string[];
}

// Cyrillic & Greek homoglyphs mapped to ASCII equivalents
const HOMOGLYPH_MAP: Record<string, string> = {
  // Micro and mu variants
  "µ": "u",
  // Cyrillic lowercase
  "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ж": "zh",
  "з": "z", "и": "i", "й": "i", "к": "k", "л": "l", "м": "m", "н": "n",
  "о": "o", "п": "p", "р": "r", "с": "c", "т": "t", "у": "y", "ф": "f",
  "х": "x", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "shch", "ы": "y", "э": "e",
  "ю": "yu", "я": "ya", "і": "i", "ї": "i", "є": "e", "ѕ": "s", "ј": "j",
  "ԁ": "d", "ԛ": "q", "ԝ": "w",
  // Cyrillic uppercase
  "А": "A", "В": "B", "Е": "E", "К": "K", "М": "M", "Н": "H", "О": "O",
  "Р": "P", "С": "C", "Т": "T", "У": "Y", "Х": "X",
  // Greek lowercase & uppercase
  "α": "a", "β": "b", "γ": "g", "δ": "d", "ε": "e", "ζ": "z", "η": "n",
  "θ": "th", "ι": "i", "κ": "k", "λ": "l", "μ": "u", "ν": "v", "ξ": "x",
  "ο": "o", "π": "p", "ρ": "r", "σ": "s", "τ": "t", "υ": "u", "φ": "f",
  "χ": "x", "ψ": "ps", "ω": "w", "Α": "A", "Β": "B", "Ε": "E", "Ζ": "Z",
  "Η": "H", "Ι": "I", "Κ": "K", "Μ": "M", "Ν": "N", "Ο": "O", "Ρ": "P",
  "Τ": "T", "Υ": "Y", "Χ": "X",
};

// Leetspeak substitutions
const LEET_MAP: Record<string, string> = {
  "@": "a", "4": "a", "^": "a",
  "8": "b",
  "3": "e", "€": "e",
  "1": "i", "!": "i", "|": "i",
  "0": "o",
  "$": "s", "5": "s",
  "7": "t", "+": "t",
};

// Zero-width and invisible character regex
const ZERO_WIDTH_REGEX = /[\u200B-\u200D\uFEFF\u00AD\u200E\u200F\u2028\u2029\u2060-\u206F]/g;

// Combining diacritical marks regex (accents: \u0300-\u036F)
const COMBINING_DIACRITICS_REGEX = /[\u0300-\u036F]/g;

// External URLs, IP addresses, domains
const URL_REGEX = /(?:https?:\/\/|ftp:\/\/|www\.)[^\s/$.?#].[^\s]*|[a-zA-Z0-9-]+\.(?:com|org|net|io|gg|xyz|app|me|co|ru|cn|to|is|cc|link|live|club|top|dev|biz|info|site|online)\b(?:\/[^\s]*)?|\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}(?::\d+)?\b/gi;

// Discord invites and user tags
const DISCORD_REGEX = /(?:discord(?:\.gg|app\.com\/invite|\.com\/invite)\/[a-zA-Z0-9-]+)|(?:\b[a-zA-Z0-9_]{2,32}#\d{4}\b)|(?:discord(?:\s*id|\s*user)?[:=]\s*@?[a-zA-Z0-9._]{2,32})/gi;

// Telegram handles and invite links
const TELEGRAM_REGEX = /(?:(?:t\.me|telegram\.me)\/[a-zA-Z0-9_]+)|(?:(?:tg|telegram)[:=]\s*@?[a-zA-Z0-9_]{4,32})|(?:\B@[a-zA-Z0-9_]{5,32}\b)/gi;

// Phone number patterns (>= 7 digits)
const PHONE_REGEX = /(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{2,4}\)?[-.\s]?)?\d{3,4}[-.\s]?\d{3,4}\b/g;

// Predatory / Explicit grooming terms to sanitize in protected mode
const EXPLICIT_GROOMING_TERMS = [
  "send nudes", "send nude", "send pic", "send pics", "send selfie", "send selfies",
  "webcam show", "are you home alone", "are u home alone", "snap me", "add my snap",
  "snapchat:", "whatsapp:", "kik:", "insta:", "instagram:", "meet me",
  "secret from parents", "private call", "video call", "cam to cam", "c2c"
];

/**
 * Strict profanity regex patterns designed to catch:
 * - standard forms ("fuck", "fucking", "shit", "bitch", etc.)
 * - leetspeak / homoglyphs ("fµck", "f*ck", "f**k", "fvck", "phuck", "fuk", "sh1t", "b1tch", "a$$")
 * - spaced / punctuated delimiters ("f.u.c.k", "f-u-c-k", "f u c k", "f_u_c_k", "f*u*c*k", "f/u/c/k")
 * - elongated letters ("fuuuuck", "shiiiit")
 */
const PROFANITY_PATTERNS: RegExp[] = [
  // FUCK and derivatives (fuck, f*ck, f**k, fuk, fck, fvck, fµck, phuck, motherfucker, etc.)
  /\b(?:m(?:other|athaf?|otherf?|otha|other)?[\s._\-*~/\\+]*)?f+[\s._\-*~/\\+]*[uuvµo0*@][\s._\-*~/\\+]*[ckx]+(?:ing|ed|er|ers|s|in|y|head|face|tard|boi)?\b/gi,
  /\b(?:m(?:other|athaf?|otherf?|otha|other)?[\s._\-*~/\\+]*)?f+[\s._\-*~/\\+]*\*+[\s._\-*~/\\+]*[ckx]+\b/gi,
  /\b(?:m(?:other|athaf?|otherf?|otha|other)?[\s._\-*~/\\+]*)?f+[\s._\-*~/\\+]*[ckx]{2,}\b/gi,
  /\b(?:m(?:other|athaf?|otherf?|otha|other)?[\s._\-*~/\\+]*)?ph+[\s._\-*~/\\+]*[uuvµ*][\s._\-*~/\\+]*[ckx]+\b/gi,
  /\bf+[\s._\-*~/\\+]*[uuvµo0*@][\s._\-*~/\\+]*k+\b/gi,

  // SHIT and derivatives (shit, sh*t, sh1t, bullsh*t, shitty, etc.)
  /\b(?:bull[\s._\-*~/\\+]*)?s+[\s._\-*~/\\+]*[h#]+[\s._\-*~/\\+]*[i!1|*][\s._\-*~/\\+]*t+(?:ing|ed|er|ers|s|ty|e|head|face)?\b/gi,
  /\b(?:bull[\s._\-*~/\\+]*)?s+[\s._\-*~/\\+]*\*+[\s._\-*~/\\+]*t+\b/gi,
  /\b(?:bull[\s._\-*~/\\+]*)?s+[\s._\-*~/\\+]*h+[\s._\-*~/\\+]*t+\b/gi,

  // BITCH and derivatives (bitch, b*tch, b1tch, bitches, etc.)
  /\bb+[\s._\-*~/\\+]*[i!1|*][\s._\-*~/\\+]*t+[\s._\-*~/\\+]*c+[\s._\-*~/\\+]*h+(?:ing|es|y)?\b/gi,
  /\bb+[\s._\-*~/\\+]*[i!1|*][\s._\-*~/\\+]*c+[\s._\-*~/\\+]*h+(?:es)?\b/gi,
  /\bb+[\s._\-*~/\\+]*\*+[\s._\-*~/\\+]*c+[\s._\-*~/\\+]*h+\b/gi,

  // ASS / ASSHOLE (asshole, dumbass, jackass, a$$hole, etc.)
  /\ba+[\s._\-*~/\\+]*[s$5]{2,}[\s._\-*~/\\+]*(?:hole|clown|wipe|hat|head|face)?\b/gi,
  /\ba+[\s._\-*~/\\+]*r+[\s._\-*~/\\+]*s+[\s._\-*~/\\+]*e+(?:hole)?\b/gi,

  // DICK / COCK (dick, cock, c*ck, d*ck, d1ck, cocksucker, etc.)
  /\bd+[\s._\-*~/\\+]*[i!1|*][\s._\-*~/\\+]*c+[\s._\-*~/\\+]*k+(?:head|s)?\b/gi,
  /\bd+[\s._\-*~/\\+]*\*+[\s._\-*~/\\+]*k+\b/gi,
  /\bc+[\s._\-*~/\\+]*[o0*@][\s._\-*~/\\+]*c+[\s._\-*~/\\+]*k+(?:sucker|head|s)?\b/gi,
  /\bc+[\s._\-*~/\\+]*\*+[\s._\-*~/\\+]*k+\b/gi,

  // PUSSY / CUNT (pussy, p*ssy, cunt, c*nt, etc.)
  /\bp+[\s._\-*~/\\+]*[uuv*][\s._\-*~/\\+]*[s$5]{2,}[\s._\-*~/\\+]*y+\b/gi,
  /\bc+[\s._\-*~/\\+]*[uuv*][\s._\-*~/\\+]*n+[\s._\-*~/\\+]*t+(?:s)?\b/gi,

  // WHORE / SLUT / HOE (whore, slut, skank, etc.)
  /\bw+[\s._\-*~/\\+]*[h#]?[\s._\-*~/\\+]*[o0*@][\s._\-*~/\\+]*r+[\s._\-*~/\\+]*e+(?:s)?\b/gi,
  /\bs+[\s._\-*~/\\+]*l+[\s._\-*~/\\+]*[uuv*][\s._\-*~/\\+]*t+(?:s|ty)?\b/gi,
  /\bs+[\s._\-*~/\\+]*k+[\s._\-*~/\\+]*a+[\s._\-*~/\\+]*n+[\s._\-*~/\\+]*k+\b/gi,

  // BASTARD / TWAT / WANKER / PRICK
  /\bb+[\s._\-*~/\\+]*a+[\s._\-*~/\\+]*s+[\s._\-*~/\\+]*t+[\s._\-*~/\\+]*a+[\s._\-*~/\\+]*r+[\s._\-*~/\\+]*d+(?:s)?\b/gi,
  /\bt+[\s._\-*~/\\+]*w+[\s._\-*~/\\+]*a+[\s._\-*~/\\+]*t+(?:s)?\b/gi,
  /\bw+[\s._\-*~/\\+]*a+[\s._\-*~/\\+]*n+[\s._\-*~/\\+]*k+[\s._\-*~/\\+]*e+[\s._\-*~/\\+]*r+(?:s)?\b/gi,
  /\bp+[\s._\-*~/\\+]*r+[\s._\-*~/\\+]*i+[\s._\-*~/\\+]*c+[\s._\-*~/\\+]*k+(?:s)?\b/gi,

  // SLURS & HATE SPEECH
  /\bn+[\s._\-*~/\\+]*[i!1|*][\s._\-*~/\\+]*g+[\s._\-*~/\\+]*g+[\s._\-*~/\\+]*[e3a@][\s._\-*~/\\+]*r*s*\b/gi,
  /\bf+[\s._\-*~/\\+]*a+[\s._\-*~/\\+]*g+[\s._\-*~/\\+]*(?:g+o+t+|g+o+t*s*|s)?\b/gi,
  /\br+[\s._\-*~/\\+]*e+[\s._\-*~/\\+]*t+[\s._\-*~/\\+]*a+[\s._\-*~/\\+]*r+[\s._\-*~/\\+]*d+(?:ed|s)?\b/gi,
  /\bk+[\s._\-*~/\\+]*i+[\s._\-*~/\\+]*k+[\s._\-*~/\\+]*e+(?:s)?\b/gi,
  /\bc+[\s._\-*~/\\+]*h+[\s._\-*~/\\+]*i+[\s._\-*~/\\+]*n+[\s._\-*~/\\+]*k+(?:s)?\b/gi,
  /\bs+[\s._\-*~/\\+]*p+[\s._\-*~/\\+]*i+[\s._\-*~/\\+]*c+(?:s)?\b/gi,

  // EXPLICIT SEXUAL CONTENT
  /\b(?:p+o+r+n+(?:o|ography)?|x{2,3}|n+u+d+e+(?:s)?|n+a+k+e+d+|b+o+o+b+s*|t+i+t+s*|t+i+t+t+i+e+s*|b+l+o+w+j+o+b+s*|h+a+n+d+j+o+b+s*|m+a+s+t+u+r+b+a+t+[a-z]*|c+u+m+(?:m+i+n+g|s)?|c+l+i+t+(?:o+r+i+s)?|v+a+g+i+n+a+(?:s)?|p+e+n+i+s+(?:es)?|a+n+a+l+|s+e+x+(?:t+i+n+g)?|h+e+n+t+a+i+|p+e+d+o+(?:p+h+i+l+e)?|n+s+f+w+)\b/gi,
];

// Discrete normalized blocklist tokens
const PROFANITY_EXPLICIT_TOKENS = new Set([
  "fuck", "fucking", "fucked", "fucker", "fuckers", "fucks", "fuk", "fck", "fvck", "phuck", "fux",
  "motherfucker", "motherfucking", "shit", "shits", "shitty", "bullshit", "bitch", "bitches", "bitching",
  "asshole", "assholes", "dumbass", "jackass", "dick", "dicks", "dickhead", "cock", "cocks", "cocksucker",
  "pussy", "pussies", "cunt", "cunts", "whore", "whores", "slut", "sluts", "twat", "wanker", "prick",
  "bastard", "nigger", "nigga", "niggers", "niggas", "faggot", "faggots", "fag", "fags", "retard", "retarded",
  "porn", "porno", "nude", "nudes", "naked", "penis", "vagina", "blowjob", "cum", "cumming", "orgasm",
  "masturbate", "tits", "boobs", "anal", "hentai", "pedophile", "pedo"
]);

/**
 * PASS 1: Unicode Normalization (NFKD), Accent Decomposition & Zero-Width Stripping
 */
export function pass1UnicodeStrip(input: string): string {
  if (!input) return "";
  // 1. NFKD normalization
  const normalized = input.normalize("NFKD");
  // 2. Strip zero-width & invisible characters
  const withoutInvisible = normalized.replace(ZERO_WIDTH_REGEX, "");
  // 3. Strip combining diacritical marks (e.g. accents: ú -> u, é -> e)
  return withoutInvisible.replace(COMBINING_DIACRITICS_REGEX, "");
}

/**
 * PASS 2: Homoglyph ASCII Mapping, Leetspeak Flattening & Delimiter Condensing
 */
export function pass2HomoglyphAndLeet(input: string): string {
  if (!input) return "";

  // 1. Character-by-character homoglyph & leetspeak replacement
  let mapped = "";
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (HOMOGLYPH_MAP[ch]) {
      mapped += HOMOGLYPH_MAP[ch];
    } else if (LEET_MAP[ch]) {
      mapped += LEET_MAP[ch];
    } else {
      mapped += ch;
    }
  }

  // 2. Flatten single-character sequences split by punctuation or spaces (e.g., 'f.u.c.k', 'f u c k' -> 'fuck')
  const multiDelimiterPattern = /\b([a-zA-Z])(?:[\s._\-*~/\\+]+([a-zA-Z]))+(?:\b|\s)/g;
  mapped = mapped.replace(multiDelimiterPattern, (match) => {
    const condensed = match.replace(/[\s._\-*~/\\+]+/g, "");
    const lower = condensed.toLowerCase();
    if (PROFANITY_EXPLICIT_TOKENS.has(lower) || lower.startsWith("fuck") || lower.startsWith("shit")) {
      return match.endsWith(" ") ? condensed + " " : condensed;
    }
    return match;
  });

  return mapped;
}

/**
 * Strict Profanity & Explicit Content Evaluator
 * Tests canonical ASCII output against regex patterns and discrete tokens.
 * Replaces every explicit occurrence with `[REDACTED]`.
 */
export function filterProfanity(input: string): {
  text: string;
  count: number;
  flags: string[];
} {
  let text = input;
  let count = 0;
  const flags: string[] = [];

  // 1. Run regex-based pattern redactions
  for (const pattern of PROFANITY_PATTERNS) {
    text = text.replace(pattern, () => {
      count++;
      if (!flags.includes("EXPLICIT_PROFANITY_REDACTED")) {
        flags.push("EXPLICIT_PROFANITY_REDACTED");
      }
      return "[REDACTED]";
    });
  }

  // 2. Token-level verification on discrete words (with punctuation trimmed)
  const tokens = text.split(/(\s+)/);
  let changed = false;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (!token || /^\s+$/.test(token) || token === "[REDACTED]") continue;

    // Remove surrounding punctuation for check
    const cleanWord = token.replace(/^[^\w]+|[^\w]+$/g, "").toLowerCase();
    // Collapse repeating identical characters (e.g. 'fuuuuck' -> 'fuck')
    const collapsed = cleanWord.replace(/(.)\1{2,}/g, "$1$1");
    const singleCollapsed = cleanWord.replace(/(.)\1+/g, "$1");

    if (
      PROFANITY_EXPLICIT_TOKENS.has(cleanWord) ||
      PROFANITY_EXPLICIT_TOKENS.has(collapsed) ||
      PROFANITY_EXPLICIT_TOKENS.has(singleCollapsed)
    ) {
      tokens[i] = token.replace(new RegExp(cleanWord, "i"), "[REDACTED]");
      count++;
      changed = true;
      if (!flags.includes("EXPLICIT_PROFANITY_REDACTED")) {
        flags.push("EXPLICIT_PROFANITY_REDACTED");
      }
    }
  }

  if (changed) {
    text = tokens.join("");
  }

  return { text, count, flags };
}

/**
 * Anti-Grooming Content Filter:
 * Detects and redacts out-of-band contact vectors, links, Discord tags, Telegram handles, and predatory grooming vocabulary.
 */
export function filterAntiGrooming(input: string): {
  text: string;
  blockedUrls: number;
  blockedContacts: number;
  flags: string[];
} {
  let text = input;
  let blockedUrls = 0;
  let blockedContacts = 0;
  const flags: string[] = [];

  // 1. Strip external URLs
  text = text.replace(URL_REGEX, () => {
    blockedUrls++;
    if (!flags.includes("EXTERNAL_URL_BLOCKED")) {
      flags.push("EXTERNAL_URL_BLOCKED");
    }
    return "[SHIELD: LINK REMOVED]";
  });

  // 2. Strip Discord handles & invites
  text = text.replace(DISCORD_REGEX, () => {
    blockedContacts++;
    if (!flags.includes("DISCORD_HANDLE_BLOCKED")) {
      flags.push("DISCORD_HANDLE_BLOCKED");
    }
    return "[SHIELD: DISCORD REMOVED]";
  });

  // 3. Strip Telegram handles & links
  text = text.replace(TELEGRAM_REGEX, () => {
    blockedContacts++;
    if (!flags.includes("TELEGRAM_HANDLE_BLOCKED")) {
      flags.push("TELEGRAM_HANDLE_BLOCKED");
    }
    return "[SHIELD: TELEGRAM REMOVED]";
  });

  // 4. Strip phone numbers (only if >= 7 digits)
  text = text.replace(PHONE_REGEX, (match) => {
    const digitsOnly = match.replace(/\D/g, "");
    if (digitsOnly.length >= 7) {
      blockedContacts++;
      if (!flags.includes("PHONE_NUMBER_BLOCKED")) {
        flags.push("PHONE_NUMBER_BLOCKED");
      }
      return "[SHIELD: NUMBER REMOVED]";
    }
    return match;
  });

  // 5. Redact explicit grooming phrases
  const lower = text.toLowerCase();
  for (const term of EXPLICIT_GROOMING_TERMS) {
    if (lower.includes(term)) {
      const reg = new RegExp(term, "gi");
      text = text.replace(reg, "[SHIELD: BLOCKED PHRASE]");
      if (!flags.includes("PREDATORY_PHRASE_DETECTED")) {
        flags.push("PREDATORY_PHRASE_DETECTED");
      }
    }
  }

  return { text, blockedUrls, blockedContacts, flags };
}

/**
 * Client-Side & Relay Canonical Normalizer:
 * Executes Pass 1, Pass 2, profanity redaction, and anti-grooming sanitization.
 * Returns the final sanitized string where explicit words are replaced with `[REDACTED]`.
 */
export function normalizeCanonicalText(input: string): string {
  if (!input) return "";

  // Pass 1: NFKD normalization + zero-width and combining accent strip
  const pass1 = pass1UnicodeStrip(input);

  // Anti-Grooming filter on canonical digits & URLs first (so phone numbers and URLs are detected accurately)
  const { text: groomingCleaned } = filterAntiGrooming(pass1);

  // Pass 2: Homoglyph and leetspeak flattening
  const pass2 = pass2HomoglyphAndLeet(groomingCleaned);

  // Evaluate strict profanity blocklist & redact
  const { text: profanityCleaned } = filterProfanity(pass2);

  return profanityCleaned;
}

/**
 * Checks if text contains any explicit profanity or predatory content.
 */
export function containsExplicitContent(input: string): boolean {
  if (!input) return false;
  const pass1 = pass1UnicodeStrip(input);
  const { blockedUrls, blockedContacts, flags } = filterAntiGrooming(pass1);
  if (blockedUrls > 0 || blockedContacts > 0 || flags.length > 0) return true;
  const pass2 = pass2HomoglyphAndLeet(pass1);
  const { count } = filterProfanity(pass2);
  return count > 0;
}

/**
 * Complete Two-Pass Canonical Edge Sanitizer Pipeline
 * Executes Pass 1, Anti-Grooming Shielding, Pass 2, and Profanity Redaction.
 */
export function sanitizeProtectedStreamMessage(rawText: string): SanitizationResult {
  const original = rawText || "";

  // Pass 1: NFKD Normalization + Zero-width & diacritic strip
  const pass1 = pass1UnicodeStrip(original);

  // Step 2: Anti-Grooming filter (URLs, Discord, Telegram, Phones, Predatory terms)
  const { text: groomingFiltered, blockedUrls, blockedContacts, flags: groomingFlags } = filterAntiGrooming(pass1);

  // Pass 2: Homoglyph ASCII mapping + Leetspeak flattening
  const pass2 = pass2HomoglyphAndLeet(groomingFiltered);

  // Step 3: Strict Profanity & Explicit Content Filter
  const { text: profanityFiltered, count: blockedProfanities, flags: profanityFlags } = filterProfanity(pass2);

  const allFlags = [...groomingFlags, ...profanityFlags];

  return {
    originalText: original,
    sanitizedText: profanityFiltered,
    isModified: original !== profanityFiltered,
    blockedUrlsCount: blockedUrls,
    blockedContactsCount: blockedContacts,
    blockedProfanitiesCount: blockedProfanities,
    violationFlags: allFlags,
  };
}

/**
 * JWT utilities for the JWT Decoder tool.
 *
 * Decodes the three base64url-encoded segments of a JSON Web Token into
 * plain text so the UI can display and pretty-print them. Signature
 * verification lives in `jwtVerify.js`: decoding JWTs and verifying JWTs are
 * separate concerns.
 */

/* ---------- base64url ---------- */

/**
 * Convert a base64url string into a "normal" base64 string.
 *
 * base64url replaces `+` with `-`, `/` with `_`, and strips padding
 * (`=`). The browser's `atob` only accepts the standard alphabet so
 * we translate back before decoding.
 */
function base64UrlToBase64(input) {
  let str = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = str.length % 4;
  if (pad === 2) str += "==";
  else if (pad === 3) str += "=";
  else if (pad === 1) throw new Error("Invalid base64url length");
  return str;
}

/** Decode a base64url string into bytes. Throws on invalid input. */
export function base64UrlToBytes(input) {
  const binary = atob(base64UrlToBase64(input));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** Encode bytes (or a UTF-8 string) as base64url without padding. */
export function bytesToBase64Url(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Decode a base64url-encoded string into a UTF-8 string.
 * Returns an empty string on failure.
 */
export function decodeBase64Url(input) {
  if (!input) return "";
  try {
    return new TextDecoder("utf-8").decode(base64UrlToBytes(input));
  } catch {
    return "";
  }
}

/**
 * Try to JSON-parse a string. Returns the parsed value (or `null`)
 * and a flag indicating whether parsing succeeded.
 */
export function safeJsonParse(text) {
  if (!text) return { value: null, ok: false };
  try {
    return { value: JSON.parse(text), ok: true };
  } catch {
    return { value: null, ok: false };
  }
}

/* ---------- Input clean-up ---------- */

/**
 * Tidy what people typically paste: an `Authorization` header value
 * (`Bearer eyJ…`), a JSON string with quotes around the token, or text with
 * line breaks and spaces in it.
 *
 * @returns {{ token: string, notes: string[] }} the cleaned token and what was removed
 */
export function cleanToken(raw) {
  const notes = [];
  let t = (raw || "").trim();

  const header = t.match(/^authorization\s*:\s*/i);
  if (header) {
    t = t.slice(header[0].length).trim();
    notes.push('Removed the "Authorization:" header name.');
  }
  const bearer = t.match(/^bearer\s+/i);
  if (bearer) {
    t = t.slice(bearer[0].length).trim();
    notes.push('Removed the "Bearer" prefix.');
  }
  const quoted = t.match(/^(["'`])([\s\S]*)\1$/);
  if (quoted) {
    t = quoted[2].trim();
    notes.push("Removed surrounding quotes.");
  }
  if (/\s/.test(t)) {
    t = t.replace(/\s+/g, "");
    notes.push("Removed spaces and line breaks inside the token.");
  }
  return { token: t, notes };
}

/* ---------- Decoding ---------- */

/**
 * Decode a JWT and return its segments.
 *
 * Return shape:
 *   {
 *     raw:         string        // the input, untouched
 *     token:       string        // after cleanToken()
 *     notes:       string[]      // what cleanToken() removed
 *     parts:       string[]      // dot-separated segments of `token`
 *     header:      object | null // parsed JSON
 *     headerText:  string        // decoded JSON text
 *     payload:     object | null
 *     payloadText: string
 *     signature:   string        // base64url text, as given
 *     errors:      string[]      // every problem found
 *     error:       string | null // the first one, for simple callers
 *   }
 */
export function decodeJwt(raw) {
  const { token, notes } = cleanToken(raw);
  const result = {
    raw: raw || "",
    token,
    notes,
    parts: [],
    header: null,
    headerText: "",
    payload: null,
    payloadText: "",
    signature: "",
    errors: [],
    error: null,
  };

  const fail = (msg) => {
    result.errors.push(msg);
    result.error = result.errors[0];
    return result;
  };

  if (!token) return fail("Paste a JWT to decode it.");

  const parts = token.split(".");
  result.parts = parts;
  if (parts.length === 5) {
    return fail(
      "This is an encrypted token (JWE, 5 parts). Its payload can't be read without the decryption key.",
    );
  }
  if (parts.length !== 3) {
    return fail(`A JWT must contain exactly 3 dot-separated parts — found ${parts.length}.`);
  }

  const [headerPart, payloadPart, signaturePart] = parts;
  result.headerText = decodeBase64Url(headerPart);
  result.payloadText = decodeBase64Url(payloadPart);
  result.signature = signaturePart;

  const header = safeJsonParse(result.headerText);
  const payload = safeJsonParse(result.payloadText);
  result.header = header.ok ? header.value : null;
  result.payload = payload.ok ? payload.value : null;

  if (!header.ok) result.errors.push("Header segment is not valid base64url-encoded JSON.");
  else if (!isPlainObject(header.value)) result.errors.push("Header must be a JSON object.");
  if (!payload.ok) result.errors.push("Payload segment is not valid base64url-encoded JSON.");
  result.error = result.errors[0] ?? null;
  return result;
}

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/* ---------- Status ---------- */

// Above this, a NumericDate is almost certainly in milliseconds (year > 5138)
const MS_THRESHOLD = 1e11;
// Allowed clock difference before calling iat "in the future"
const CLOCK_SKEW = 60;

/**
 * Derive the token-status summary for the "Token Status" panel.
 * The signature is NOT considered here; the wording never claims the token is valid.
 *
 *   {
 *     state:    "active" | "expired" | "not-yet-valid" | "inactive" | "unknown"
 *     message:  string
 *     warnings: string[]   // suspicious time claims
 *   }
 *
 * @param {object} payload
 * @param {number} [nowSeconds] - current time, injectable for tests
 */
export function deriveTokenStatus(payload, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!isPlainObject(payload)) {
    return { state: "unknown", message: "No payload to inspect.", warnings: [] };
  }

  const warnings = [];
  const time = (name) => {
    const v = payload[name];
    if (v === undefined) return undefined;
    if (typeof v !== "number" || !Number.isFinite(v)) {
      warnings.push(`"${name}" should be a number of seconds; got ${JSON.stringify(v)}. It is ignored.`);
      return undefined;
    }
    if (v > MS_THRESHOLD) {
      warnings.push(`"${name}" looks like milliseconds, not seconds. It is ignored.`);
      return undefined;
    }
    return v;
  };

  const exp = time("exp");
  const nbf = time("nbf");
  const iat = time("iat");

  if (iat !== undefined && iat > nowSeconds + CLOCK_SKEW) {
    warnings.push('"iat" (issued at) is in the future.');
  }
  if (exp !== undefined && nbf !== undefined && nbf >= exp) {
    warnings.push('"nbf" is not before "exp", so the token is never usable.');
  }

  if (exp !== undefined && nowSeconds >= exp) {
    return { state: "expired", message: "The token has expired.", warnings };
  }
  if (nbf !== undefined && nowSeconds < nbf) {
    return {
      state: "not-yet-valid",
      message: "The token is not valid yet (nbf is in the future).",
      warnings,
    };
  }
  if (payload.active === false) {
    return { state: "inactive", message: 'The token is marked "active": false.', warnings };
  }
  return {
    state: "active",
    message:
      exp === undefined
        ? "No expiry (exp) claim: the token never expires on its own."
        : "Not expired.",
    warnings,
  };
}

/* ---------- Formatting ---------- */

/**
 * Convert a UNIX timestamp (seconds) into a human-readable UTC string.
 * Returns "N/A" when the input is missing or not a number.
 */
export function formatUnixTime(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "N/A";
  const d = new Date(value * 1000);
  if (Number.isNaN(d.getTime())) return "N/A";
  const pad = (n) => String(n).padStart(2, "0");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()} ${pad(
    d.getUTCHours(),
  )}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`;
}

/**
 * Human-readable distance between a timestamp and now, e.g. "in 2 hours 5 minutes"
 * or "3 days 1 hour ago". Shows at most the two largest units.
 */
export function formatRelative(unixSeconds, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (typeof unixSeconds !== "number" || !Number.isFinite(unixSeconds)) return "N/A";
  const diff = unixSeconds - nowSeconds;
  let rest = Math.abs(diff);
  const units = [
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
    ["second", 1],
  ];
  const parts = [];
  for (const [name, size] of units) {
    const n = Math.floor(rest / size);
    rest -= n * size;
    if (n > 0 || (name === "second" && parts.length === 0)) {
      parts.push(`${n} ${name}${n === 1 ? "" : "s"}`);
    }
    if (parts.length === 2) break;
  }
  const body = parts.join(" ");
  return diff < 0 ? `${body} ago` : `in ${body}`;
}

/**
 * Kept for compatibility: duration until `unixSeconds`, prefixed with
 * "expired … ago" when it is in the past.
 */
export function formatDurationFromNow(unixSeconds, nowSeconds) {
  const rel = formatRelative(unixSeconds, nowSeconds);
  if (rel === "N/A") return rel;
  return rel.startsWith("in ") ? rel.slice(3) : `expired ${rel}`;
}

/**
 * Turn any claim value into display text without throwing: strings as-is,
 * numbers/booleans via String(), objects and arrays as compact JSON.
 */
export function claimToText(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

/** A claim that may be a single value or a list, as an array of display strings. */
export function claimToList(value) {
  if (value === null || value === undefined || value === "") return [];
  const list = Array.isArray(value) ? value : [value];
  return list.map(claimToText).filter(Boolean);
}

/* ---------- Claim helpers ---------- */

/**
 * Normalize the OAuth-style "scopes" claim.
 *
 * Tokens vary in how they expose scopes — Azure AD uses `scp` as a
 * space-delimited string, Auth0/OIDC use `scope` (space-delimited string per
 * RFC 8693) or an array, and Auth0 also emits `permissions`. Scope values may
 * themselves contain commas, so strings are split on whitespace only.
 */
export function extractScopes(payload) {
  if (!isPlainObject(payload)) return [];
  const candidates = [payload.scope, payload.scp, payload.scopes, payload.permissions];
  for (const raw of candidates) {
    if (raw == null) continue;
    const out = Array.isArray(raw)
      ? raw.map((s) => claimToText(s).trim()).filter(Boolean)
      : typeof raw === "string"
        ? raw.split(/\s+/).filter(Boolean)
        : [];
    if (out.length) return out;
  }
  return [];
}

/**
 * Extract the workforce IDs (wids) array from the payload.
 * Azure AD exposes them as `wids`; tokens may also carry a single `wid`.
 */
export function extractWids(payload) {
  if (!isPlainObject(payload)) return [];
  if (Array.isArray(payload.wids)) return payload.wids.map(claimToText).filter(Boolean);
  if (typeof payload.wid === "string" && payload.wid.trim()) return [payload.wid.trim()];
  return [];
}

/* ---------- Claim descriptions (shown in the Claims table) ---------- */

export const CLAIM_DESCRIPTIONS = {
  // Header (RFC 7515 / 7519)
  alg: "Algorithm used to sign the token",
  typ: "Media type of the token",
  kid: "ID of the key used to sign the token",
  cty: "Content type of the payload",
  jku: "URL of the signer's key set",
  x5t: "Thumbprint of the signer's X.509 certificate",
  // Registered claims (RFC 7519)
  iss: "Issuer: who created and signed the token",
  sub: "Subject: who the token is about (usually the user ID)",
  aud: "Audience: who the token is intended for",
  exp: "Expiration time",
  nbf: "Not valid before",
  iat: "Issued at",
  jti: "Unique ID of this token",
  // Common OIDC / provider claims
  name: "Full name",
  given_name: "Given (first) name",
  family_name: "Family (last) name",
  email: "Email address",
  email_verified: "Whether the email address was verified",
  preferred_username: "Preferred username",
  upn: "User principal name (Azure AD)",
  azp: "Authorized party: the client the token was issued to",
  nonce: "Value used to tie the token to a login request",
  auth_time: "When the user authenticated",
  sid: "Session ID",
  tid: "Tenant ID (Azure AD)",
  oid: "Object ID of the user (Azure AD)",
  scope: "Scopes granted to the token",
  scp: "Scopes granted to the token (Azure AD)",
  permissions: "Permissions granted to the token",
  roles: "Roles assigned to the user",
  wid: "Workforce ID",
  wids: "Directory role template IDs (Azure AD)",
};

/** Claims whose value is a NumericDate (seconds since epoch). */
export const TIME_CLAIMS = new Set(["exp", "nbf", "iat", "auth_time"]);

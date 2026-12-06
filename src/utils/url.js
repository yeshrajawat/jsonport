/**
 * URL encoding, decoding and inspection for the URL tool.
 *
 * - Encoding: "full URL" (keeps the URL's structure and existing %-escapes,
 *   converts international domains to punycode) or "component" (encodes
 *   everything; optional strict RFC 3986 and + for spaces).
 * - Decoding: strict %-escape and UTF-8 checks with located errors, "+" as
 *   space where it means space, optional repeat decoding.
 * - Inspection: every part of a URL plus its query parameters, which can be
 *   exported as JSON or edited and rebuilt.
 */

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const ESCAPE = /%[0-9A-Fa-f]{2}/;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** UTF-8 byte length of a string. */
export const utf8Length = (text) => new TextEncoder().encode(text).length;

/** Throws a located error for text that can't be encoded (unpaired surrogates). */
function assertEncodable(text) {
  const m = LONE_SURROGATE.exec(text);
  if (m) {
    throw new Error(
      `Character ${m.index + 1} is half of an emoji or symbol (an unpaired surrogate), so it can't be encoded. It usually comes from text that was cut in the middle of a character.`,
    );
  }
}

/* ---------- Encoding ---------- */

/** Replace a non-ASCII host with its punycode form. Returns null if nothing changed. */
function punycodeHost(input) {
  const m = /^([a-z][a-z0-9+.-]*:\/\/)([^/?#]*)/i.exec(input);
  if (!m) return null;
  const authority = m[2];
  const at = authority.lastIndexOf("@");
  const userinfo = at === -1 ? "" : authority.slice(0, at + 1);
  const hostPort = authority.slice(at + 1);
  const portMatch = /:(\d*)$/.exec(hostPort);
  const host = portMatch ? hostPort.slice(0, portMatch.index) : hostPort;
  // eslint-disable-next-line no-control-regex
  if (!/[^\x00-\x7f]/.test(host)) return null;
  let ascii;
  try {
    ascii = new URL(`http://${host}`).hostname;
  } catch {
    return null; // let encoding continue; the host is invalid anyway
  }
  return {
    text: m[1] + userinfo + ascii + (portMatch ? portMatch[0] : "") + input.slice(m[0].length),
    from: host,
    to: ascii,
  };
}

/**
 * Encode a whole URL, keeping its structure (: / ? # & = …) and any
 * %-escapes that are already there.
 * @returns {{ text: string, notes: string[] }}
 */
export function encodeFullUrl(input) {
  assertEncodable(input);
  const notes = [];
  let text = input;

  const idn = punycodeHost(text);
  if (idn) {
    text = idn.text;
    notes.push(`Converted the domain "${idn.from}" to its ASCII form "${idn.to}" (punycode).`);
  }

  let kept = 0;
  text = text
    .split(/(%[0-9A-Fa-f]{2})/)
    .map((part, i) => {
      if (i % 2 === 1) {
        kept++;
        return part;
      }
      return encodeURI(part);
    })
    .join("");
  if (kept) notes.push(`Kept ${kept} existing %-escape${kept > 1 ? "s" : ""} as ${kept > 1 ? "they are" : "it is"}, so nothing is encoded twice.`);
  return { text, notes };
}

/**
 * Encode a single value (query value, path segment…): every reserved
 * character is escaped.
 * @param {{ strict?: boolean, plusForSpace?: boolean }} [options]
 *   strict: also escape ! ' ( ) * (RFC 3986, needed for OAuth/AWS signing)
 *   plusForSpace: write spaces as + (HTML form encoding)
 */
export function encodeComponent(input, { strict = false, plusForSpace = false } = {}) {
  assertEncodable(input);
  let text = encodeURIComponent(input);
  if (strict) text = text.replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  if (plusForSpace) text = text.replace(/%20/g, "+");
  return { text, notes: [] };
}

/* ---------- Decoding ---------- */

/**
 * Where "+" means a space:
 *  "auto":   after the "?" of a URL; everywhere in a bare value/query string
 *  "always": everywhere
 *  "never":  nowhere
 */
function plusStart(input, plus) {
  if (plus === "always") return 0;
  if (plus === "never") return -1;
  const t = input.trimStart();
  const isUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(t) || t.startsWith("/");
  if (!isUrl) return 0;
  const q = input.indexOf("?");
  return q === -1 ? -1 : q + 1;
}

/**
 * Decode %-escapes once.
 * @returns {{ text: string, notes: string[] }}
 * @throws {Error} naming the bad escape and its position
 */
export function percentDecode(input, { plus = "auto" } = {}) {
  const notes = [];
  const fromPlus = plusStart(input, plus);
  const utf8 = new TextDecoder("utf-8", { fatal: true });
  let out = "";
  let plusCount = 0;
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (ch === "%") {
      const start = i;
      const bytes = [];
      while (input[i] === "%") {
        const hex = input.slice(i + 1, i + 3);
        if (!/^[0-9A-Fa-f]{2}$/.test(hex)) {
          throw new Error(
            `"${input.slice(i, i + 3)}" at position ${i + 1} is not a valid escape: "%" must be followed by two hex digits. A literal "%" is written %25.`,
          );
        }
        bytes.push(parseInt(hex, 16));
        i += 3;
      }
      try {
        out += utf8.decode(new Uint8Array(bytes));
      } catch {
        throw new Error(
          `"${input.slice(start, i)}" at position ${start + 1} is not valid UTF-8 text. It may be cut short, or encoded with a different character set.`,
        );
      }
    } else if (ch === "+" && fromPlus !== -1 && i >= fromPlus) {
      out += " ";
      plusCount++;
      i++;
    } else {
      out += ch;
      i++;
    }
  }
  if (plusCount) notes.push(`Read ${plusCount} "+" as ${plusCount > 1 ? "spaces" : "a space"}.`);
  return { text: out, notes };
}

/**
 * Decode, optionally repeating until no %-escapes are left.
 * @returns {{ text: string, notes: string[], rounds: number, stillEncoded: boolean }}
 */
export function decodeUrl(input, { plus = "auto", full = false } = {}) {
  const first = percentDecode(input, { plus });
  let { text } = first;
  const notes = [...first.notes];
  let rounds = 1;
  if (full) {
    while (ESCAPE.test(text) && rounds < 10) {
      try {
        const next = percentDecode(text, { plus: "never" }).text;
        if (next === text) break;
        text = next;
        rounds++;
      } catch (e) {
        notes.push(`Stopped after ${rounds} round${rounds > 1 ? "s" : ""}: ${e.message}`);
        break;
      }
    }
    if (rounds > 1) notes.push(`Decoded ${rounds} times.`);
  }
  return { text, notes, rounds, stillEncoded: ESCAPE.test(text) };
}

/* ---------- Inspection ---------- */

/**
 * Split a URL into its parts. A missing scheme is assumed to be https://.
 * @returns {{
 *   href, origin, protocol, username, password, hostname, port, pathname,
 *   search, hash, params: { key: string, value: string }[], notes: string[]
 * }}
 * @throws {Error} if it isn't a URL
 */
export function inspectUrl(input) {
  let s = input.trim();
  const notes = [];
  if (s.startsWith("//")) {
    s = `https:${s}`;
    notes.push('No scheme given, so "https:" was assumed.');
  } else if (!SCHEME.test(s) || /^[a-z0-9.-]+:\d/i.test(s)) {
    s = `https://${s}`;
    notes.push('No scheme given, so "https://" was assumed.');
  }

  let u;
  try {
    u = new URL(s);
  } catch {
    const space = /\s/.exec(s);
    throw new Error(
      space
        ? `This isn't a valid URL: it contains a space at position ${space.index + 1 - (s.length - input.trim().length)}. Encode it first (Encode tab) or remove it.`
        : "This isn't a valid URL. Check the host name: it can't be empty or contain characters like < > or spaces.",
    );
  }

  const idn = punycodeHost(s);
  if (idn) notes.push(`The domain is shown in its ASCII form (punycode): ${idn.from} → ${u.hostname}.`);

  const params = [];
  u.searchParams.forEach((value, key) => params.push({ key, value }));
  return {
    href: u.href,
    origin: u.origin === "null" ? "" : u.origin,
    protocol: u.protocol,
    username: decodeSafe(u.username),
    password: decodeSafe(u.password),
    hostname: u.hostname,
    port: u.port,
    pathname: decodeSafe(u.pathname),
    search: u.search,
    hash: decodeSafe(u.hash),
    params,
    notes,
  };
}

function decodeSafe(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * Query parameters as a JSON object; repeated keys become arrays.
 * @returns {string} pretty-printed JSON
 */
export function paramsToJson(params) {
  const obj = Object.create(null); // so a key like "__proto__" stays a plain key
  for (const { key, value } of params) {
    if (!(key in obj)) obj[key] = value;
    else if (Array.isArray(obj[key])) obj[key].push(value);
    else obj[key] = [obj[key], value];
  }
  return JSON.stringify(obj, null, 2);
}

/**
 * Replace the query string of `href` with `params` (empty rows are skipped).
 * Uses standard form encoding (spaces become +).
 */
export function rebuildUrl(href, params) {
  const u = new URL(href);
  const sp = new URLSearchParams();
  for (const { key, value } of params) if (key !== "" || value !== "") sp.append(key, value);
  u.search = sp.toString();
  return u.href;
}

/**
 * Find and mask secret values (passwords, tokens, API keys, …) in JSON text.
 *
 * Keys are compared after normalising: lower-cased with `_`, `-`, `.` and
 * spaces removed, so `access_token`, `accessToken`, `Access-Token` and
 * `ACCESSTOKEN` are all the same key. Only the matched values are replaced in
 * the original text; formatting, key order and every other value are kept.
 */
import { analyzeJson, lineStarts, positionAt } from "./jsonTools";
import { analyzeXml, localName, rootElement, textContent } from "./xmlTools";

export const MASK = "********";

/** Exact key names (normalised) that hold a secret. */
export const SECRET_KEYS = [
  // passwords
  "password", "passwd", "pwd", "pass", "passphrase", "pin", "otp",
  // secrets
  "secret", "clientsecret", "apisecret", "webhooksecret", "sharedsecret",
  // tokens
  "token", "accesstoken", "refreshtoken", "idtoken", "authtoken", "bearertoken",
  "sessiontoken", "csrftoken", "xsrftoken", "jwt",
  // API / cloud keys
  "apikey", "xapikey", "accesskey", "accesskeyid", "secretaccesskey",
  "awssecretaccesskey", "accountkey", "subscriptionkey",
  // crypto keys
  "privatekey", "privatekeyid", "rsakey", "rsaprivatekey", "sshkey", "signingkey",
  "encryptionkey", "masterkey", "clientkey",
  // auth / OAuth
  "clientassertion", "assertion", "authorization", "auth", "credentials", "credential",
  "samlresponse",
  // sessions
  "cookie", "setcookie", "sessionid", "sid",
  // other
  "connectionstring", "dsn", "cardnumber", "creditcard", "cvv", "cvc", "ssn",
];

/** A key containing one of these (normalised) is treated as a secret… */
const SECRET_PARTS = [
  "password", "passwd", "secret", "token", "apikey", "accesskey", "credential",
  "privatekey", "rsakey", "sshkey", "signingkey", "encryptionkey", "masterkey",
];

/**
 * …unless it ends with one of these: it describes a secret rather than holding one.
 * "path" is deliberately not here: rsaKeyPath / privateKeyPath are masked too,
 * because they reveal where key files live.
 */
const DESCRIPTIVE_ENDINGS = [
  "type", "name", "url", "uri", "endpoint", "expiry", "expires", "expiresin", "expiresat",
  "ttl", "count", "length", "lifetime", "policy", "hint", "required", "enabled",
];

const SECRET_KEY_SET = new Set(SECRET_KEYS);

/** `accessToken` / `access_token` / `Access-Token` → `accesstoken` */
export function normalizeKey(key) {
  return String(key).toLowerCase().replace(/[\s_.-]/g, "");
}

/** Parse a comma- or newline-separated list of extra key names. */
export function parseExtraKeys(text) {
  return (text || "")
    .split(/[,\n]/)
    .map(normalizeKey)
    .filter(Boolean);
}

/**
 * Is `key` the name of a secret?
 * @param {string} key
 * @param {string[]} [extraKeys] more key names to treat as secret (any spelling)
 */
export function isSecretKey(key, extraKeys = []) {
  if (key === null || key === undefined) return false;
  const k = normalizeKey(key);
  if (!k) return false;
  if (SECRET_KEY_SET.has(k)) return true;
  if (extraKeys.some((e) => normalizeKey(e) === k)) return true;
  if (!SECRET_PARTS.some((p) => k.includes(p))) return false;
  return !DESCRIPTIVE_ENDINGS.some((end) => k.endsWith(end));
}

/** Does the array at index[i] have an object anywhere inside it? */
function containsObject(index, i) {
  const end = index[i].valueOffset + index[i].valueLength;
  for (let j = i + 1; j < index.length && index[j].valueOffset < end; j++) {
    if (index[j].kind === "object") return true;
  }
  return false;
}

/**
 * Replace the value of every secret key with `"********"`. Strings, numbers,
 * booleans, null and arrays of plain values are replaced whole; objects are
 * searched inside instead.
 *
 * @param {string} text valid JSON
 * @param {{ extraKeys?: string[] }} [options]
 * @returns {{ text: string, masked: { path: string, key: string, offset: number, length: number, line: number, column: number }[] }}
 *          `offset`/`length`/`line`/`column` point at the mask in the new text.
 * @throws {Error} if the text is not valid JSON
 */
export function maskSecrets(text, { extraKeys = [] } = {}) {
  const analysis = analyzeJson(text);
  if (analysis.status !== "valid") {
    const first = analysis.errors[0];
    throw new Error(first ? `${first.message} (line ${first.line}, column ${first.column})` : "Nothing to mask.");
  }

  const replacement = JSON.stringify(MASK);
  const hits = [];
  let coveredUntil = -1; // end of the last masked value: anything inside it is already gone
  const { index } = analysis;
  for (let i = 0; i < index.length; i++) {
    const e = index[i];
    if (e.valueOffset < coveredUntil) continue;
    if (!isSecretKey(e.key, extraKeys)) continue;
    // An object (e.g. "auth": {...}) is searched inside instead of hidden whole,
    // so harmless fields like token_type stay readable. Same for arrays of objects.
    if (e.kind === "object" || (e.kind === "array" && containsObject(index, i))) continue;
    if (e.kind === "string" && text.slice(e.valueOffset, e.valueOffset + e.valueLength) === replacement) continue;
    hits.push(e);
    coveredUntil = e.valueOffset + e.valueLength;
  }
  if (hits.length === 0) return { text, masked: [] };

  // Index entries are in document order, so build the result left to right
  let out = "";
  let last = 0;
  const masked = [];
  for (const e of hits) {
    out += text.slice(last, e.valueOffset);
    masked.push({ path: e.path, key: e.key, offset: out.length, length: replacement.length });
    out += replacement;
    last = e.valueOffset + e.valueLength;
  }
  out += text.slice(last);

  const starts = lineStarts(out);
  return { text: out, masked: masked.map((m) => ({ ...m, ...positionAt(starts, m.offset) })) };
}

/** Build the masked text and the list of masks from non-overlapping hits ({ offset, length, path, key }). */
function applyMasks(text, hits, replacement) {
  if (hits.length === 0) return { text, masked: [] };
  hits.sort((a, b) => a.offset - b.offset);
  let out = "";
  let last = 0;
  const masked = [];
  for (const h of hits) {
    out += text.slice(last, h.offset);
    masked.push({ path: h.path, key: h.key, offset: out.length, length: replacement.length });
    out += replacement;
    last = h.offset + h.length;
  }
  out += text.slice(last);
  const starts = lineStarts(out);
  return { text: out, masked: masked.map((m) => ({ ...m, ...positionAt(starts, m.offset) })) };
}

/**
 * Mask secrets in XML. Masked are:
 *  - the text of an element named like a secret: <password>…</password>, <wsse:Password>…
 *    (an element with child elements is searched inside instead);
 *  - the value of an attribute named like a secret: apiKey="…";
 *  - name/value pairs as in .NET and Java config files:
 *    <add key="ApiSecret" value="…"/>, <entry key="password">…</entry>.
 *
 * Prefixes are ignored when matching names. Everything else is kept as written.
 *
 * @param {string} text well-formed XML
 * @param {{ extraKeys?: string[] }} [options]
 * @returns {{ text: string, masked: { path, key, offset, length, line, column }[] }}
 * @throws {Error} if the text is not well-formed XML
 */
export function maskXmlSecrets(text, { extraKeys = [] } = {}) {
  const analysis = analyzeXml(text);
  if (analysis.status !== "valid") {
    const first = analysis.errors[0];
    throw new Error(first ? `${first.message} (line ${first.line}, column ${first.column})` : "Nothing to mask.");
  }

  const hits = [];
  const isMasked = (s) => s.trim() === MASK;

  const visit = (el) => {
    const keyAttr = el.attributes.find(
      (a) => ["key", "name"].includes(localName(a.name).toLowerCase()) && isSecretKey(a.value, extraKeys),
    );
    const valueAttr = keyAttr && el.attributes.find((a) => localName(a.name).toLowerCase() === "value");

    for (const a of el.attributes) {
      const secret = isSecretKey(localName(a.name), extraKeys) || a === valueAttr;
      if (!secret || a.valueLength === 0 || isMasked(a.value)) continue;
      hits.push({ offset: a.valueOffset, length: a.valueLength, path: a.path, key: a === valueAttr ? keyAttr.value : a.name });
    }

    const content = textContent(text, el);
    if (content !== null) {
      const secret = isSecretKey(localName(el.name), extraKeys) || (keyAttr && !valueAttr);
      if (secret && content.trim() && !isMasked(content)) {
        hits.push({
          offset: el.openEnd,
          length: el.closeOffset - el.openEnd,
          path: el.path,
          key: keyAttr && !isSecretKey(localName(el.name), extraKeys) ? keyAttr.value : el.name,
        });
      }
      return;
    }
    for (const c of el.children) if (c.type === "element") visit(c);
  };
  visit(rootElement(analysis.tree));

  return applyMasks(text, hits, MASK);
}

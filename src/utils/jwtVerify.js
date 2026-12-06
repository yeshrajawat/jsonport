/**
 * JWT signature verification (and HMAC signing for the sample token),
 * using the browser's WebCrypto API. Nothing leaves the page.
 *
 * Supported `alg` values:
 *   HS256/384/512  shared secret (text or base64)
 *   RS256/384/512  RSA public key            (PEM "PUBLIC KEY" or JWK)
 *   PS256/384/512  RSA-PSS public key        (PEM "PUBLIC KEY" or JWK)
 *   ES256/384/512  EC public key P-256/384/521 (PEM "PUBLIC KEY" or JWK)
 *   EdDSA          Ed25519 public key        (PEM "PUBLIC KEY" or JWK; needs browser support)
 */

import { base64UrlToBytes, bytesToBase64Url } from "./jwtDecoder";

const HASH = { 256: "SHA-256", 384: "SHA-384", 512: "SHA-512" };
const EC_CURVE = { 256: "P-256", 384: "P-384", 512: "P-521" };

/**
 * Describe what kind of key an algorithm needs.
 * @returns {"secret" | "public-key" | "none" | "unsupported"}
 */
export function keyKindFor(alg) {
  if (typeof alg !== "string") return "unsupported";
  if (/^HS(256|384|512)$/.test(alg)) return "secret";
  if (/^(RS|PS|ES)(256|384|512)$/.test(alg) || alg === "EdDSA") return "public-key";
  if (alg.toLowerCase() === "none") return "none";
  return "unsupported";
}

/** WebCrypto algorithm parameters for importKey and verify. */
function cryptoParams(alg) {
  const bits = alg.slice(2);
  switch (alg.slice(0, 2)) {
    case "HS":
      return { importAlg: { name: "HMAC", hash: HASH[bits] }, verifyAlg: { name: "HMAC" } };
    case "RS":
      return {
        importAlg: { name: "RSASSA-PKCS1-v1_5", hash: HASH[bits] },
        verifyAlg: { name: "RSASSA-PKCS1-v1_5" },
      };
    case "PS":
      return {
        importAlg: { name: "RSA-PSS", hash: HASH[bits] },
        verifyAlg: { name: "RSA-PSS", saltLength: Number(bits) / 8 },
      };
    case "ES":
      return {
        importAlg: { name: "ECDSA", namedCurve: EC_CURVE[bits] },
        verifyAlg: { name: "ECDSA", hash: HASH[bits] },
      };
    default: // EdDSA
      return { importAlg: { name: "Ed25519" }, verifyAlg: { name: "Ed25519" } };
  }
}

/** Bytes of a secret typed as text, or decoded from base64 / base64url. */
export function secretToBytes(secret, isBase64 = false) {
  if (!isBase64) return new TextEncoder().encode(secret);
  const cleaned = secret.trim().replace(/\s+/g, "").replace(/=+$/, "");
  return base64UrlToBytes(cleaned.replace(/\+/g, "-").replace(/\//g, "_"));
}

/**
 * Parse a public key given as a PEM block or a JWK (JSON object or a JWKS
 * `{ "keys": [...] }`, in which case `kid` picks the key).
 * @returns {{ format: "spki" | "jwk", data: ArrayBuffer | object }}
 */
export function parsePublicKey(text, kid) {
  const input = (text || "").trim();
  if (!input) throw new Error("Paste the public key to verify the signature.");

  if (input.startsWith("{")) {
    let json;
    try {
      json = JSON.parse(input);
    } catch {
      throw new Error("The key looks like JSON but does not parse.");
    }
    if (Array.isArray(json.keys)) {
      const key = json.keys.find((k) => k.kid === kid) ?? (json.keys.length === 1 ? json.keys[0] : null);
      if (!key) throw new Error(`No key with kid "${kid}" in this key set.`);
      json = key;
    }
    if (json.d) throw new Error("This JWK contains a private key. Paste the public key only.");
    // WebCrypto is strict about these hints; the algorithm comes from the token instead
    const jwk = { ...json };
    delete jwk.alg;
    delete jwk.use;
    delete jwk.key_ops;
    return { format: "jwk", data: jwk };
  }

  const pem = input.match(/-----BEGIN ([A-Z ]+)-----([\s\S]+?)-----END \1-----/);
  if (!pem) throw new Error("Key must be a PEM block (-----BEGIN PUBLIC KEY-----) or a JWK.");
  const label = pem[1];
  if (label === "CERTIFICATE") {
    throw new Error("Certificates aren't supported yet. Paste the public key (-----BEGIN PUBLIC KEY-----).");
  }
  if (label === "RSA PUBLIC KEY") {
    throw new Error(
      'PKCS#1 "RSA PUBLIC KEY" isn\'t supported by browsers. Convert it to "PUBLIC KEY" (SPKI), e.g. `openssl rsa -RSAPublicKey_in -pubout`.',
    );
  }
  if (label.includes("PRIVATE")) throw new Error("This is a private key. Paste the public key only.");
  if (label !== "PUBLIC KEY") throw new Error(`Unsupported PEM type "${label}".`);

  const b64 = pem[2].replace(/\s+/g, "");
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return { format: "spki", data: bytes.buffer };
}

/**
 * Verify a JWT signature.
 *
 * @param {object} args
 * @param {string[]} args.parts       - the 3 dot-separated segments as in the token
 * @param {string}   args.alg         - `alg` from the header
 * @param {string}   [args.kid]       - `kid` from the header (to pick a key from a JWKS)
 * @param {string}   [args.secret]    - for HS256/384/512
 * @param {boolean}  [args.secretIsBase64]
 * @param {string}   [args.publicKey] - for RS, PS, ES and EdDSA algorithms
 * @returns {Promise<{ status: "verified" | "invalid" | "needs-key" | "unsigned" | "error", message: string }>}
 */
export async function verifyJwt({ parts, alg, kid, secret = "", secretIsBase64 = false, publicKey = "" }) {
  const kind = keyKindFor(alg);
  if (kind === "none") {
    return { status: "unsigned", message: 'This token is not signed (alg "none"). Anyone could have made it.' };
  }
  if (kind === "unsupported") {
    return { status: "error", message: `Algorithm "${alg}" is not supported for verification.` };
  }
  if (!parts || parts.length !== 3 || !parts[2]) {
    return { status: "invalid", message: "The token has no signature." };
  }
  if (kind === "secret" && !secret) {
    return { status: "needs-key", message: "Enter the secret to verify the signature." };
  }
  if (kind === "public-key" && !publicKey.trim()) {
    return { status: "needs-key", message: "Paste the public key to verify the signature." };
  }

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    return { status: "error", message: "This browser can't verify signatures (WebCrypto needs HTTPS or localhost)." };
  }

  try {
    const { importAlg, verifyAlg } = cryptoParams(alg);
    let key;
    if (kind === "secret") {
      key = await subtle.importKey("raw", secretToBytes(secret, secretIsBase64), importAlg, false, ["verify"]);
    } else {
      const { format, data } = parsePublicKey(publicKey, kid);
      key = await subtle.importKey(format, data, importAlg, false, ["verify"]);
    }
    const signature = base64UrlToBytes(parts[2]);
    const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const ok = await subtle.verify(verifyAlg, key, signature, signingInput);
    return ok
      ? { status: "verified", message: "Signature verified." }
      : { status: "invalid", message: "Invalid signature: the token was not signed with this key, or it was changed." };
  } catch (e) {
    const msg = e?.message || String(e);
    if (alg === "EdDSA" && /Ed25519|not supported|Unrecognized/i.test(msg)) {
      return { status: "error", message: "This browser doesn't support Ed25519 verification." };
    }
    return { status: "error", message: `Could not verify: ${msg}` };
  }
}

/**
 * Create an HMAC-signed JWT (used to build a fresh, verifiable sample token).
 * @param {object} header  - must contain an HS256/384/512 `alg`
 * @param {object} payload
 * @param {string} secret  - plain-text secret
 */
export async function signHmacJwt(header, payload, secret) {
  const bits = header.alg.slice(2);
  const input = `${bytesToBase64Url(JSON.stringify(header))}.${bytesToBase64Url(JSON.stringify(payload))}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: HASH[bits] },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(input));
  return `${input}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

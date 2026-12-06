/**
 * Base64 encoding/decoding for the Base64 tool.
 *
 * - Text or raw bytes in, standard or URL-safe Base64 out (optionally wrapped
 *   at 76 characters, MIME style, or as a data: URI).
 * - Decoding accepts both alphabets, missing padding, whitespace/line breaks
 *   and `data:...;base64,` prefixes, and reports what it cleaned up.
 * - Decoded bytes are classified as text or binary; common file types are
 *   recognised from their first bytes.
 */

/* ---------- Bytes <-> text ---------- */

/**
 * Text → bytes.
 * @param {"utf-8" | "latin1"} charset
 * @throws {Error} for Latin-1 when a character is above U+00FF
 */
export function textToBytes(text, charset = "utf-8") {
  if (charset === "utf-8") return new TextEncoder().encode(text);
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 0xff) {
      const ch = String.fromCodePoint(text.codePointAt(i));
      throw new Error(
        `"${ch}" (character ${i + 1}) can't be encoded as Latin-1, which only covers characters up to ÿ. Use UTF-8 instead.`,
      );
    }
    out[i] = code;
  }
  return out;
}

// Control characters that don't appear in normal text (keeps \t \n \v \f \r)
// eslint-disable-next-line no-control-regex
const BINARY_CONTROL = /[\u0000-\u0008\u000E-\u001F\u007F]/;

/**
 * Bytes → text, or a verdict that the bytes are binary.
 * UTF-8 is decoded strictly: invalid sequences mean "binary", never "�".
 *
 * @returns {{ isText: boolean, text: string }}
 */
export function bytesToText(bytes, charset = "utf-8") {
  let text;
  if (charset === "utf-8") {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return { isText: false, text: "" };
    }
  } else {
    text = binaryString(bytes);
  }
  return BINARY_CONTROL.test(text) ? { isText: false, text: "" } : { isText: true, text };
}

/** Bytes as a "binary string" (one char per byte), built in chunks to stay fast. */
function binaryString(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return out;
}

/* ---------- Encoding ---------- */

/**
 * Bytes → Base64.
 * @param {Uint8Array} bytes
 * @param {{ variant?: "standard" | "url", wrap?: boolean }} [options]
 *        url: `-`/`_` alphabet without padding; wrap: break lines every 76 chars (MIME)
 */
export function encodeBytes(bytes, { variant = "standard", wrap = false } = {}) {
  let b64 = btoa(binaryString(bytes));
  if (variant === "url") b64 = b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  if (wrap) b64 = b64.replace(/(.{76})(?=.)/g, "$1\n");
  return b64;
}

/** Text → Base64 (see textToBytes for charset handling). */
export function encodeText(text, { charset = "utf-8", ...options } = {}) {
  return encodeBytes(textToBytes(text, charset), options);
}

/** Bytes → `data:<mime>;base64,<standard base64>` */
export function toDataUri(bytes, mime = "application/octet-stream") {
  return `data:${mime};base64,${encodeBytes(bytes)}`;
}

/* ---------- Decoding ---------- */

/**
 * Clean up and decode Base64 input.
 *
 * @returns {{
 *   bytes: Uint8Array,
 *   alphabet: "standard" | "url" | "either",  // "either" when no + / - _ appear
 *   dataUriMime: string | null,              // MIME type from a data: prefix
 *   notes: string[],                         // what was cleaned up
 * }}
 * @throws {Error} with a message that says what's wrong and where
 */
export function decodeBase64Input(input) {
  const notes = [];
  let s = (input || "").trim();
  let dataUriMime = null;

  const dataUri = s.match(/^data:([^,;]*)((?:;[^,;]*)*),/i);
  if (dataUri) {
    if (!/;base64/i.test(dataUri[2])) {
      throw new Error("This data: URI isn't Base64-encoded (it has no ;base64 marker).");
    }
    dataUriMime = dataUri[1] || "text/plain";
    s = s.slice(dataUri[0].length);
    notes.push(`Removed the data: URI prefix (${dataUriMime}).`);
  }

  if (/\s/.test(s)) {
    s = s.replace(/\s+/g, "");
    notes.push("Removed spaces and line breaks.");
  }

  const bad = s.search(/[^A-Za-z0-9+/\-_=]/);
  if (bad !== -1) {
    throw new Error(`"${s[bad]}" at position ${bad + 1} is not a Base64 character.`);
  }

  const body = s.replace(/=+$/, "");
  if (body.includes("=")) {
    throw new Error(`"=" can only appear at the end (found at position ${body.indexOf("=") + 1}).`);
  }

  const hasStd = /[+/]/.test(body);
  const hasUrl = /[-_]/.test(body);
  if (hasStd && hasUrl) {
    throw new Error("The input mixes the standard (+ /) and URL-safe (- _) alphabets.");
  }
  const alphabet = hasUrl ? "url" : hasStd ? "standard" : "either";
  if (alphabet === "url") notes.push("URL-safe alphabet (- _) detected.");

  if (body.length % 4 === 1) {
    throw new Error("The length is invalid: one character too many, or some characters are missing.");
  }
  const padded = body.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (body.length % 4)) % 4);
  if (body.length % 4 !== 0 && !s.endsWith("=")) notes.push("Added missing = padding.");

  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { bytes, alphabet, dataUriMime, notes };
}

/* ---------- File type detection ---------- */

const SIGNATURES = [
  { mime: "image/png", ext: "png", label: "PNG image", bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: "image/jpeg", ext: "jpg", label: "JPEG image", bytes: [0xff, 0xd8, 0xff] },
  { mime: "image/gif", ext: "gif", label: "GIF image", bytes: [0x47, 0x49, 0x46, 0x38] },
  { mime: "image/bmp", ext: "bmp", label: "BMP image", bytes: [0x42, 0x4d] },
  { mime: "image/x-icon", ext: "ico", label: "Icon", bytes: [0x00, 0x00, 0x01, 0x00] },
  { mime: "application/pdf", ext: "pdf", label: "PDF document", bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { mime: "application/zip", ext: "zip", label: "ZIP archive (also .docx, .xlsx, .jar)", bytes: [0x50, 0x4b, 0x03, 0x04] },
  { mime: "application/gzip", ext: "gz", label: "Gzip archive", bytes: [0x1f, 0x8b] },
  { mime: "application/wasm", ext: "wasm", label: "WebAssembly module", bytes: [0x00, 0x61, 0x73, 0x6d] },
  { mime: "audio/mpeg", ext: "mp3", label: "MP3 audio", bytes: [0x49, 0x44, 0x33] },
];

const startsWith = (bytes, sig, at = 0) => sig.every((b, i) => bytes[at + i] === b);

/**
 * Recognise common file types from their first bytes.
 * @returns {{ mime: string, ext: string, label: string } | null}
 */
export function detectFileType(bytes) {
  for (const sig of SIGNATURES) {
    if (startsWith(bytes, sig.bytes)) return { mime: sig.mime, ext: sig.ext, label: sig.label };
  }
  // RIFF....WEBP
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
    return { mime: "image/webp", ext: "webp", label: "WebP image" };
  }
  // ....ftyp (MP4 / MOV / HEIC family)
  if (startsWith(bytes, [0x66, 0x74, 0x79, 0x70], 4)) {
    return { mime: "video/mp4", ext: "mp4", label: "MP4 / QuickTime media" };
  }
  return null;
}

/** Text content that is an SVG image. */
export function isSvgText(text) {
  return /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(text);
}

/* ---------- Hex dump ---------- */

/**
 * Classic hex dump of the first `max` bytes:
 * `00000000  89 50 4e 47 0d 0a 1a 0a  00 00 00 0d 49 48 44 52  |.PNG........IHDR|`
 */
export function hexDump(bytes, max = 256) {
  const lines = [];
  const n = Math.min(bytes.length, max);
  for (let off = 0; off < n; off += 16) {
    const row = bytes.subarray(off, Math.min(off + 16, n));
    const hex = Array.from(row, (b) => b.toString(16).padStart(2, "0"));
    const left = hex.slice(0, 8).join(" ").padEnd(23);
    const right = hex.slice(8).join(" ").padEnd(23);
    const ascii = Array.from(row, (b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : ".")).join("");
    lines.push(`${off.toString(16).padStart(8, "0")}  ${left}  ${right}  |${ascii}|`);
  }
  return lines.join("\n");
}

/* ---------- Sizes ---------- */

/** 1234 → "1.21 KB" */
export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

/** UTF-8 byte length of a string. */
export const utf8Length = (text) => new TextEncoder().encode(text).length;

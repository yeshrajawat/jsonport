/**
 * String ⇄ JSON conversion.
 *
 * "String → JSON" takes JSON that was stored or logged as a string (quoted,
 * escaped without quotes, single-quoted, or escaped several times) and
 * extracts the JSON inside. "JSON → String" does the reverse and produces a
 * string literal ready to paste into code or a string field.
 *
 * Formatting goes through jsonTools, so numbers and strings are kept exactly
 * as written (12345678901234567890 and 1.10 survive).
 */

import { analyzeJson, printJson, minifyJson } from "./jsonTools";

const MAX_LEVELS = 10;
const isContainer = (a) => a.status === "valid" && (a.tree.type === "object" || a.tree.type === "array");
const where = (e) => (e ? `Line ${e.line}, column ${e.column}: ${e.message}` : "Invalid JSON");

/** One level of unwrapping, or null if `text` isn't a string in any form we know. */
function unwrapOnce(text) {
  const t = text.trim();
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) {
    try {
      const v = JSON.parse(t);
      if (typeof v === "string") return { text: v, how: "quoted" };
    } catch {
      /* not a valid string literal; try the other forms */
    }
  }
  if (t.length >= 2 && t.startsWith("'") && t.endsWith("'")) {
    // Single-quoted (shell, Python, SQL): inner double quotes are raw, \' is a quote
    return { text: t.slice(1, -1).replace(/\\'/g, "'"), how: "single" };
  }
  if (/\\["\\/bfnrtu]/.test(t)) {
    try {
      const v = JSON.parse(`"${t}"`);
      if (typeof v === "string") return { text: v, how: "escaped" };
    } catch {
      /* raw quotes or bad escapes: not an escaped string */
    }
  }
  return null;
}

/**
 * Extract JSON from a string.
 * @param {string} input
 * @param {{ indent?: number | "\t" }} [options]
 * @returns {null | {
 *   kind: "json" | "already-json" | "text" | "invalid",
 *   output: string,      // formatted JSON, the unescaped text, or the extracted (invalid) text
 *   levels: number,      // how many layers of string were removed
 *   notes: string[],
 *   error?: string,      // for "invalid": what's wrong and where (in `output`)
 * }}
 */
export function stringToJson(input, { indent = 2 } = {}) {
  const s = input.trim();
  if (!s) return null;
  const notes = [];

  // Pasted JSON that isn't a string at all
  if (!/^["']/.test(s)) {
    const a = analyzeJson(s);
    if (a.status === "valid") {
      return { kind: "already-json", output: printJson(s, { indent }), levels: 0, notes };
    }
  }

  let current = s;
  let levels = 0;
  const forms = new Set();
  while (levels < MAX_LEVELS) {
    const step = unwrapOnce(current);
    if (!step) break;
    current = step.text;
    forms.add(step.how);
    levels++;
    if (isContainer(analyzeJson(current))) break;
  }

  if (forms.has("single")) notes.push("Removed the outer single quotes.");
  if (forms.has("escaped")) notes.push('Read the escapes (like \\") even though the outer quotes were missing.');
  if (levels > 1) notes.push(`Unwrapped ${levels} levels of escaping: the JSON had been turned into a string more than once.`);

  if (levels === 0) {
    const a = analyzeJson(s);
    return {
      kind: "invalid",
      output: "",
      levels,
      notes,
      error: `This is neither a JSON string nor JSON. ${where(a.errors[0])}`,
    };
  }

  const a = analyzeJson(current);
  if (isContainer(a)) {
    return { kind: "json", output: printJson(current, { indent }), levels, notes };
  }
  if (/^\s*[[{]/.test(current)) {
    return {
      kind: "invalid",
      output: current,
      levels,
      notes,
      error: `The text inside the string looks like JSON but isn't valid. ${where(a.errors[0])} (in the extracted text shown).`,
    };
  }
  notes.push("The string holds plain text, not JSON, so the unescaped text is shown.");
  return { kind: "text", output: current, levels, notes };
}

/**
 * Turn JSON into a string literal.
 * @param {string} input JSON text
 * @param {{ minify?: boolean, quotes?: boolean, asciiOnly?: boolean, indent?: number | "\t" }} [options]
 *   minify: put the JSON on one line first (otherwise line breaks become \n)
 *   quotes: include the outer double quotes
 *   asciiOnly: write non-ASCII characters as \uXXXX
 * @returns {{ text: string, notes: string[] }}
 * @throws {Error} with line and column when the input isn't valid JSON
 */
export function jsonToString(input, { minify = true, quotes = true, asciiOnly = false, indent = 2 } = {}) {
  const a = analyzeJson(input);
  if (a.status !== "valid") throw new Error(where(a.errors[0]));
  const json = minify ? minifyJson(input) : printJson(input, { indent });
  let text = JSON.stringify(json);
  if (asciiOnly) {
    text = text.replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  }
  if (!quotes) text = text.slice(1, -1);
  return { text, notes: [] };
}

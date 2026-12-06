/**
 * Core JSON tooling for the Explore page: validation, statistics, a search
 * index, lossless formatting / minifying, and repair.
 *
 * Everything works on the original text through a syntax tree (jsonc-parser)
 * instead of JSON.parse → JSON.stringify, so formatting never changes data:
 * big numbers keep every digit, `1.10` stays `1.10`, key order and duplicate
 * keys are preserved exactly as written.
 */

import { parseTree, printParseErrorCode } from "jsonc-parser";
import { jsonrepair } from "jsonrepair";
import { diffChars } from "diff";

/* ---------- Positions ---------- */

/** Offsets at which each line starts (line 1 starts at 0). */
export function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (ch === 10) starts.push(i + 1);
    else if (ch === 13) {
      if (text.charCodeAt(i + 1) === 10) i++;
      starts.push(i + 1);
    }
  }
  return starts;
}

/** 1-based line and column of `offset`, using a precomputed `lineStarts` array. */
export function positionAt(starts, offset) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: offset - starts[lo] + 1 };
}

/* ---------- Paths ---------- */

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/**
 * Build a readable path from segments: strings are keys, numbers are array
 * indexes. `["users", 0, "email"]` → `users[0].email`; keys that are not plain
 * identifiers are quoted: `["a.b"]`, `["first name"]`.
 */
export function formatPath(segments) {
  let out = "";
  for (const seg of segments) {
    if (typeof seg === "number") out += `[${seg}]`;
    else if (IDENTIFIER.test(seg)) out += out ? `.${seg}` : seg;
    else out += `[${JSON.stringify(seg)}]`;
  }
  return out;
}

/* ---------- Parsing & analysis ---------- */

const ERROR_MESSAGES = {
  InvalidSymbol: "Unexpected character",
  InvalidNumberFormat: "Invalid number",
  PropertyNameExpected: "Expected a property name in double quotes",
  ValueExpected: "Expected a value",
  ColonExpected: "Expected a colon after the property name",
  CommaExpected: "Expected a comma",
  CloseBraceExpected: "Missing closing }",
  CloseBracketExpected: "Missing closing ]",
  EndOfFileExpected: "Unexpected content after the end of the JSON",
  InvalidCommentToken: "Comments are not allowed in JSON",
  UnexpectedEndOfComment: "Unterminated comment",
  UnexpectedEndOfString: "Unterminated string",
  UnexpectedEndOfNumber: "Unterminated number",
  InvalidUnicode: "Invalid \\u escape",
  InvalidEscapeCharacter: "Invalid escape character",
  InvalidCharacter: "Invalid character in string (control characters must be escaped)",
};

const PARSE_OPTIONS = { disallowComments: true, allowTrailingComma: false, allowEmptyContent: false };

/** Raw source text of a node. */
const raw = (text, node) => text.substr(node.offset, node.length);

/**
 * Parse and analyse JSON text.
 *
 * @returns {{
 *   status: "empty" | "valid" | "invalid",
 *   errors: { message: string, offset: number, length: number, line: number, column: number }[],
 *   duplicates: { key: string, path: string, offset: number, length: number, line: number, column: number }[],
 *   stats: { bytes: number, lines: number, objects: number, arrays: number, keys: number, values: number, depth: number } | null,
 *   tree: object | null,   // jsonc-parser root node (valid input only)
 *   index: IndexEntry[],   // one entry per property and array element (valid input only)
 *   lineStarts: number[],
 * }}
 *
 * IndexEntry: { path, segments, key, keyOffset, keyLength, kind, valueOffset,
 *               valueLength, preview, keyLower, valueLower }
 */
export function analyzeJson(text) {
  const starts = lineStarts(text);
  const bytes = new TextEncoder().encode(text).length;
  const lines = starts.length;
  const base = { errors: [], duplicates: [], stats: null, tree: null, index: [], lineStarts: starts };

  if (!text.trim()) return { ...base, status: "empty", stats: { ...emptyStats(), bytes, lines } };

  const parseErrors = [];
  const tree = parseTree(text, parseErrors, PARSE_OPTIONS);

  const errors = parseErrors.map((e) => ({
    message: ERROR_MESSAGES[printParseErrorCode(e.error)] ?? printParseErrorCode(e.error),
    offset: e.offset,
    length: e.length,
    ...positionAt(starts, e.offset),
  }));

  // Safety net: anything the browser's own parser rejects is invalid too
  if (errors.length === 0) {
    try {
      JSON.parse(text);
    } catch (e) {
      errors.push({ message: e.message, offset: 0, length: 1, line: 1, column: 1 });
    }
  }

  if (errors.length > 0 || !tree) return { ...base, status: "invalid", errors };

  const stats = { ...emptyStats(), bytes, lines };
  const index = [];
  const duplicates = [];

  const visit = (node, segments, depth) => {
    if (node.type === "object") {
      stats.objects++;
      stats.depth = Math.max(stats.depth, depth);
      const seen = new Set();
      for (const prop of node.children ?? []) {
        const [keyNode, valueNode] = prop.children;
        const key = keyNode.value;
        stats.keys++;
        const childSegments = [...segments, key];
        if (seen.has(key)) {
          duplicates.push({
            key,
            path: formatPath(childSegments),
            offset: keyNode.offset,
            length: keyNode.length,
            ...positionAt(starts, keyNode.offset),
          });
        }
        seen.add(key);
        index.push(entry(text, childSegments, keyNode, valueNode));
        visit(valueNode, childSegments, depth + 1);
      }
    } else if (node.type === "array") {
      stats.arrays++;
      stats.depth = Math.max(stats.depth, depth);
      (node.children ?? []).forEach((item, i) => {
        const childSegments = [...segments, i];
        index.push(entry(text, childSegments, null, item));
        visit(item, childSegments, depth + 1);
      });
    } else {
      stats.values++;
    }
  };
  visit(tree, [], 1);

  return { ...base, status: "valid", tree, index, duplicates, stats };
}

function emptyStats() {
  return { bytes: 0, lines: 0, objects: 0, arrays: 0, keys: 0, values: 0, depth: 0 };
}

/** Short text for a value: the raw literal for scalars, `{n}` / `[n]` for containers. */
export function previewOf(text, node, max = 120) {
  if (node.type === "object") return `{${node.children?.length ?? 0}}`;
  if (node.type === "array") return `[${node.children?.length ?? 0}]`;
  const r = raw(text, node);
  return r.length > max ? `${r.slice(0, max)}…` : r;
}

function entry(text, segments, keyNode, valueNode) {
  const isContainer = valueNode.type === "object" || valueNode.type === "array";
  return {
    path: formatPath(segments),
    segments,
    key: keyNode ? keyNode.value : null,
    keyOffset: keyNode ? keyNode.offset : null,
    keyLength: keyNode ? keyNode.length : null,
    kind: valueNode.type,
    valueOffset: valueNode.offset,
    valueLength: valueNode.length,
    preview: previewOf(text, valueNode),
    keyLower: keyNode ? String(keyNode.value).toLowerCase() : "",
    // Strings are matched on their decoded content, numbers on their exact digits
    valueLower: isContainer
      ? ""
      : valueNode.type === "string"
        ? String(valueNode.value).toLowerCase()
        : raw(text, valueNode).toLowerCase(),
  };
}

/* ---------- Search ---------- */

/**
 * Search the index for `term` (case-insensitive) in key names and scalar
 * values. If the term looks like a path (contains `.` or `[`), paths are
 * matched too.
 *
 * @returns {{ matches: { entry, on: "key" | "value" | "path" }[], total: number }}
 */
export function searchIndex(index, term, limit = 500) {
  const t = (term || "").trim().toLowerCase();
  if (!t) return { matches: [], total: 0 };
  const matchPath = /[.[]/.test(t);
  const matches = [];
  let total = 0;
  for (const e of index) {
    const on = e.keyLower.includes(t)
      ? "key"
      : e.valueLower.includes(t)
        ? "value"
        : matchPath && e.path.toLowerCase().includes(t)
          ? "path"
          : null;
    if (!on) continue;
    total++;
    if (matches.length < limit) matches.push({ entry: e, on });
  }
  return { matches, total };
}

/* ---------- Formatting ---------- */

/**
 * Re-print valid JSON from its syntax tree, reusing the original text of
 * every key and scalar so nothing about the data changes.
 *
 * @param {string} text
 * @param {{ indent?: number | "\t" | "", sortKeys?: boolean }} [options]
 *        indent: 2, 4, "\t", or "" / 0 for minified output
 * @throws {Error} if the text is not valid JSON
 */
export function printJson(text, { indent = 2, sortKeys = false } = {}) {
  const analysis = analyzeJson(text);
  if (analysis.status !== "valid") {
    const first = analysis.errors[0];
    throw new Error(
      first ? `${first.message} (line ${first.line}, column ${first.column})` : "Nothing to format.",
    );
  }
  const unit = indent === "\t" ? "\t" : " ".repeat(Number(indent) || 0);
  const minify = unit === "";

  const print = (node, level) => {
    if (node.type !== "object" && node.type !== "array") return raw(text, node);

    let items = node.children ?? [];
    if (items.length === 0) return node.type === "object" ? "{}" : "[]";
    if (node.type === "object" && sortKeys) {
      items = [...items].sort((a, b) => {
        const ka = a.children[0].value;
        const kb = b.children[0].value;
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      });
    }

    const parts = items.map((item) =>
      node.type === "object"
        ? `${raw(text, item.children[0])}:${minify ? "" : " "}${print(item.children[1], level + 1)}`
        : print(item, level + 1),
    );
    const [open, close] = node.type === "object" ? ["{", "}"] : ["[", "]"];
    if (minify) return `${open}${parts.join(",")}${close}`;
    const inner = unit.repeat(level + 1);
    return `${open}\n${inner}${parts.join(`,\n${inner}`)}\n${unit.repeat(level)}${close}`;
  };

  return print(analysis.tree, 0);
}

export const formatJson = (text, options = {}) => printJson(text, { indent: 2, ...options });
export const minifyJson = (text) => printJson(text, { indent: "" });

/* ---------- Repair ---------- */

/**
 * Repair broken JSON (missing quotes/commas/brackets, trailing commas,
 * comments, single quotes, …) with jsonrepair and describe every change.
 *
 * Positions refer to the REPAIRED text, which is what the editor shows next.
 *
 * @returns {{ text: string, changes: { type: "added" | "removed" | "replaced",
 *             text?: string, before?: string, after?: string,
 *             offset: number, length: number, line: number, column: number }[] }}
 * @throws {Error} if the text can't be repaired
 */
export function repairJson(text) {
  const repaired = jsonrepair(text);
  const starts = lineStarts(repaired);
  const changes = [];
  let pointer = 0; // offset in the repaired text
  let pendingRemoved = null;

  const flushRemoved = () => {
    if (pendingRemoved !== null) {
      changes.push({ type: "removed", text: pendingRemoved, offset: pointer, length: 0 });
      pendingRemoved = null;
    }
  };

  for (const part of diffChars(text, repaired)) {
    if (part.removed) {
      flushRemoved();
      pendingRemoved = part.value;
    } else if (part.added) {
      changes.push(
        pendingRemoved !== null
          ? { type: "replaced", before: pendingRemoved, after: part.value, offset: pointer, length: part.value.length }
          : { type: "added", text: part.value, offset: pointer, length: part.value.length },
      );
      pendingRemoved = null;
      pointer += part.value.length;
    } else {
      flushRemoved();
      pointer += part.value.length;
    }
  }
  flushRemoved();

  const meaningful = changes
    .filter((c) => [c.text, c.before, c.after].some((s) => s && s.trim()))
    .map((c) => ({ ...c, ...positionAt(starts, c.offset) }));

  return { text: repaired, changes: meaningful };
}

/* ---------- Tree flattening (for the Tree view) ---------- */

/**
 * Turn the syntax tree into the list of visible rows for a tree view.
 * `expanded` is a Set of path strings ("" for the root) that are open.
 *
 * @returns {{ id, depth, key, index, kind, preview, count, expandable, expanded, offset, length, keyOffset, path }[]}
 */
export function flattenTree(text, tree, expanded) {
  const rows = [];
  if (!tree) return rows;

  const walk = (node, segments, label, depth, keyNode) => {
    const id = formatPath(segments);
    const expandable = (node.type === "object" || node.type === "array") && (node.children?.length ?? 0) > 0;
    const isOpen = expandable && expanded.has(id);
    rows.push({
      id,
      path: id,
      depth,
      key: label.key,
      index: label.index,
      kind: node.type,
      preview: previewOf(text, node),
      count: node.children?.length ?? 0,
      expandable,
      expanded: isOpen,
      offset: node.offset,
      length: node.length,
      keyOffset: keyNode ? keyNode.offset : null,
    });
    if (!isOpen) return;
    if (node.type === "object") {
      for (const prop of node.children) {
        const [k, v] = prop.children;
        walk(v, [...segments, k.value], { key: k.value }, depth + 1, k);
      }
    } else {
      node.children.forEach((item, i) => walk(item, [...segments, i], { index: i }, depth + 1, null));
    }
  };

  walk(tree, [], {}, 0, null);
  return rows;
}

/** Paths of all containers up to `maxDepth` (root = depth 0), for "expand to level N". */
export function containerPaths(tree, maxDepth = Infinity) {
  const out = new Set();
  const walk = (node, segments, depth) => {
    if (node.type !== "object" && node.type !== "array") return;
    if (depth > maxDepth) return;
    out.add(formatPath(segments));
    if (node.type === "object") {
      for (const prop of node.children ?? []) walk(prop.children[1], [...segments, prop.children[0].value], depth + 1);
    } else {
      (node.children ?? []).forEach((item, i) => walk(item, [...segments, i], depth + 1));
    }
  };
  if (tree) walk(tree, [], 0);
  return out;
}

/**
 * Structural ("JSON mode") diff for the Diff tool.
 *
 * Compares the data two JSON texts describe rather than their characters:
 * formatting and object key order are ignored, numbers are compared exactly
 * by value (`1.0` equals `1`, but `12345678901234567890` does not equal
 * `12345678901234567000`), and type changes (`"1"` → `1`) are reported.
 *
 * Works on the jsonc-parser trees from analyzeJson, so every change carries
 * the source position of both sides for highlighting.
 */

import { diffArrays } from "diff";
import { analyzeJson, formatPath, printJson } from "./jsonTools";

/* ---------- Value model ---------- */

/**
 * Turn a jsonc-parser node into a small model:
 *  scalar: { type, raw, value, offset, length }
 *  object: { type: "object", props: Map<key, { keyOffset, value }>, offset, length }
 *  array:  { type: "array", items: model[], offset, length }
 * Duplicate keys: the last one wins, like JSON.parse.
 */
function toModel(text, node) {
  const base = { type: node.type, offset: node.offset, length: node.length };
  if (node.type === "object") {
    const props = new Map();
    for (const prop of node.children ?? []) {
      const [k, v] = prop.children;
      props.delete(k.value); // keep insertion order of the last occurrence
      props.set(k.value, { keyOffset: k.offset, value: toModel(text, v) });
    }
    return { ...base, props };
  }
  if (node.type === "array") {
    return { ...base, items: (node.children ?? []).map((c) => toModel(text, c)) };
  }
  return { ...base, raw: text.substr(node.offset, node.length), value: node.value };
}

/**
 * Exact canonical form of a JSON number: `1`, `1.0`, `10e-1` and `0.1e1` are
 * all "0.1e1"; big integers keep every digit.
 */
export function normalizeNumber(raw) {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
  if (!m) return raw;
  const [, sign, int, frac = "", exp = "0"] = m;
  const all = int + frac;
  const lead = all.length - all.replace(/^0+/, "").length;
  const digits = all.slice(lead).replace(/0+$/, "");
  if (!digits) return "0";
  const exponent = int.length - lead + Number(exp);
  return `${sign}0.${digits}e${exponent}`;
}

const canonicalCache = new WeakMap();

/** A string that is equal for two models exactly when they hold the same data. */
function canonical(model) {
  if (canonicalCache.has(model)) return canonicalCache.get(model);
  let out;
  switch (model.type) {
    case "object":
      out = `{${[...model.props.keys()]
        .sort()
        .map((k) => `${JSON.stringify(k)}:${canonical(model.props.get(k).value)}`)
        .join(",")}}`;
      break;
    case "array":
      out = `[${model.items.map(canonical).join(",")}]`;
      break;
    case "number":
      out = `n${normalizeNumber(model.raw)}`;
      break;
    case "string":
      out = JSON.stringify(model.value);
      break;
    default:
      out = model.raw; // true / false / null
  }
  canonicalCache.set(model, out);
  return out;
}

const same = (a, b) => canonical(a) === canonical(b);

/* ---------- Diff ---------- */

const PREVIEW_MAX = 80;
const typeName = (m) => (m.type === "null" ? "null" : m.type);

function preview(text, model) {
  if (model.type === "object") return `{${model.props.size}}`;
  if (model.type === "array") return `[${model.items.length}]`;
  const raw = text.substr(model.offset, model.length);
  return raw.length > PREVIEW_MAX ? `${raw.slice(0, PREVIEW_MAX)}…` : raw;
}

/**
 * Compare two JSON texts.
 *
 * @param {string} leftText
 * @param {string} rightText
 * @param {{ arrays?: "smart" | "position" | "key", arrayKey?: string }} [options]
 *   smart:    align array items so insertions/deletions don't shift every later item (default)
 *   position: compare items index by index
 *   key:      pair object items by `arrayKey` (e.g. "id") and report moves;
 *             arrays where that doesn't work fall back to "smart"
 * @returns {{
 *   ok: boolean,
 *   left, right,                // analyzeJson results
 *   changes: Change[],
 *   counts: { added, removed, changed, moved },
 *   notes: string[],
 * }}
 *
 * Change: { kind: "added" | "removed" | "changed" | "moved", path, segments,
 *           left?: { offset, length, preview, type }, right?: { ... },
 *           typeChanged?: boolean, from?: number, to?: number,
 *           leftAnchor?/rightAnchor?: offset of the containing object/array on
 *           the side where an added/removed value doesn't exist }
 */
export function diffJson(leftText, rightText, { arrays = "smart", arrayKey = "id" } = {}) {
  const left = analyzeJson(leftText);
  const right = analyzeJson(rightText);
  const counts = { added: 0, removed: 0, changed: 0, moved: 0 };
  const result = { ok: false, left, right, changes: [], counts, notes: [] };
  if (left.status !== "valid" || right.status !== "valid") return result;

  const changes = result.changes;
  const notes = result.notes;
  const side = (text, model, keyOffset) => {
    const start = keyOffset ?? model.offset;
    return {
      offset: start,
      length: model.offset + model.length - start,
      valueOffset: model.offset,
      valueLength: model.length,
      preview: preview(text, model),
      type: typeName(model),
    };
  };
  const push = (kind, segments, extra) => {
    counts[kind]++;
    changes.push({ kind, segments, path: formatPath(segments) || "(root)", ...extra });
  };

  const walk = (l, r, segments, lKey, rKey) => {
    if (same(l, r)) return;

    if (l.type !== r.type || (l.type !== "object" && l.type !== "array")) {
      push("changed", segments, {
        left: side(leftText, l, lKey),
        right: side(rightText, r, rKey),
        typeChanged: l.type !== r.type,
      });
      return;
    }

    if (l.type === "object") {
      for (const [key, lp] of l.props) {
        const rp = r.props.get(key);
        if (rp) walk(lp.value, rp.value, [...segments, key], lp.keyOffset, rp.keyOffset);
        else push("removed", [...segments, key], { left: side(leftText, lp.value, lp.keyOffset), rightAnchor: r.offset });
      }
      for (const [key, rp] of r.props) {
        if (!l.props.has(key)) push("added", [...segments, key], { right: side(rightText, rp.value, rp.keyOffset), leftAnchor: l.offset });
      }
      return;
    }

    // Arrays
    if (arrays === "key" && walkByKey(l, r, segments)) return;
    if (arrays === "position") {
      const n = Math.max(l.items.length, r.items.length);
      for (let i = 0; i < n; i++) {
        if (i >= r.items.length) push("removed", [...segments, i], { left: side(leftText, l.items[i]), rightAnchor: r.offset });
        else if (i >= l.items.length) push("added", [...segments, i], { right: side(rightText, r.items[i]), leftAnchor: l.offset });
        else walk(l.items[i], r.items[i], [...segments, i]);
      }
      return;
    }
    walkAligned(l, r, segments);
  };

  /** LCS alignment: unchanged items line up, edits in between are paired positionally. */
  const walkAligned = (l, r, segments) => {
    const parts = diffArrays(l.items, r.items, { comparator: same });
    let li = 0;
    let ri = 0;
    for (let p = 0; p < parts.length; p++) {
      const part = parts[p];
      if (!part.added && !part.removed) {
        li += part.count;
        ri += part.count;
        continue;
      }
      // A removed run directly followed by an added run (or the reverse) = edits
      let removed = 0;
      let added = 0;
      if (part.removed) {
        removed = part.count;
        if (parts[p + 1]?.added) added = parts[++p].count;
      } else {
        added = part.count;
        if (parts[p + 1]?.removed) removed = parts[++p].count;
      }
      const paired = Math.min(removed, added);
      for (let k = 0; k < paired; k++) walk(l.items[li + k], r.items[ri + k], [...segments, ri + k]);
      for (let k = paired; k < removed; k++) push("removed", [...segments, li + k], { left: side(leftText, l.items[li + k]), rightAnchor: r.offset });
      for (let k = paired; k < added; k++) push("added", [...segments, ri + k], { right: side(rightText, r.items[ri + k]), leftAnchor: l.offset });
      li += removed;
      ri += added;
    }
  };

  /** Pair items by `arrayKey`. Returns false (caller falls back) if items can't be keyed. */
  const walkByKey = (l, r, segments) => {
    const keyOf = (item) => {
      if (item.type !== "object") return undefined;
      const v = item.props.get(arrayKey)?.value;
      return v && v.type !== "object" && v.type !== "array" ? canonical(v) : undefined;
    };
    const index = (items) => {
      const map = new Map();
      for (let i = 0; i < items.length; i++) {
        const k = keyOf(items[i]);
        if (k === undefined || map.has(k)) return null;
        map.set(k, i);
      }
      return map;
    };
    const lIdx = index(l.items);
    const rIdx = index(r.items);
    if (!lIdx || !rIdx) {
      // Only worth saying for lists of objects; plain values are never keyed
      if ([...l.items, ...r.items].some((item) => item.type === "object")) {
        notes.push(
          `${formatPath(segments) || "(root)"}: not every item has a unique "${arrayKey}", so items were compared by position in the list instead.`,
        );
      }
      return false;
    }

    // Items whose relative order changed = not part of the longest common order
    const commonL = [...lIdx.keys()].filter((k) => rIdx.has(k));
    const commonR = [...rIdx.keys()].filter((k) => lIdx.has(k));
    const stayed = new Set();
    for (const part of diffArrays(commonL, commonR)) if (!part.added && !part.removed) part.value.forEach((k) => stayed.add(k));

    for (const [k, li] of lIdx) {
      const ri = rIdx.get(k);
      if (ri === undefined) {
        push("removed", [...segments, li], { left: side(leftText, l.items[li]), rightAnchor: r.offset });
        continue;
      }
      if (!stayed.has(k)) {
        push("moved", [...segments, ri], {
          left: side(leftText, l.items[li]),
          right: side(rightText, r.items[ri]),
          from: li,
          to: ri,
        });
      }
      walk(l.items[li], r.items[ri], [...segments, ri]);
    }
    for (const [k, ri] of rIdx) {
      if (!lIdx.has(k)) push("added", [...segments, ri], { right: side(rightText, r.items[ri]), leftAnchor: l.offset });
    }
    return true;
  };

  const lModel = toModel(leftText, left.tree);
  const rModel = toModel(rightText, right.tree);
  walk(lModel, rModel, []);
  result.ok = true;
  result.models = { left: lModel, right: rModel };
  return result;
}

/** "+2 added · −1 removed · ~3 changed" (only non-zero parts), or "No differences". */
export function summarize(counts) {
  const parts = [];
  if (counts.added) parts.push(`+${counts.added} added`);
  if (counts.removed) parts.push(`−${counts.removed} removed`);
  if (counts.changed) parts.push(`~${counts.changed} changed`);
  if (counts.moved) parts.push(`↔${counts.moved} moved`);
  return parts.length ? parts.join(" · ") : "No differences";
}

/* ---------- JSON Patch (RFC 6902) ---------- */

const pointer = (segments) =>
  segments.map((s) => `/${String(s).replace(/~/g, "~0").replace(/\//g, "~1")}`).join("");

/**
 * Build an RFC 6902 JSON Patch that turns the left document into the right
 * one. Operations are ordered so they can be applied one after another
 * (array indexes account for earlier inserts and removals). Values are copied
 * from the right-hand text exactly, so big numbers survive.
 *
 * @returns {string} pretty-printed patch, "[]" when the documents are equal
 * @throws {Error} if either side is not valid JSON
 */
export function toJsonPatch(leftText, rightText) {
  const d = diffJson(leftText, rightText, { arrays: "smart" });
  if (!d.ok) throw new Error("Both sides must be valid JSON to build a patch.");
  const ops = [];
  const value = (m) => printJson(rightText.substr(m.offset, m.length), { indent: "" });
  const op = (name, segments, m) =>
    ops.push(`{"op":"${name}","path":${JSON.stringify(pointer(segments))}${m ? `,"value":${value(m)}` : ""}}`);

  const walk = (l, r, segments) => {
    if (same(l, r)) return;
    if (l.type !== r.type || (l.type !== "object" && l.type !== "array")) {
      op("replace", segments, r);
      return;
    }
    if (l.type === "object") {
      for (const key of l.props.keys()) if (!r.props.has(key)) op("remove", [...segments, key]);
      for (const [key, rp] of r.props) {
        const lp = l.props.get(key);
        if (lp) walk(lp.value, rp.value, [...segments, key]);
        else op("add", [...segments, key], rp.value);
      }
      return;
    }
    // Arrays: walk the alignment with a running index into the document being patched
    const parts = diffArrays(l.items, r.items, { comparator: same });
    let idx = 0;
    let li = 0;
    let ri = 0;
    for (let p = 0; p < parts.length; p++) {
      const part = parts[p];
      if (!part.added && !part.removed) {
        idx += part.count;
        li += part.count;
        ri += part.count;
        continue;
      }
      let removed = 0;
      let added = 0;
      if (part.removed) {
        removed = part.count;
        if (parts[p + 1]?.added) added = parts[++p].count;
      } else {
        added = part.count;
        if (parts[p + 1]?.removed) removed = parts[++p].count;
      }
      const paired = Math.min(removed, added);
      for (let k = 0; k < paired; k++) walk(l.items[li + k], r.items[ri + k], [...segments, idx++]);
      for (let k = paired; k < removed; k++) op("remove", [...segments, idx]);
      for (let k = paired; k < added; k++) op("add", [...segments, idx++], r.items[ri + k]);
      li += removed;
      ri += added;
    }
  };

  walk(d.models.left, d.models.right, []);
  return printJson(`[${ops.join(",")}]`, { indent: 2 });
}

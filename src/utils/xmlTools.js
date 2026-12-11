/**
 * Core XML tooling for the XML page: a well-formedness checker that keeps the
 * exact position of every node, statistics, a search index, formatting /
 * minifying, and rows for the tree view.
 *
 * Like jsonTools.js, everything works on the original text: formatting reuses
 * the source of every attribute value, text node, comment and CDATA section,
 * so the data never changes. The browser's DOMParser is not used because it
 * gives no node positions and its error messages differ between browsers.
 */

import { lineStarts, positionAt } from "./jsonTools";

/* ---------- Names, entities ---------- */

const NAME_START =
  "A-Za-z_:\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D" +
  "\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uD800-\\uDFFF\\uF900-\\uFDCF\\uFDF0-\\uFFFD";
// Surrogate halves are allowed on purpose so names may use characters outside the BMP
// eslint-disable-next-line no-misleading-character-class
const NAME_RE = new RegExp(`[${NAME_START}][${NAME_START}\\-.0-9\\u00B7\\u0300-\\u036F\\u203F-\\u2040]*`, "y");
const WS = /[ \t\r\n]/;

const PREDEFINED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** The XML name starting at `at`, or null. */
function nameAt(text, at) {
  NAME_RE.lastIndex = at;
  const m = NAME_RE.exec(text);
  return m ? m[0] : null;
}

/** `soap:Envelope` → `Envelope` */
export const localName = (name) => String(name).slice(String(name).indexOf(":") + 1);

/** Replace character and predefined entity references with the characters they stand for. */
export function decodeEntities(s) {
  if (!s.includes("&")) return s;
  return s.replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|([A-Za-z_:][\w.:-]*));/g, (all, dec, hex, name) => {
    if (dec || hex) {
      const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
      try {
        return String.fromCodePoint(code);
      } catch {
        return all;
      }
    }
    return PREDEFINED[name] ?? all;
  });
}

/* ---------- Parsing ---------- */

/**
 * Parse XML into a tree with source positions, collecting every
 * well-formedness problem found (the parser recovers and carries on).
 *
 * Nodes:
 *  document { type, children }
 *  element  { type, name, offset, length, nameOffset, nameLength, openEnd, closeOffset,
 *             selfClosing, attributes, children }
 *    openEnd: offset just after the start tag's ">"; closeOffset: start of "</name>"
 *  attribute { name, value, offset, length, nameOffset, nameLength, valueOffset, valueLength, quote }
 *    valueOffset/valueLength: the raw value inside the quotes
 *  text / cdata / comment / pi / doctype { type, offset, length }
 *
 * @returns {{ document, errors: { message, offset, length }[] }}
 */
export function parseXml(text) {
  const n = text.length;
  const errors = [];
  const err = (message, offset, length = 1) => errors.push({ message, offset, length: Math.max(0, length) });
  const doc = { type: "document", children: [], offset: 0, length: n };
  const stack = [doc];
  const top = () => stack[stack.length - 1];
  const declared = new Set();
  let sawRoot = false;
  const start = text.charCodeAt(0) === 0xfeff ? 1 : 0;

  /** Report bad `&` references in raw text that starts at `base`. */
  const checkReferences = (raw, base) => {
    let at = raw.indexOf("&");
    while (at !== -1) {
      const m = /^&(?:#(\d+)|#x([0-9a-fA-F]+)|([A-Za-z_:][\w.:-]*))?(;)?/.exec(raw.slice(at, at + 64));
      const [all, dec, hex, name, semi] = m;
      if (!semi || (!dec && !hex && !name)) {
        err("Unescaped & (write &amp; for a literal &)", base + at, 1);
      } else if (name && !(name in PREDEFINED) && !declared.has(name)) {
        err(`Unknown entity &${name};`, base + at, all.length);
      } else if (dec || hex) {
        const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
        if (!(code === 9 || code === 10 || code === 13 || (code >= 0x20 && code <= 0x10ffff))) {
          err(`Invalid character reference ${all}`, base + at, all.length);
        }
      }
      at = raw.indexOf("&", at + 1);
    }
  };

  const handleText = (from, to) => {
    const raw = text.slice(from, to);
    if (top() === doc) {
      const first = raw.search(/[^ \t\r\n\uFEFF]/);
      if (first !== -1) err("Text is not allowed outside the root element", from + first, 1);
      return;
    }
    checkReferences(raw, from);
    top().children.push({ type: "text", offset: from, length: to - from });
  };

  let i = start;
  while (i < n) {
    const lt = text.indexOf("<", i);
    const textEnd = lt === -1 ? n : lt;
    if (textEnd > i) handleText(i, textEnd);
    if (lt === -1) break;
    i = lt;

    if (text.startsWith("<!--", i)) {
      const end = text.indexOf("-->", i + 4);
      if (end === -1) {
        err("Unterminated comment (missing -->)", i, 4);
        break;
      }
      top().children.push({ type: "comment", offset: i, length: end + 3 - i });
      i = end + 3;
    } else if (text.startsWith("<![CDATA[", i)) {
      const end = text.indexOf("]]>", i + 9);
      if (top() === doc) err("CDATA is not allowed outside the root element", i, 9);
      if (end === -1) {
        err("Unterminated CDATA section (missing ]]>)", i, 9);
        break;
      }
      if (top() !== doc) top().children.push({ type: "cdata", offset: i, length: end + 3 - i });
      i = end + 3;
    } else if (text.startsWith("<!DOCTYPE", i)) {
      if (sawRoot || top() !== doc) err("DOCTYPE must come before the root element", i, 9);
      let j = i + 9;
      let quote = null;
      let depth = 0;
      for (; j < n; j++) {
        const ch = text[j];
        if (quote) {
          if (ch === quote) quote = null;
        } else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === "[") depth++;
        else if (ch === "]") depth--;
        else if (ch === ">" && depth <= 0) break;
      }
      if (j >= n) {
        err("Unterminated DOCTYPE (missing >)", i, 9);
        break;
      }
      const body = text.slice(i, j + 1);
      for (const m of body.matchAll(/<!ENTITY\s+([^\s%]+)/g)) declared.add(m[1]);
      top().children.push({ type: "doctype", offset: i, length: j + 1 - i });
      i = j + 1;
    } else if (text.startsWith("<?", i)) {
      const end = text.indexOf("?>", i + 2);
      if (end === -1) {
        err("Unterminated processing instruction (missing ?>)", i, 2);
        break;
      }
      const target = nameAt(text, i + 2);
      if (!target) err("Expected a name after <?", i, 2);
      else if (target.toLowerCase() === "xml" && i !== start) {
        err("The XML declaration <?xml …?> must be at the very start of the document", i, 5);
      }
      top().children.push({
        type: target?.toLowerCase() === "xml" ? "declaration" : "pi",
        target,
        offset: i,
        length: end + 2 - i,
      });
      i = end + 2;
    } else if (text.startsWith("</", i)) {
      const name = nameAt(text, i + 2);
      if (!name) {
        err("Expected an element name after </", i, 2);
        const gt = text.indexOf(">", i);
        i = gt === -1 ? n : gt + 1;
        continue;
      }
      let j = i + 2 + name.length;
      while (j < n && WS.test(text[j])) j++;
      let end = j;
      if (text[j] === ">") end = j + 1;
      else err(`Expected > to end </${name}`, j, 1);

      const current = top();
      if (current.type === "element" && current.name === name) {
        current.closeOffset = i;
        current.length = end - current.offset;
        stack.pop();
      } else {
        const at = stack.findLastIndex((el) => el.type === "element" && el.name === name);
        if (at === -1) {
          err(
            current === doc
              ? `Unexpected closing tag </${name}>`
              : `Closing tag </${name}> doesn't match <${current.name}>`,
            i,
            end - i,
          );
        } else {
          // Close everything opened inside the matching element first
          while (stack.length - 1 > at) {
            const open = stack.pop();
            err(`<${open.name}> is never closed`, open.offset, open.nameLength + 1);
            open.closeOffset = i;
            open.length = i - open.offset;
          }
          const el = stack.pop();
          el.closeOffset = i;
          el.length = end - el.offset;
        }
      }
      i = end;
    } else if (text.startsWith("<!", i)) {
      err("Unknown declaration (expected <!-- comment -->, <![CDATA[…]]> or <!DOCTYPE)", i, 2);
      const gt = text.indexOf(">", i);
      i = gt === -1 ? n : gt + 1;
    } else {
      const name = nameAt(text, i + 1);
      if (!name) {
        err("< must start a tag (write &lt; for a literal <)", i, 1);
        i++;
        continue;
      }
      if (top() === doc) {
        if (sawRoot) err("Only one root element is allowed", i, name.length + 1);
        sawRoot = true;
      }
      const el = {
        type: "element",
        name,
        offset: i,
        length: 0,
        nameOffset: i + 1,
        nameLength: name.length,
        openEnd: n,
        closeOffset: null,
        selfClosing: false,
        attributes: [],
        children: [],
      };
      const seen = new Set();
      let j = i + 1 + name.length;
      let closed = false;
      for (;;) {
        const wsStart = j;
        while (j < n && WS.test(text[j])) j++;
        if (j >= n) {
          err(`Unterminated tag <${name}`, i, name.length + 1);
          break;
        }
        if (text[j] === ">") {
          j++;
          closed = true;
          break;
        }
        if (text.startsWith("/>", j)) {
          j += 2;
          el.selfClosing = true;
          closed = true;
          break;
        }
        const an = nameAt(text, j);
        if (!an) {
          if (text[j] === "<") {
            err(`Tag <${name} is missing its closing >`, i, name.length + 1);
            break;
          }
          err(`Unexpected character "${text[j]}" in tag <${name}>`, j, 1);
          j++;
          continue;
        }
        if (j === wsStart) err("Expected a space before the attribute", j, an.length);
        const attr = {
          name: an,
          value: "",
          offset: j,
          length: an.length,
          nameOffset: j,
          nameLength: an.length,
          valueOffset: null,
          valueLength: 0,
          quote: '"',
        };
        if (seen.has(an)) err(`Duplicate attribute "${an}"`, j, an.length);
        seen.add(an);
        j += an.length;
        while (j < n && WS.test(text[j])) j++;
        if (text[j] !== "=") {
          err(`Attribute "${an}" needs a value, e.g. ${an}="…"`, attr.nameOffset, an.length);
          el.attributes.push(attr);
          continue;
        }
        j++;
        while (j < n && WS.test(text[j])) j++;
        const q = text[j];
        if (q !== '"' && q !== "'") {
          err(`The value of "${an}" must be in quotes`, j, 1);
          while (j < n && !WS.test(text[j]) && text[j] !== ">" && !text.startsWith("/>", j)) j++;
          el.attributes.push(attr);
          continue;
        }
        const close = text.indexOf(q, j + 1);
        if (close === -1) {
          err(`Unterminated value of "${an}" (missing ${q})`, j, 1);
          j = n;
          break;
        }
        const raw = text.slice(j + 1, close);
        const badLt = raw.indexOf("<");
        if (badLt !== -1) err("< is not allowed in attribute values (write &lt;)", j + 1 + badLt, 1);
        checkReferences(raw, j + 1);
        Object.assign(attr, {
          value: decodeEntities(raw),
          valueOffset: j + 1,
          valueLength: raw.length,
          quote: q,
          length: close + 1 - attr.offset,
        });
        el.attributes.push(attr);
        j = close + 1;
      }
      el.openEnd = j;
      top().children.push(el);
      if (closed && el.selfClosing) el.length = j - i;
      else if (closed) stack.push(el);
      else el.length = j - i;
      i = j;
    }
  }

  while (stack.length > 1) {
    const open = stack.pop();
    err(`<${open.name}> is never closed`, open.offset, open.nameLength + 1);
    open.closeOffset = n;
    open.length = n - open.offset;
  }
  if (!sawRoot && text.trim()) err("No root element found", start, 0);

  errors.sort((a, b) => a.offset - b.offset);
  return { document: doc, errors };
}

/* ---------- Analysis ---------- */

const rawOf = (text, node) => text.slice(node.offset, node.offset + node.length);
const isTextLike = (c) => c.type === "text" || c.type === "cdata";
const isBlank = (text, c) => c.type === "text" && !/[^ \t\r\n]/.test(rawOf(text, c));

/** Decoded content of a text or CDATA node. */
function contentOf(text, node) {
  if (node.type === "cdata") return text.slice(node.offset + 9, node.offset + node.length - 3);
  return decodeEntities(rawOf(text, node));
}

/** Text of an element whose children are only text / CDATA, else null. */
export function textContent(text, el) {
  if (el.type !== "element" || el.children.length === 0) return null;
  if (!el.children.every(isTextLike)) return null;
  return el.children.map((c) => contentOf(text, c)).join("");
}

const truncate = (s, max = 120) => (s.length > max ? `${s.slice(0, max)}…` : s);
const oneLine = (s) => s.replace(/\s+/g, " ").trim();

/**
 * Give every element, attribute and child node a readable XPath-style `path`:
 * `/Envelope/Body/order/item[2]/@sku`. Same-named siblings get a 1-based
 * `[n]`; a name that appears once has none.
 */
function assignPaths(text, el, path) {
  el.path = path;
  for (const a of el.attributes) a.path = `${path}/@${a.name}`;
  const totals = {};
  for (const c of el.children) {
    const key = c.type === "element" ? c.name : c.type === "comment" ? "comment()" : c.type === "pi" ? "processing-instruction()" : isTextLike(c) ? "text()" : null;
    if (key && !(c.type === "text" && isBlank(text, c))) totals[key] = (totals[key] ?? 0) + 1;
  }
  const seen = {};
  for (const c of el.children) {
    const key = c.type === "element" ? c.name : c.type === "comment" ? "comment()" : c.type === "pi" ? "processing-instruction()" : isTextLike(c) ? "text()" : null;
    if (!key || (c.type === "text" && isBlank(text, c))) continue;
    seen[key] = (seen[key] ?? 0) + 1;
    const seg = totals[key] > 1 ? `${key}[${seen[key]}]` : key;
    if (c.type === "element") assignPaths(text, c, `${path}/${seg}`);
    else c.path = `${path}/${seg}`;
  }
}

/** The document element (first element at the top level), or null. */
export const rootElement = (doc) => doc?.children.find((c) => c.type === "element") ?? null;

function emptyStats() {
  return { bytes: 0, lines: 0, elements: 0, attributes: 0, texts: 0, comments: 0, namespaces: 0, depth: 0 };
}

/**
 * Parse and analyse XML text. Same shape as analyzeJson, so the Explore
 * side panel can show it.
 *
 * @returns {{
 *   status: "empty" | "valid" | "invalid",
 *   errors: { message, offset, length, line, column }[],
 *   duplicates: [],            // always empty: a duplicate attribute is an error in XML
 *   stats: object | null,
 *   tree: object | null,       // the document node (valid input only)
 *   index: IndexEntry[],       // one entry per element and attribute (valid input only)
 *   lineStarts: number[],
 * }}
 */
export function analyzeXml(text) {
  const starts = lineStarts(text);
  const bytes = new TextEncoder().encode(text).length;
  const lines = starts.length;
  const base = { errors: [], duplicates: [], stats: null, tree: null, index: [], lineStarts: starts };

  if (!text.trim()) return { ...base, status: "empty", stats: { ...emptyStats(), bytes, lines } };

  const { document, errors } = parseXml(text);
  if (errors.length > 0) {
    return {
      ...base,
      status: "invalid",
      errors: errors.map((e) => ({ ...e, ...positionAt(starts, e.offset) })),
    };
  }

  const root = rootElement(document);
  assignPaths(text, root, `/${root.name}`);

  const stats = { ...emptyStats(), bytes, lines };
  const namespaces = new Set();
  const index = [];
  for (const c of document.children) if (c.type === "comment") stats.comments++;

  const visit = (el, depth) => {
    stats.elements++;
    stats.depth = Math.max(stats.depth, depth);
    const content = textContent(text, el);
    const inner =
      content !== null
        ? { offset: el.openEnd, length: el.closeOffset - el.openEnd }
        : { offset: el.offset, length: el.openEnd - el.offset };
    index.push({
      path: el.path,
      key: el.name,
      keyOffset: el.nameOffset,
      keyLength: el.nameLength,
      kind: "element",
      valueOffset: inner.offset,
      valueLength: inner.length,
      preview: content !== null ? truncate(oneLine(content)) : `<${el.name}> · ${summaryOf(text, el)}`,
      keyLower: el.name.toLowerCase(),
      valueLower: content !== null ? content.toLowerCase() : "",
    });
    for (const a of el.attributes) {
      stats.attributes++;
      if (a.name === "xmlns" || a.name.startsWith("xmlns:")) namespaces.add(a.value);
      index.push({
        path: a.path,
        key: `@${a.name}`,
        keyOffset: a.nameOffset,
        keyLength: a.nameLength,
        kind: "attribute",
        valueOffset: a.valueOffset,
        valueLength: a.valueLength,
        preview: truncate(a.value),
        keyLower: `@${a.name}`.toLowerCase(),
        valueLower: a.value.toLowerCase(),
      });
    }
    for (const c of el.children) {
      if (c.type === "element") visit(c, depth + 1);
      else if (c.type === "comment") stats.comments++;
      else if (isTextLike(c) && !isBlank(text, c)) stats.texts++;
    }
  };
  visit(root, 1);
  stats.namespaces = namespaces.size;

  return { ...base, status: "valid", tree: document, index, stats };
}

/** "2 attributes · 3 children" */
function summaryOf(text, el) {
  const kids = el.children.filter((c) => !isBlank(text, c)).length;
  const parts = [];
  if (el.attributes.length) parts.push(`${el.attributes.length} attribute${el.attributes.length === 1 ? "" : "s"}`);
  if (kids) parts.push(`${kids} ${kids === 1 ? "child" : "children"}`);
  return parts.join(" · ") || "empty";
}

/* ---------- Search ---------- */

/**
 * Search the index for `term` (case-insensitive) in element and attribute
 * names and their values. If the term looks like a path (contains `/`, `@`
 * or `[`), paths are matched too.
 *
 * @returns {{ matches: { entry, on: "key" | "value" | "path" }[], total: number }}
 */
export function searchXml(index, term, limit = 500) {
  const t = (term || "").trim().toLowerCase();
  if (!t) return { matches: [], total: 0 };
  const matchPath = /[/@[]/.test(t);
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

/** xmlns first, then the rest by name. */
function compareAttributes(a, b) {
  const na = a.name === "xmlns" || a.name.startsWith("xmlns:") ? 0 : 1;
  const nb = b.name === "xmlns" || b.name.startsWith("xmlns:") ? 0 : 1;
  if (na !== nb) return na - nb;
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

/**
 * Re-print valid XML with the given indent, reusing the source text of
 * every value, text node, comment and CDATA section.
 *
 * - Elements holding only child elements (plus whitespace) get one child per line.
 * - Elements holding text are kept exactly as written inside, so text,
 *   including mixed content like `<p>Hi <b>you</b></p>`, never changes.
 * - Anything under xml:space="preserve" is left untouched.
 * - Child elements are never reordered; attributes are sorted only if asked.
 *
 * @param {{ indent?: number | "\t" | "", sortAttributes?: boolean }} [options]
 *        indent: 2, 4, "\t", or "" / 0 for minified output
 * @throws {Error} if the text is not well-formed XML
 */
export function printXml(text, { indent = 2, sortAttributes = false } = {}) {
  const analysis = analyzeXml(text);
  if (analysis.status !== "valid") {
    const first = analysis.errors[0];
    throw new Error(first ? `${first.message} (line ${first.line}, column ${first.column})` : "Nothing to format.");
  }
  const unit = indent === "\t" ? "\t" : " ".repeat(Number(indent) || 0);
  const minify = unit === "";
  const nl = minify ? "" : "\n";
  const pad = (level) => unit.repeat(level);

  const startTag = (el) => {
    const attrs = sortAttributes ? [...el.attributes].sort(compareAttributes) : el.attributes;
    const parts = attrs.map((a) => ` ${a.name}=${text.slice(a.valueOffset - 1, a.valueOffset + a.valueLength + 1)}`);
    return `<${el.name}${parts.join("")}`;
  };

  const printElement = (el, level, preserve) => {
    const space = el.attributes.find((a) => a.name === "xml:space");
    if (space) preserve = space.value === "preserve";
    const open = startTag(el);
    if (el.selfClosing) return `${open}/>`;
    const close = `</${el.name}>`;
    const inner = text.slice(el.openEnd, el.closeOffset);
    const items = el.children.filter((c) => !isBlank(text, c));
    const hasText = items.some(isTextLike);
    if (preserve || hasText || items.length === 0) return `${open}>${inner}${close}`;
    const lines = items.map(
      (c) => pad(level + 1) + (c.type === "element" ? printElement(c, level + 1, preserve) : rawOf(text, c)),
    );
    return `${open}>${nl}${lines.join(nl)}${nl}${pad(level)}${close}`;
  };

  return analysis.tree.children
    .filter((c) => c.type !== "text")
    .map((c) => (c.type === "element" ? printElement(c, 0, false) : rawOf(text, c)))
    .join(minify ? "" : "\n");
}

export const formatXml = (text, options = {}) => printXml(text, { indent: 2, ...options });
export const minifyXml = (text) => printXml(text, { indent: "" });

/* ---------- Tree rows (for the Tree view) ---------- */

/**
 * Turn the document into the visible rows of a tree view. `expanded` is a Set
 * of element paths that are open.
 *
 * Row kinds: element, attribute, text, cdata, comment, pi.
 * An element holding only text and no attributes is a single leaf row.
 *
 * @returns {{ id, path, depth, kind, name, preview, summary, expandable, expanded, offset, length }[]}
 */
export function flattenXmlTree(text, document, expanded) {
  const rows = [];
  const root = rootElement(document);
  if (!root) return rows;

  const walk = (el, depth) => {
    const content = textContent(text, el);
    const leaf = el.attributes.length === 0 && (content !== null || el.children.length === 0);
    const isOpen = !leaf && expanded.has(el.path);
    rows.push({
      id: el.path,
      path: el.path,
      depth,
      kind: "element",
      name: el.name,
      preview: content !== null ? truncate(oneLine(content)) : "",
      summary: leaf ? "" : summaryOf(text, el),
      expandable: !leaf,
      expanded: isOpen,
      offset: el.offset,
      length: el.openEnd - el.offset,
    });
    if (!isOpen) return;
    for (const a of el.attributes) {
      rows.push({
        id: a.path,
        path: a.path,
        depth: depth + 1,
        kind: "attribute",
        name: a.name,
        preview: truncate(a.value),
        expandable: false,
        expanded: false,
        offset: a.offset,
        length: a.length,
      });
    }
    for (const c of el.children) {
      if (c.type === "element") walk(c, depth + 1);
      else if (c.path) {
        const raw = rawOf(text, c);
        rows.push({
          id: c.path,
          path: c.path,
          depth: depth + 1,
          kind: c.type === "declaration" ? "pi" : c.type,
          name: "",
          preview: truncate(oneLine(isTextLike(c) ? contentOf(text, c) : raw)),
          expandable: false,
          expanded: false,
          offset: c.offset,
          length: c.length,
        });
      }
    }
  };
  walk(root, 0);
  return rows;
}

/** Paths of expandable elements down to `maxDepth` (root = depth 0), for "expand to level N". */
export function xmlContainerPaths(text, document, maxDepth = Infinity) {
  const out = new Set();
  const walk = (el, depth) => {
    if (depth > maxDepth) return;
    const leaf = el.attributes.length === 0 && (textContent(text, el) !== null || el.children.length === 0);
    if (leaf) return;
    out.add(el.path);
    for (const c of el.children) if (c.type === "element") walk(c, depth + 1);
  };
  const root = rootElement(document);
  if (root) walk(root, 0);
  return out;
}

/** Quick guess used by Explore to offer the XML page: does this text start like XML? */
export function looksLikeXml(text) {
  return /^\s*<(?:\?xml|!--|!DOCTYPE|[A-Za-z_])/.test(text || "");
}

/* ---------- XML to JSON ---------- */

const JSON_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/** A number kept as its exact digits, so "12345678901234567890" and "1.10" survive. */
class RawNumber {
  constructor(digits) {
    this.digits = digits;
  }
}

/**
 * Convert well-formed XML to JSON text.
 *
 * - The result has one key, the root element's name.
 * - An element with no attributes and no child elements becomes its text ("" if empty).
 * - Otherwise it becomes an object: attributes as `${attributePrefix}name`, child elements
 *   by name (repeated names become arrays, in document order), and any text under `textKey`.
 * - CDATA counts as text; comments, processing instructions and the declaration are dropped.
 * - Prefixes are kept as written (`soap:Body`), and xmlns attributes are kept like any other.
 *
 * @param {string} text
 * @param {{
 *   attributePrefix?: string,  // "@" (default), "_" or "": with "", an attribute that shares
 *                              // its name with a child element keeps "@" so neither is lost
 *   textKey?: string,          // key for text next to attributes or child elements, default "#text"
 *   alwaysArray?: boolean,     // every child element in an array, so the shape never depends on how many there are
 *   detectTypes?: boolean,     // "42" → 42, "true" → true (exact digits kept; "007" stays text)
 *   trimText?: boolean,        // trim whitespace around text (default true)
 *   indent?: number | "\t",
 * }} [options]
 * @returns {string} JSON text
 * @throws {Error} if the text is not well-formed XML
 */
export function xmlToJson(
  text,
  { attributePrefix = "@", textKey = "#text", alwaysArray = false, detectTypes = false, trimText = true, indent = 2 } = {},
) {
  const analysis = analyzeXml(text);
  if (analysis.status !== "valid") {
    const first = analysis.errors[0];
    throw new Error(first ? `${first.message} (line ${first.line}, column ${first.column})` : "Nothing to convert.");
  }

  const scalar = (s) => {
    if (detectTypes) {
      if (JSON_NUMBER.test(s)) return new RawNumber(s);
      if (s === "true") return true;
      if (s === "false") return false;
    }
    return s;
  };

  const textOf = (el) => {
    const parts = el.children.filter(isTextLike).map((c) => contentOf(text, c));
    if (!trimText) return parts.join("");
    return parts
      .map((p) => p.trim())
      .filter(Boolean)
      .join(" ");
  };

  const convert = (el) => {
    const kids = el.children.filter((c) => c.type === "element");
    const own = textOf(el);
    if (el.attributes.length === 0 && kids.length === 0) return scalar(own);

    const obj = new Map(); // a Map, so names such as __proto__ are plain keys
    const childNames = new Set(kids.map((k) => k.name));
    for (const a of el.attributes) {
      const prefix = attributePrefix || (childNames.has(a.name) ? "@" : "");
      obj.set(`${prefix}${a.name}`, scalar(a.value));
    }
    const repeated = new Set();
    for (const k of kids) {
      const value = convert(k);
      if (!obj.has(k.name)) {
        obj.set(k.name, alwaysArray ? [value] : value);
      } else if (alwaysArray || repeated.has(k.name)) {
        obj.get(k.name).push(value);
      } else {
        obj.set(k.name, [obj.get(k.name), value]);
        repeated.add(k.name);
      }
    }
    if (/[^ \t\r\n]/.test(own)) obj.set(obj.has(textKey) ? "#text" : textKey, scalar(own));
    return obj;
  };

  const unit = indent === "\t" ? "\t" : " ".repeat(Number(indent) || 0);
  const nl = unit ? "\n" : "";
  const serialize = (v, level) => {
    if (v instanceof RawNumber) return v.digits;
    if (typeof v === "string" || typeof v === "boolean") return JSON.stringify(v);
    const inner = unit.repeat(level + 1);
    const close = unit.repeat(level);
    if (Array.isArray(v)) {
      return `[${nl}${v.map((x) => inner + serialize(x, level + 1)).join(`,${nl}`)}${nl}${close}]`;
    }
    const sep = unit ? ": " : ":";
    const entries = [...v].map(([k, x]) => `${inner}${JSON.stringify(k)}${sep}${serialize(x, level + 1)}`);
    return `{${nl}${entries.join(`,${nl}`)}${nl}${close}}`;
  };

  const root = rootElement(analysis.tree);
  return serialize(new Map([[root.name, convert(root)]]), 0);
}

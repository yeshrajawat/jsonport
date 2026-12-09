/**
 * JSON to CSV converter.
 *
 * Pure, framework-agnostic module so it can be reused by the UI layer
 * (and later by workers, Node scripts, or other tools).
 *
 * Supports:
 *  - Top-level array of objects (most common case)
 *  - An object holding one or more arrays: pick which one becomes the rows
 *  - Nested objects (auto-flattened using a configurable separator)
 *  - Arrays of primitives inside rows (joined with a configurable separator)
 *  - Arrays of objects inside rows (stringified as compact JSON)
 *  - Auto-detection of headers (union of all keys across rows, first-seen order)
 *  - Header collisions (`"a.b"` vs `{a:{b}}`) kept as separate, renamed columns
 *  - RFC 4180 CSV escaping (quotes, embedded delimiters, newlines)
 *  - Spreadsheet formula-injection protection
 *  - Custom delimiter, BOM prefix, and line ending
 *
 * Returns a structured result (see `jsonToCsv`) so the caller can render the
 * table directly and surface metadata (skipped items, renamed headers, …).
 */

export const DEFAULTS = {
  delimiter: ",",
  flattenSeparator: ".",
  arraySeparator: "; ",
  includeBom: false,
  newline: "\n",
  // Prefix cells that a spreadsheet would run as a formula with `'`
  protectFormulas: true,
  // Which array to use as rows when the input is an object:
  // undefined = first array property, WHOLE_OBJECT = the object itself as one row,
  // any other string = that property name.
  rowsKey: undefined,
};

/** `rowsKey` value meaning "treat the whole object as a single row". */
export const WHOLE_OBJECT = "__whole_object__";

const BOM = "﻿";

/* ---------- Flattening ---------- */

/**
 * Recursively flatten a value into `out`, a Map from a column id to
 * `{ segments, value }`. The id is the JSON of the key path, so a literal key
 * `"a.b"` and a nested `{a:{b}}` stay distinct even though both would be
 * displayed as `a.b`.
 *
 * - Objects: one column per nested key; an empty object keeps its own (empty) column
 * - Arrays of primitives: joined via `arraySeparator`
 * - Arrays containing objects/arrays: serialized as compact JSON so the cell stays single-line
 * - null / undefined: empty string
 */
function flattenValue(value, segments, options, out) {
  const set = (v) => out.set(JSON.stringify(segments), { segments, value: v });

  if (value === null || value === undefined) {
    set("");
    return;
  }

  if (Array.isArray(value)) {
    if (value.every((v) => v === null || ["string", "number", "boolean"].includes(typeof v))) {
      set(value.map((v) => (v === null ? "" : String(v))).join(options.arraySeparator));
    } else {
      try {
        set(JSON.stringify(value));
      } catch {
        set(String(value));
      }
    }
    return;
  }

  if (typeof value === "object") {
    const entries = Object.entries(value);
    if (entries.length === 0) {
      set("");
      return;
    }
    for (const [childKey, childVal] of entries) {
      flattenValue(childVal, [...segments, childKey], options, out);
    }
    return;
  }

  set(String(value));
}

/** Flatten a single row object into a Map of column id -> { segments, value }. */
function flattenRow(row, options) {
  const out = new Map();
  for (const [key, value] of Object.entries(row)) {
    flattenValue(value, [key], options, out);
  }
  return out;
}

/**
 * Collect the columns of all rows in first-seen order and give each one a
 * unique display name. When two different key paths would print the same
 * name, later ones get ` (2)`, ` (3)`, …
 */
function buildColumns(flattenedRows, options) {
  const columns = []; // { id, name }
  const byId = new Map();
  const usedNames = new Set();
  const renamed = [];

  for (const row of flattenedRows) {
    for (const [id, { segments }] of row) {
      if (byId.has(id)) continue;
      const base = segments.join(options.flattenSeparator);
      let name = base;
      for (let n = 2; usedNames.has(name); n++) name = `${base} (${n})`;
      if (name !== base) renamed.push({ from: base, to: name });
      usedNames.add(name);
      const col = { id, name };
      byId.set(id, col);
      columns.push(col);
    }
  }
  return { columns, renamed };
}

/* ---------- Escaping ---------- */

const NUMBER_LIKE = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * Neutralise a cell that Excel / Google Sheets / LibreOffice would run as a
 * formula (OWASP "CSV injection"): prefix it with a single quote.
 * Plain numbers such as `-2` or `+1.5` are left alone.
 */
function protectFormula(str) {
  if (!FORMULA_START.test(str) || NUMBER_LIKE.test(str)) return str;
  return `'${str}`;
}

/**
 * Escape a single cell per RFC 4180.
 * Always quote to be safe and predictable for downstream parsers.
 */
function escapeCell(value) {
  const str = value === null || value === undefined ? "" : String(value);
  return `"${str.replace(/"/g, '""')}"`;
}

/** Build CSV text from header names and rows of cell strings. */
function buildCsv(headers, rows, options) {
  const lines = [headers.map(escapeCell).join(options.delimiter)];
  for (const row of rows) lines.push(row.map(escapeCell).join(options.delimiter));
  const body = lines.join(options.newline);
  return options.includeBom ? BOM + body : body;
}

/* ---------- Row extraction ---------- */

/** Names of the top-level properties of `parsed` that hold arrays. */
export function findArrayProperties(parsed) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
  return Object.entries(parsed)
    .filter(([, v]) => Array.isArray(v))
    .map(([k]) => k);
}

/**
 * Resolve the data array from arbitrary JSON input.
 *  - Top-level array -> used directly
 *  - Object with array properties -> the one named by `rowsKey`, else the first
 *  - Object with no arrays, or `rowsKey === WHOLE_OBJECT` -> one-row array
 */
function extractRows(parsed, rowsKey) {
  if (Array.isArray(parsed)) {
    return { rows: parsed, source: "top-level array" };
  }
  if (parsed && typeof parsed === "object") {
    const arrayProps = findArrayProperties(parsed);
    if (rowsKey !== WHOLE_OBJECT && arrayProps.length > 0) {
      const key = arrayProps.includes(rowsKey) ? rowsKey : arrayProps[0];
      return { rows: parsed[key], source: `property "${key}"` };
    }
    return { rows: [parsed], source: "single object (wrapped)" };
  }
  return { rows: [], source: "unsupported" };
}

/* ---------- Public API ---------- */

/**
 * Convert parsed JSON into CSV.
 *
 * @param {unknown} parsed - already-parsed JSON value
 * @param {Partial<typeof DEFAULTS>} [options]
 * @returns {{
 *   csv: string,              // full CSV text
 *   headers: string[],        // unique column names
 *   rows: string[][],         // cell values (after formula protection), for display
 *   rowCount: number,
 *   source: string,           // where the rows came from
 *   skipped: number,          // items in the row array that were not objects
 *   renamedHeaders: {from: string, to: string}[],
 *   arrayProperties: string[] // top-level array properties (for a rows picker)
 * }}
 */
export function jsonToCsv(parsed, options = {}) {
  const opts = { ...DEFAULTS, ...options };
  const arrayProperties = findArrayProperties(parsed);
  const { rows, source } = extractRows(parsed, opts.rowsKey);

  const empty = {
    csv: "",
    headers: [],
    rows: [],
    rowCount: 0,
    skipped: 0,
    renamedHeaders: [],
    arrayProperties,
  };

  if (rows.length === 0) return { ...empty, source };

  const objectRows = rows.filter((r) => r && typeof r === "object" && !Array.isArray(r));
  const skipped = rows.length - objectRows.length;
  if (objectRows.length === 0) {
    return { ...empty, source: "no object rows found", skipped };
  }

  const flattenedRows = objectRows.map((r) => flattenRow(r, opts));
  const { columns, renamed } = buildColumns(flattenedRows, opts);

  const cellRows = flattenedRows.map((row) =>
    columns.map((col) => {
      const value = row.get(col.id)?.value ?? "";
      return opts.protectFormulas ? protectFormula(value) : value;
    }),
  );
  const headers = columns.map((c) => c.name);

  return {
    csv: buildCsv(headers, cellRows, opts),
    headers,
    rows: cellRows,
    rowCount: cellRows.length,
    source,
    skipped,
    renamedHeaders: renamed,
    arrayProperties,
  };
}

/**
 * Rebuild CSV text from a conversion result keeping only some columns.
 * `keep` is a predicate on the header name (or a Set of header names to keep).
 * Returns `{ csv, headers, rows }` with the dropped columns removed.
 */
export function selectColumns(headers, rows, keep, options = {}) {
  const opts = { ...DEFAULTS, ...options };
  const test = typeof keep === "function" ? keep : (h) => keep.has(h);
  const indexes = headers.map((h, i) => (test(h) ? i : -1)).filter((i) => i >= 0);
  const outHeaders = indexes.map((i) => headers[i]);
  const outRows = rows.map((row) => indexes.map((i) => row[i]));
  const csv = outHeaders.length ? buildCsv(outHeaders, outRows, opts) : "";
  return { csv, headers: outHeaders, rows: outRows };
}

/**
 * Convenience wrapper: parse JSON text and convert in one step.
 * Throws on invalid JSON so the UI can surface the message.
 */
export function jsonTextToCsv(text, options = {}) {
  return jsonToCsv(JSON.parse(text), options);
}

/** Prefix CSV text with a UTF-8 byte-order mark (helps Excel detect UTF-8). */
export function withBom(csv) {
  return csv.startsWith(BOM) ? csv : BOM + csv;
}

/**
 * Parse CSV text into a 2D array of cells, honoring RFC 4180:
 *  - Cells may be quoted with `"`; embedded quotes are escaped as `""`.
 *  - Newlines (LF or CRLF) inside quoted cells are preserved.
 *  - The delimiter is configurable.
 *  - A leading UTF-8 BOM is ignored.
 *
 * Returns `{ headers, rows }`. Empty trailing lines are dropped.
 */
export function parseCsv(csvText, options = {}) {
  const delimiter = options.delimiter ?? ",";
  if (!csvText) return { headers: [], rows: [] };
  const text = csvText.startsWith(BOM) ? csvText.slice(1) : csvText;

  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++; // skip escaped quote
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch; // includes \n inside quoted cells
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === delimiter) {
      row.push(cell);
      cell = "";
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      if (ch === "\r" && text[i + 1] === "\n") i++;
      continue;
    }
    cell += ch;
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  while (rows.length > 0 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === "") {
    rows.pop();
  }

  if (rows.length === 0) return { headers: [], rows: [] };

  const [headers, ...dataRows] = rows;
  return { headers, rows: dataRows };
}

export const __testing = {
  flattenRow,
  extractRows,
  escapeCell,
  buildCsv,
  buildColumns,
  flattenValue,
  protectFormula,
  parseCsv,
};

# JSONPort v2 — Specification (as built)

> Status: describes branch `v2.0` at commit `19efaba` (2026-12-06); the UI calls this **v2.2.0**.
> Source of truth: the code under `src/`, `package.json`, the 200 unit tests in `src/utils/*.test.js`, the in-app
> Docs and Changelog, and the git history `master..v2.0`. Every tool was also run in Chrome (headless) while it was
> built; the examples in §5 come from those runs and from the tests.
> Confidence tags on decisions: **direct** (someone wrote or said the reason), **supported** (several sources agree),
> **inferred** (my reading, hedged), **unknown** (looked, found nothing).
> Replaces the earlier spec of `8ffca1c` (v2.1.0). The defects listed there are fixed unless §8 says otherwise.

---

## 1. What it is

**In general terms:** a browser-only developer toolbox. You paste or load data, and each tool checks, converts or decodes it.

**Here:** JSONPort is a multi-tool app with one shared layout: a header (brand, Docs, Changelog, theme switch),
a collapsible left navigation rail grouped by category, the active tool in the middle, and a footer. There is no
backend: every tool runs in the browser tab and nothing is uploaded.

| Group (rail)     | Route          | Component              | Logic module(s)                         | One-line purpose |
|------------------|----------------|------------------------|-----------------------------------------|------------------|
| Explore          | `/`            | `JsonViewer.jsx`       | `jsonTools.js`                          | Edit, validate, repair, format/minify losslessly, search by path, tree view, stats |
| Explore          | `/diff`        | `JsonDiffViewer.jsx`   | `jsonDiff.js`                           | Compare two documents by data (JSON mode) or by line (Text mode) |
| Convert          | `/csv`         | `JsonToCsvViewer.jsx`  | `jsonToCsv.js`                          | JSON → CSV with flattening, row-array choice, formula protection |
| Decode & Encode  | `/base64`      | `Base64Viewer.jsx`     | `base64.js`                             | Base64 / Base64URL text and files, binary detection |
| Decode & Encode  | `/url`         | `UrlViewer.jsx`        | `url.js`                                | URL encode / decode / inspect, editable query parameters |
| Decode & Encode  | `/string-json` | `StringJsonViewer.jsx` | `stringJson.js`                         | Extract JSON from an escaped string, or escape JSON into one |
| Security         | `/jwt`         | `JwtDecoder.jsx`       | `jwtDecoder.js`, `jwtVerify.js`         | Decode a JWT, token status, claims, signature verification |
| Header links     | `/docs`        | `Docs.jsx`             | —                                       | User guide for every tool |
| Header links     | `/changelog`   | `Changelog.jsx`        | —                                       | Release notes (hard-coded) |

### What changed since the previous spec (v2.1.0 → v2.2.0)

| Area | v2.1.0 (`8ffca1c`) | v2.2.0 (now) |
|---|---|---|
| Explore | `JSON.parse` formatting (big numbers rounded), line-text search, no repair, validation only on button press | Lossless formatting, live validation with positions, path search, Repair with highlights, tree view, kept across tools |
| Diff | Raw `diffLines`, list disagreed with editor, `App.css` | Structural JSON mode (default) + Monaco Text mode, JSON Patch export, themed |
| CSV | Side-by-side, fixed `data.csv`, one-row fallback for objects with 2+ arrays | Stacked layout, row-array picker, formula protection, named downloads |
| JWT | Decode only, `nbf` ignored when `exp` present | jwt.io-style layout, signature verification, correct status checks |
| Base64 | Auto-detect gate hid valid input; text only | All variants, files, binary preview/download |
| URL | Inspect parsed decoded text (wrong params); `+` not a space | Inspect on raw URL, editable params, punycode, located errors |
| String ⇄ JSON | Only prettified/minified JSON; never unwrapped strings | Unwraps any string form; produces real escaped strings |
| Theme | Six themes defined, no switcher, Monaco always light | Light / Dark / System switch, matching dark editor theme |
| Quality | No tests; dead code; duplicated UI pieces | 200 unit tests; dead code removed; shared `components/ui` |

---

## 2. Overview — the parts

```
index.html  (inline script applies the saved theme before first paint)
 └─ main.jsx ─► App.jsx
      └─ ThemeProvider            context/ThemeContext.jsx (state) + context/theme.js (hook, helpers)
          └─ BrowserRouter
              ├─ GlobalHeader      brand, Docs, Changelog, Light/Dark/System switch
              ├─ NavigationRail    grouped tool buttons, collapse 256px ↔ 64px
              ├─ <main>
              │    └─ RouteErrorBoundary (keyed by path: one tool crashing doesn't blank the app)
              │         └─ Routes   one tool component per route (table above)
              └─ Footer            Docs/Changelog: "Made by Yesh Rajawat", GitHub link, version; tools: GitHub icon only

pure logic (all tested):  utils/jsonTools, jsonDiff, jsonToCsv, jwtDecoder, jwtVerify, base64, url, stringJson
other utils:              utils/fileName.js  (toFileName, downloadData/downloadText)
shared UI:                components/ui       (Card, Tabs, CopyButton, PasteButton, Note, smallButtonClass)
                          SaveFileDialog, ContextPanel (Explore), JsonTreeView, CsvGrid, ErrorBoundary
styling:                  index.css  (Tailwind + CSS-variable themes, status colours, diff/repair highlights)
```

**State and persistence.** Each tool keeps its own React state. What survives:

| What | Where | Lifetime |
|---|---|---|
| Theme choice (`light`/`dark`/`system`) | `localStorage["jsonport-theme"]` | Permanent |
| Explore prefs (indent, sort keys, keep-text, panel collapsed) | `localStorage["jsonport:explore:prefs"]` | Permanent |
| Explore text (only if "Keep my JSON…" is on) | `sessionStorage["jsonport:explore:text"]` | Browser tab |
| Diff prefs (mode, arrays, key, whitespace, inline, sort keys) | `localStorage["jsonport:diff:prefs"]` | Permanent |
| Diff left/right text | `sessionStorage["jsonport:diff:left/right"]` | Browser tab |
| CSV, Base64, URL, String ⇄ JSON, JWT inputs and options | component state | Lost on leaving the tool |

**Hand-offs between tools:** Base64 and String ⇄ JSON send JSON to Explore with
`navigate("/", { state: { json } })`; Explore reads it once and clears the history entry.

---

## 3. Functional spec, tool by tool

### 3.1 Explore (`/`, `utils/jsonTools.js`)

Monaco editor (left/centre) with a compact one-line toolbar, a Code/Tree toggle, and a collapsible right panel
(`ContextPanel`) that folds to an icon strip.

| Feature | Behaviour |
|---|---|
| Input | Type, paste, Upload, Sample, or drop a file (drop is captured so Monaco doesn't insert the path). Files over 5 MB get a warning. |
| Validation | `analyzeJson` runs on a debounced copy of the text (250 ms; 600 ms above 1 MB). Uses `jsonc-parser` (`disallowComments`) with a `JSON.parse` safety net. Each problem has message, offset, line, column; clicking one selects it in the editor. Duplicate keys are listed (the last one wins). |
| Repair JSON | `repairJson` = `jsonrepair` + a `diffChars` change list (`added`/`removed`/`replaced`, positions in the repaired text). Changes are highlighted in the editor for 6 s and listed under Repairs. |
| Format / Minify | `printJson` prints from the syntax tree and reuses the original text of every key and value, so `12345678901234567890`, `1.10`, escapes and duplicate keys survive. Indent 2/4/tab; optional key sorting. |
| Search | `searchIndex` over keys, values and paths (array elements included), limit 500. Results select the exact match (works in minified JSON); each has Copy path. Paths look like `users[0].email`, `["a.b"]`. |
| Tree view | `JsonTreeView` (react-window v2 `List`), Expand all / Collapse all / Level 1–3, footer with Copy path and Show in code. The editor stays mounted while the tree is shown. |
| Statistics | Bytes, lines, objects, arrays, keys, values, depth; shown only while the JSON is valid. |
| Copy / Download / Clear | Copy gives feedback; Download asks for a file name (`SaveFileDialog`). |

### 3.2 Diff (`/diff`, `utils/jsonDiff.js`)

Two stages: **inputs** (two Monaco editors) → **Compare** → **results** (Edit inputs returns).

- **Inputs:** each side has Open (file), Paste, Clear, drag-and-drop, live validation with line/column and a Repair
  button. Toolbar: Load sample, Swap sides, Format both (lossless, optional sort keys). In JSON mode, Compare is
  disabled until both sides are valid.
- **JSON mode (default):** `diffJson(left, right, { arrays, arrayKey })` compares the data. Key order and formatting
  are ignored; numbers are compared exactly by value (`normalizeNumber`: `1` = `1.0` = `10e-1`, but
  `12345678901234567890` ≠ `12345678901234567000`); type changes are flagged. Each change has `kind`
  (`added`/`removed`/`changed`/`moved`), `path`, source ranges for both sides, and an anchor on the other side for
  added/removed values. Arrays: `smart` (LCS alignment, default), `position`, or `key` (pair by e.g. `id`, report
  moves; falls back to alignment with a note when items aren't uniquely keyed objects).
  Results: two read-only editors with coloured highlights, gutter and scrollbar marks, and a change list by path.
- **Text mode:** Monaco `DiffEditor`; the change list comes from `getLineChanges()`, so it always matches the
  editor. Options: ignore leading/trailing whitespace, inline view (side-by-side is kept even when narrow).
- **Navigation and export:** Prev/Next and clicking a change reveal it on both sides. Copy summary
  (`+3 added · −1 removed · ~4 changed · ↔1 moved` plus one line per change); Copy JSON Patch (`toJsonPatch`,
  RFC 6902, ordered so it applies cleanly, values copied losslessly).
- The page owns the `DiffEditor` models' disposal (detach, then dispose) to avoid Monaco's
  "TextModel got disposed before DiffEditorWidget model got reset".

### 3.3 JSON to CSV (`/csv`, `utils/jsonToCsv.js`)

Stacked layout: input editor above, CSV grid below. After Convert the input folds to a bar ("N lines · click to
edit"); editing marks the output stale.

`jsonToCsv(parsed, options)` → `{ csv, headers, rows, rowCount, source, skipped, renamedHeaders, arrayProperties }`:

1. **Rows:** a top-level array as is; an object uses the array property named by `rowsKey` (default: the first
   one), or the whole object as one row (`WHOLE_OBJECT`). The UI shows a Rows picker when there are 2+ arrays.
2. Non-object rows are skipped and counted.
3. **Flatten:** nested objects → `a.b.c` (separator configurable); arrays of plain values joined with `"; "`
   (configurable); arrays containing objects stored as compact JSON; empty objects keep a column; a literal key
   `"a.b"` colliding with nested `a.b` is renamed `"a.b (2)"`.
4. **Headers:** union of keys in first-seen order.
5. **Cells:** always quoted, `"` doubled (RFC 4180). With formula protection (default on), cells starting with
   `= + - @ \t \r` get a leading `'`, except number-like values such as `-5`.
6. Options re-convert immediately when output is showing (separators on blur/Enter). The UTF-8 BOM is added only to
   the downloaded file. Download asks for a file name. The grid renders the first 1,000 rows and says so.

### 3.4 Base64 (`/base64`, `utils/base64.js`)

Encode / Decode tabs, each with its own input; output updates as you type.

- **Encode:** text (UTF-8, or Latin-1, which throws for characters above U+00FF naming the character) or a **file**
  (choose or drop). Options: standard or URL-safe alphabet (no padding), wrap at 76 characters, or a `data:` URI
  (MIME from the file or detected type).
- **Decode:** `decodeBase64Input` strips a `data:…;base64,` prefix (keeps its MIME), whitespace and line breaks;
  accepts both alphabets (mixing them is an error), adds missing padding, and reports what it cleaned up. Errors are
  located (`"$" at position 4 is not a Base64 character`).
- **Text or binary:** strict UTF-8 (`fatal: true`) plus a control-character check. Binary results show type
  (`detectFileType`: PNG, JPEG, GIF, BMP, ICO, WebP, PDF, ZIP, gzip, WASM, MP3, MP4; SVG from text), size, an image
  preview, a 256-byte hex dump and Download file. Decoded JSON is pretty-printed (toggle) with Open in Explore.
- Copy/Paste report blocked clipboard access; counters show characters and bytes; very large output shows the first
  1,000,000 characters (Copy and Download include everything).

### 3.5 URL (`/url`, `utils/url.js`)

Tabs: **Encode**, **Decode**, **Inspect**.

- **Encode, Full URL** (`encodeFullUrl`): keeps structure and existing `%XX` escapes (no double-encoding), encodes the
  rest with `encodeURI`, converts a non-ASCII domain to punycode (`münchen.example` → `xn--mnchen-3ya.example`).
- **Encode, Component** (`encodeComponent`): `encodeURIComponent`, optional strict RFC 3986 (`! ' ( ) *`) and `+` for
  spaces. Unpaired surrogates are reported with their position.
- **Decode** (`decodeUrl` / `percentDecode`): own decoder with located errors (bad escape, invalid UTF-8). `+` is read
  as a space in the query of a URL, or everywhere in a bare value (`auto`), or always/never. Detects input that
  still contains escapes after decoding (offers Decode again; "Decode fully" repeats up to 10 times).
- **Inspect** (`inspectUrl`): parses the raw input with `URL` (so `q=a%26b%3Dc` stays one value), assumes `https://`
  when the scheme is missing (with a note), shows protocol, host, port, origin, path, hash, username, password with
  copy buttons. Query parameters are an editable table (add/remove/change) → Rebuilt URL (`rebuildUrl`, form
  encoding) → Copy or Use as input; Copy as JSON (`paramsToJson`, repeated keys become arrays).

### 3.6 String ⇄ JSON (`/string-json`, `utils/stringJson.js`)

- **String → JSON** (`stringToJson`): unwraps quoted string literals, escaped text without quotes, single-quoted text
  and repeated escaping (up to 10 levels), stopping at the first object/array. Results: `json` (pretty, lossless),
  `already-json` (input wasn't a string; offers Convert it to a string), `text` (the string holds plain text, shown
  unescaped) or `invalid` (located error, inside the extracted text when there is one).
- **JSON → String** (`jsonToString`): validates (located error), optionally minifies (lossless), escapes with
  `JSON.stringify` of the text, optional outer quotes and ASCII-only `\uXXXX`.
- Swap round-trips; Open in Explore for extracted JSON; indent option for pretty output.

### 3.7 JWT Decoder (`/jwt`, `utils/jwtDecoder.js`, `utils/jwtVerify.js`)

Two columns in the style of jwt.io, using the app theme.

- **Encoded:** overlay input (transparent textarea over a coloured `<pre>`: header / payload / signature colours).
  `cleanToken` strips `Authorization:`, `Bearer`, quotes and whitespace and notes it.
- **Decoding** (`decodeJwt`): base64url → UTF-8 → JSON for header and payload; both errors reported; a 5-part token is
  explained as JWE. Claims holding objects are displayed safely.
- **Token status** (`deriveTokenStatus`): expired (`now >= exp`), not yet valid (`now < nbf`, checked independently),
  inactive (`active: false`), otherwise valid. Warnings for millisecond or string times, `iat` in the future (60 s
  clock skew allowed) and `nbf >= exp`. Times shown in UTC with a live relative time (ticks every second, catches up
  immediately when a token appears).
- **Summary:** algorithm, type, issuer, subject, audience (separate pills), roles, scopes (`scope`/`scp`/`scopes`/
  `permissions`, split on whitespace), `wid`/`wids`. **Claims** tab: a table with descriptions and readable times.
- **Verify signature** (`verifyJwt`, WebCrypto): HS256/384/512 with a text or base64 secret; RS/PS/ES 256/384/512 and
  EdDSA with a PEM (SPKI), JWK or JWKS (`kid` lookup) public key. Clear messages for `alg: none`, unsupported
  algorithms, PKCS#1 keys, certificates and private keys. Result: verified / invalid / needs key / unsigned / error.
- The sample token is built and HMAC-signed on click (`SAMPLE_SECRET = "jsonport-demo-secret"`), so it verifies and is
  never expired.

### 3.8 Docs, Changelog, footer

- **Docs:** a contents list, a card per tool, a privacy callout, a step-by-step section per tool written from the
  current behaviour, and sections on themes and storage. Fully themed.
- **Changelog:** hard-coded entries v2.2.0 (2026-12-06), v2.1.0, v2.0.0, v1.5.0, v1.0.0.
- **Footer:** on `/docs` and `/changelog`, "Made by Yesh Rajawat", "Source on GitHub" and the version (from
  `package.json`); on tool pages only the GitHub icon. Author and URL are constants at the top of `Footer.jsx`.

---

## 4. Theming

- **Switch:** Light / Dark / System in the header. System follows `prefers-color-scheme` live. The choice is saved;
  `index.html` applies it before first paint (no flash). `color-scheme` is set per theme so native controls and
  scrollbars match.
- **Variables** (`index.css`): `--bg-primary/secondary/tertiary`, `--text-main/muted`, `--accent`, `--border-color`;
  status colours `--danger*`, `--success*`, `--warning*`, `--info` with light and dark values; `--accent-icon`
  (tool icons: the accent in light, `#fdba74` in dark); JWT segment and JSON value colours.
- **Dark keeps the brand accent** `#c2410c` (orange text on navy is about 3.3:1, below the 4.5:1 guideline for small text).
- **Editors:** `monacoThemeFor(theme)` → `vs` or `jsonport-dark` (vs-dark with the app's navy background), registered
  by `defineMonacoThemes` as `beforeMount` on every editor.
- Four more themes (`forest`, `aurora`, `mint`, `sunset`) remain defined in CSS but are not offered in the switch.

---

## 5. Real examples through it

**A. Diff, the built-in sample, "Match items by key" = `id`** → `+3 added · −1 removed · ~4 changed · ↔1 moved`:
`~ version "2.0.0" → "2.1.0"`, `~ price 0 → "0" (number → string)`, `+ tags[0] "fast"`,
`~ owner.email …`, `↔ features[1] position 0 → 1`, `~ features[1].enabled false → true`, `+ features[2]`,
`− beta`, `+ license`. With the default alignment instead, the result is `+4 added · −2 removed · ~3 changed`: the
`diff` item, which both moved and changed, shows as a removal plus an addition. Text mode on the same input: 4 changed
blocks.

**B. Explore, lossless format.** `{"id":12345678901234567890,"p":1.10}` formats to two indented lines with both
numbers unchanged; `JSON.parse` would give `12345678901234567000` and `1.1`.

**C. URL Inspect.** `https://x.com/?q=a%26b%3Dc&n=1&name=Jane+Doe` → parameters `q = "a&b=c"`, `n = "1"`,
`name = "Jane Doe"`. Editing `q` to `x y` and adding `page=2` rebuilds
`…?q=x+y&tag=json&tag=csv&name=Jane+Doe&page=2#section-2` for the sample URL.

**D. String ⇄ JSON round trip.** JSON → String on the order sample gives
`"{\"orderId\":12345678901234567890,…,\"note\":\"Leave at the door\\nThanks!\"}"`; Swap → String → JSON gives back
the formatted JSON with `12345678901234567890` and `9.90` intact.

**E. Base64.** `QUJD` → `ABC`; `PDw_Pz8-Pg` → `<<???>>` with "URL-safe alphabet detected" and "Added missing =
padding"; a PNG `data:` URI → "PNG image", preview, hex dump, Download file.

**F. JWT.** Sample → "Signature verified" (HS256 with the demo secret), status "Not expired", roles `user`/`admin`,
scopes `api:read`/`api:write`.

---

## 6. Why it is this way — decisions

| Decision | Chosen | Over | Why | Confidence & source |
|---|---|---|---|---|
| Product shape | Multi-tool app with grouped rail | Single JSON page | "Unified 3-column IDE layout across all tools" | **direct**: Changelog 2.0/2.1 |
| Lossless JSON handling | Print from the `jsonc-parser` tree, reuse original text | `JSON.parse`/`stringify` | Big numbers and decimals were silently changed | **supported**: Explore, Diff, String ⇄ JSON all share `jsonTools` |
| Diff default | JSON (structural) mode | Text mode | The point of a JSON-specific diff tool | **direct**: the user chose "default to JSON mode" |
| CSV layout | Input above output, input folds after Convert | Side by side | Requested by the user | **direct** |
| CSV formula protection | On by default, numbers untouched | Off | OWASP CSV injection | **direct**: `jsonToCsv.js` comment |
| JWT layout | jwt.io-style two columns with the app theme | Previous panes | Requested by the user | **direct** |
| JWT verification | In-browser WebCrypto | Decode only | Signature check without sending keys anywhere | **supported** |
| Theme | Light / Dark / System; dark keeps the light accent; light icons in dark | Brighter dark accent | User asked not to change the colour theme in dark mode, and for light-coloured logos | **direct** |
| Footer | Name only on Docs/Changelog, GitHub icon elsewhere | Same footer everywhere | User's request | **direct** |
| Shared UI | `components/ui` | Per-tool copies | Copy/paste duplication across tools | **supported** |
| Logic in `utils/` with tests | Pure modules + Vitest | Logic inside components | Testable without a browser | **supported** |
| Roles/scopes under other claim names | Not implemented | Heuristic detection | User deferred it ("let not implement it now") | **direct** |
| Commit attribution | Commits authored by the user only | Co-author trailers | User's instruction | **direct** |

---

## 7. Non-functional

- **Privacy:** no `fetch`/XHR in `src/`. Monaco's own code is loaded from a CDN (jsDelivr) by `@monaco-editor/react`.
- **Performance (measured on 5.4 MB of JSON):** analyse 271 ms, search 19 ms, format 366 ms, all on the main thread;
  Explore debounces analysis (600 ms above 1 MB). CSV grid caps rendering at 1,000 rows; Explore's tree view is
  virtualised; Diff's change list renders at most 2,000 entries.
- **Browser APIs:** Clipboard (read needs permission; failures are reported), FileReader, Blob, TextEncoder/Decoder
  (`fatal`), `atob`/`btoa`, `URL`/`URLSearchParams`, WebCrypto `crypto.subtle`, `localStorage`/`sessionStorage`,
  `matchMedia`.
- **Quality gates:** `npm test` (Vitest, 200 tests in 8 files), `npm run lint` (clean), `npm run build`.

---

## 8. Known defects and gaps

1. **Monaco "Canceled" console noise.** Switching Diff from JSON to Text right after a comparison sometimes logs
   `Uncaught (in promise) Canceled` (monaco-editor#4702). Harmless; the page can't catch it because Monaco is loaded
   cross-origin. Bundling Monaco locally would allow filtering it.
2. **Main-thread analysis** of very large JSON (~270 ms at 5 MB) can make typing feel slow; a Web Worker is not used.
3. **Follow-on parse errors:** `jsonc-parser` may report extra errors after the first real one.
4. **SPA routing:** `/diff`, `/csv` … are `BrowserRouter` paths, so the host must rewrite unknown paths to
   `index.html`. `public/sitemap.xml` lists only `/`.
5. **Unused dependencies:** `@microlink/react-json-view` and `jsondiffpatch` are in `package.json` but never imported.
6. **Package name** is still `fastjson-devtool`.
7. ~~No `LICENSE` file~~: added (MIT, 2026 Yesh Rajawat).
8. **Dark accent contrast:** orange text on the dark background is about 3.3:1 (by choice, §6).
9. **Unexposed themes:** `forest`, `aurora`, `mint`, `sunset` are defined but unreachable from the UI.
10. **Not remembered:** CSV, Base64, URL, String ⇄ JSON and JWT inputs and options reset when you leave the tool.
11. **Diff results are read-only:** edits happen on the input stage.
12. **Changelog dates** for v1.x/v2.0/v2.1 were written before this branch and don't match git (e.g. first commit is
    2026-03-06, Changelog says v1.0.0 on 2026-04-01).
13. **HLD/LLD documents** (`jsonport_hld.docx`, `jsonport_lld.docx`) still describe v1.

---

## 9. What we don't know

- **The "reference design"** that early v2 comments mention: not in the repo.
- **Whether `jsonport.in` serves this branch**, and how production is built and deployed.
- **Whether the four extra themes should be offered or removed.**
- **Whether the Changelog's older dates are meant to be real.**

---

## 10. Source map

| Concern | Location |
|---|---|
| Shell, routes, error boundary | `src/App.jsx`, `src/components/ErrorBoundary.jsx` |
| Header, rail, footer | `src/components/GlobalHeader.jsx`, `NavigationRail.jsx`, `Footer.jsx` |
| Theme state and editor themes | `src/context/ThemeContext.jsx`, `src/context/theme.js`, `index.html` (pre-paint script) |
| Colours and highlights | `src/index.css` |
| Shared UI | `src/components/ui/index.jsx`, `SaveFileDialog.jsx`, `src/utils/fileName.js` |
| Explore | `JsonViewer.jsx`, `ContextPanel.jsx`, `JsonTreeView.jsx`; `utils/jsonTools.js` (`analyzeJson`, `printJson`, `repairJson`, `searchIndex`, `flattenTree`) |
| Diff | `JsonDiffViewer.jsx`; `utils/jsonDiff.js` (`diffJson`, `normalizeNumber`, `summarize`, `toJsonPatch`) |
| JSON to CSV | `JsonToCsvViewer.jsx`, `CsvGrid.jsx`; `utils/jsonToCsv.js` (`jsonToCsv`, `findArrayProperties`, `parseCsv`) |
| Base64 | `Base64Viewer.jsx`; `utils/base64.js` (`decodeBase64Input`, `encodeBytes`, `bytesToText`, `detectFileType`, `hexDump`) |
| URL | `UrlViewer.jsx`; `utils/url.js` (`encodeFullUrl`, `encodeComponent`, `decodeUrl`, `inspectUrl`, `rebuildUrl`, `paramsToJson`) |
| String ⇄ JSON | `StringJsonViewer.jsx`; `utils/stringJson.js` (`stringToJson`, `jsonToString`) |
| JWT | `JwtDecoder.jsx`; `utils/jwtDecoder.js` (`cleanToken`, `decodeJwt`, `deriveTokenStatus`); `utils/jwtVerify.js` (`verifyJwt`, `parsePublicKey`, `signHmacJwt`) |
| Docs, Changelog | `Docs.jsx`, `Changelog.jsx` |
| Tests | `src/utils/*.test.js` |

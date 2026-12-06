# JSONPort v2 — Specification (as built)

> Status: describes branch `v2.0` at commit `8ffca1c` ("add new features", 2026-08-21); the UI calls this **v2.1.0**.
> Source of truth: every file under `src/` (read in full), `package.json`, `package-lock.json`, git history
> (`master..v2.0`: `cf99470` v2 → `21f50c2` CSV → `8d8e919` JWT → `8ffca1c` new features), the in-app Changelog,
> and the HLD/LLD docs (not changed on this branch).
> Confidence tags on design decisions: **direct** (someone wrote the reason down), **supported** (several sources agree),
> **inferred** (my reading, hedged), **unknown** (looked, found nothing).

---

## 1. What it is

**In general terms:** a browser-only developer toolbox. You paste or load data, and each tool checks, converts or decodes it.

**Here:** v2 turns JSONPort from a single JSON viewer (master) into a **multi-tool app** with a shared layout:
a top header, a collapsible left navigation rail grouped by category, and a main area that changes with the route.
There is still no backend: every tool runs in the browser tab.

| Group (rail)     | Route          | Component                | One-line purpose                                              |
|------------------|----------------|--------------------------|---------------------------------------------------------------|
| Explore          | `/`            | `JsonViewer.jsx`         | Edit, validate, format/minify, line search, stats             |
| Explore          | `/diff`        | `JsonDiffViewer.jsx`     | Line-by-line text diff of two JSON inputs (same as master)    |
| Convert          | `/csv`         | `JsonToCsvViewer.jsx`    | JSON → CSV with flattening, delimiter, BOM, grid preview      |
| Decode & Encode  | `/base64`      | `Base64Viewer.jsx`       | Base64 encode/decode, UTF-8 or Latin-1                        |
| Decode & Encode  | `/url`         | `UrlViewer.jsx`          | URL encode/decode + URL-parts inspector                       |
| Decode & Encode  | `/string-json` | `StringJsonViewer.jsx`   | Parse a string to pretty JSON / JSON to one line              |
| Security         | `/jwt`         | `JwtDecoder.jsx`         | Decode a JWT's header, payload, signature, status, claims     |
| Header links     | `/docs`        | `Docs.jsx`               | Static "Getting Started" page                                 |
| Header links     | `/changelog`   | `Changelog.jsx`          | Static release notes (hard-coded)                             |

### What changed from master (v1) in one glance

| Area | master | v2.0 |
|---|---|---|
| Layout | Own header + toolbar per page, plain CSS (`App.css`) | Shared shell (`GlobalHeader` + `NavigationRail`), Tailwind utility classes + CSS-variable themes |
| Viewer: search | Index of **JSON paths** (`users[0].email`), copy-path | **Plain-text line search**; click jumps to the line. No paths, no copy-path |
| Viewer: repair | `jsonrepair` + repair-change list + highlights | **Removed** |
| Viewer: error marker | Red marker at the parse-error position | **Removed**: only the error message is shown |
| Viewer: stats | Recomputed on Validate/Format/etc. | Recomputed **live** on every change (in `ContextPanel`) |
| New tools | — | CSV, Base64, URL, String⇄JSON, JWT, Docs, Changelog |
| Dependencies | `jsonrepair` imported but missing | `jsonrepair` no longer imported; adds `lucide-react` (icons), `react-window` |

---

## 2. Overview — the parts

```
index.html ─► main.jsx ─► App.jsx
                            └─ ThemeProvider (context/ThemeContext.jsx: theme in localStorage → <html data-theme>)
                                └─ BrowserRouter
                                    ├─ GlobalHeader      (brand, links to /docs, /changelog)
                                    ├─ NavigationRail    (grouped tool buttons, collapse 256px ↔ 64px, "v2.1.0")
                                    └─ <main> Routes     (one tool component per route, see table above)

pure logic:   utils/jsonToCsv.js   (jsonToCsv, jsonTextToCsv, parseCsv, __testing export)
              utils/jwtDecoder.js  (decodeJwt, deriveTokenStatus, formatUnixTime, formatDurationFromNow,
                                    extractScopes, extractWids)
shared UI:    ContextPanel.jsx (Viewer's right panel), CsvGrid.jsx (CSV table)
styling:      index.css (Tailwind + 6 themes as CSS variables), App.css (still used by the Diff page only)
```

**Each tool owns its own state** (`useState` inside the component). Nothing is shared between tools, and moving to
another route unmounts the tool, so its input is lost.

**Dead or unwired code on this branch:**

| Item | State |
|---|---|
| `ActionToolbar.jsx` | Generic toolbar (with a Code/Tree toggle). Never imported; each tool writes its own buttons. Its toggle reads `actions.viewMode` from an array, which would always be `undefined`. |
| `VirtualJsonTree.jsx` | Rewritten tree view, never imported. It looks for `FixedSizeList`, which `react-window` v2 (the installed `2.2.7`) no longer exports, so it would show its own "List component not found" error. |
| `workers/jsonWorker.js` | Unchanged from master; never started. |
| Theme switching | `ThemeContext` supports `light, dark, forest, aurora, mint, sunset`, but **no UI calls `updateTheme`**. The theme can only change by editing `localStorage["jsonport-theme"]`. |
| `@microlink/react-json-view`, `jsondiffpatch` | Still in `package.json`, still never imported. |

---

## 3. Functional spec, tool by tool

### 3.1 Explore — JSON Viewer (`/`)

State: `jsonText`, `jsonStatus` (`unknown|valid|invalid`), `errorMessage`, `searchResults` (`{line, content}[]`).

| Action | Behaviour |
|---|---|
| Upload | Hidden `<input type=file accept=".json">` → FileReader → `jsonText`; status `unknown`. |
| Sample | `{users:[Alice, Bob]}` pretty-printed; status `valid`. |
| Validate | `JSON.parse`; on success status `valid`; on failure status `invalid` + `err.message`. No marker, no cursor jump. |
| Format / Minify | Parse → `stringify(…, null, 2)` / `stringify(…)`. |
| Copy | Clipboard write, no feedback. |
| Download | Parses first; saves `data.json`; on failure sets "Fix JSON before downloading". |
| Clear | Empties text, message, status. |
| Editor edit | Sets text, status `unknown`, clears message. |

**Right panel (`ContextPanel`):**
- *Search*: on each keystroke, `jsonText.split("\n")`, case-insensitive `includes`, results `{line, trimmed content}`.
  Clicking a result reveals and positions the cursor on that line. Search state lives in the panel; results live in
  the parent and are **not** refreshed when the text changes.
- *Statistics*: a `useEffect` on `jsonText` parses on every change and shows Size (UTF-8 bytes via `Blob`), Objects,
  Arrays, Depth (primitives count as a level, as in master). If the text doesn't parse, the **previous numbers stay**.
- *Validation*: shows "Valid JSON" / "Invalid JSON" + message / "Awaiting validation". It shows the status of the last
  button press, not the live text (an edit resets it to "Awaiting").

### 3.2 Explore — Diff (`/diff`)

Logic is unchanged from master (raw-text `diffLines`, change list, Prev/Next, Edit/Find Diff). Only its own header was
removed, since the shell header replaces it. It is the only tool still styled with `App.css`, through the import
`"../app.css"`; the file on disk is `App.css` (see §8).

### 3.3 Convert — JSON → CSV (`/csv`, `utils/jsonToCsv.js`)

Layout: Monaco JSON input (left), `CsvGrid` preview (centre), collapsible options panel (right).

**Pipeline when you press Convert:**

1. `JSON.parse(text)`. On failure the error message shows in the red bar.
2. `extractRows`: a top-level array is used as it is. An object with **exactly one** array property uses that array
   (source `property "x"`). Any other object becomes one row (`single object (wrapped)`).
3. Keep only plain-object rows (primitives and nested arrays are dropped). If none are left: `no object rows found`.
4. Flatten each row: nested objects become `a.b.c` keys; arrays of primitives/null are joined with `"; "`; arrays with
   any object are stored as compact JSON; null/undefined become `""`.
5. Headers = the union of keys in first-seen order.
6. Build the CSV: every cell is quoted, `"` is doubled (RFC 4180), the chosen delimiter (`, ; \t |`) is used, `\n`
   ends each line, and a BOM is added if that option is ticked.
7. The UI parses its own CSV back (`parseCsv`) to fill the grid; the headers come from step 5.

Copy (shows "CSV copied" or "Clipboard access denied"), Download (`data.csv`, `text/csv;charset=utf-8`; refuses
before a conversion), Sample (3 users with nested address and tags), Clear.
Changing the delimiter or BOM option does **not** re-convert: you have to press Convert again.

### 3.4 Decode & Encode — Base64 (`/base64`)

Encode/Decode tabs, each with its own input. The output updates as you type (`useMemo`).
- **Encode:** text → bytes (UTF-8 via `TextEncoder`, or Latin-1 as `charCode & 0xff`) → `btoa`.
- **Decode:** strip whitespace, pad with `=`, `atob`, then bytes → text (UTF-8 without the `fatal` flag, or Latin-1).
  An invalid string shows "Input is not valid Base64."
- **"Auto-detect Base64URL"** (on by default): really a **gate**. Input is decoded only if it uses the Base64 alphabet,
  is at least 4 characters, and contains at least one of `+ / = _ -`. Otherwise the output is empty.
  It does not convert `-`/`_` to `+`/`/`.
- The "Variant" select has one fixed option (RFC 4648); Swap moves the output into the other tab's input; Paste reads
  the clipboard; Load sample: `Hello, JSONPort!` ⇄ `SGVsbG8sIEpTT05Qb3J0IQ==`.

### 3.5 Decode & Encode — URL (`/url`)

- **Encode:** "Full URL" uses `encodeURI`; "Component" uses `encodeURIComponent`.
- **Decode:** `decodeURIComponent` (malformed input shows "Input is not a valid URL-encoded string.").
- **Inspect** sub-tab (decode only): `new URL(decoded)` → protocol, host, hostname, port, path, and a table of
  query parameters. It parses the **decoded** string.
- Samples: `https://example.com/search?q=hello world&sort=asc` / its fully component-encoded form.

### 3.6 Decode & Encode — String ⇄ JSON (`/string-json`)

- **String → JSON:** `JSON.parse(input)` → `JSON.stringify(…, null, 2)`, plus a line count. Parse errors are shown.
- **JSON → String:** `JSON.parse(input)` → `JSON.stringify(parsed)` (one line). If "Escape special characters" is
  unticked, `\n \t \" \\` are un-escaped in what is shown. The **"Minify JSON" checkbox has no effect**
  (`minify ? 0 : 0`).
- Swap: moves the pretty output into the other mode, or re-stringifies the JSON input.

### 3.7 Security — JWT Decoder (`/jwt`, `utils/jwtDecoder.js`)

Everything is recomputed from the `token` string as you type; the "Decode JWT" button only trims it.

1. `decodeJwt`: trim, split on `.`. It needs **exactly 3** parts (so a JWE with 5 parts, or an unsigned token with an
   empty third part such as `a.b.`, is rejected or shown with an empty signature). base64url → base64 (padding is added;
   a length that leaves remainder 1 is an error) → `atob` → UTF-8 → `JSON.parse`. A header that won't parse is
   reported first, then the payload. The signature is kept as raw text. **The signature is never verified** (stated in
   the code and the UI).
2. `deriveTokenStatus`: if `exp` is a number, the token is *expired* when `now >= exp`, otherwise *active*, and
   **nbf is not checked in that case**. Only when there's no `exp`: `nbf` in the future → *not yet valid*.
   `active === false` → *inactive*. Anything else → *active*.
3. Display: read-only Monaco panes for header and payload (pretty-printed), the signature text, Token Status
   (iat/nbf/exp as UTC, remaining time or "expired … ago"), Token Information (alg, typ, iss, aud, sub, jti),
   Important Claims (sub, roles, scopes, wid/wids, iss, aud), Permissions Overview.
4. Claim normalisation: scopes come from the first non-empty of `scope`, `scp`, `scopes` (array, or a string split on
   whitespace/commas); wids come from the `wids` array or a single `wid` string; roles come from `roles`, with a single
   value wrapped into an array.

Load from file (`.jwt,.txt`), Load Sample Token, Clear, Copy Full Token, per-pane Copy buttons.
A banner says "Your token stays in your browser."

### 3.8 Docs and Changelog

- **Docs:** a static four-step guide (paste/upload, validate, format/minify, download/copy). Its buttons are
  decoration with no handlers. It is styled with fixed white/blue colours (ignores the theme) and describes a
  drag-and-drop area and `.txt` support that the Viewer doesn't have.
- **Changelog:** a hard-coded list of v2.1.0, v2.0.0, v1.5.0 and v1.0.0 entries. The "Load more history" button does nothing.

---

## 4. Theming

`index.css` defines seven variables (`--bg-primary/secondary/tertiary`, `--text-main`, `--text-muted`, `--accent`,
`--border-color`) for six themes, selected by `<html data-theme=…>`. The tools use them through Tailwind classes such
as `bg-[var(--bg-secondary)]`. What doesn't follow the theme:
- Every Monaco editor is hard-coded to `theme="vs"` (light), even in dark themes.
- `--accent-soft` and `--accent-border` are used in many places but never defined, so the orange `rgba` fallbacks
  always apply.
- Status colours (green/red/slate Tailwind classes), the Docs page, and the Diff page (`App.css`) use fixed colours.

---

## 5. Real examples through it

**A. CSV: the built-in sample** (`JsonToCsvViewer.jsx:17-46`), comma delimiter, no BOM. Worked by hand from the code.

| Step | Result |
|---|---|
| `extractRows` | top-level array, 3 rows → source `top-level array` |
| flatten row 1 | `id:"1", name:"Alice Johnson", email:…, active:"true", address.city:"Seattle", address.zip:"98101", tags:"admin; beta"` |
| row 3 | `name:"Carol, Jr."` (contains the delimiter), `tags:""` (empty array → empty string) |
| headers | `id, name, email, active, address.city, address.zip, tags` (7) |
| CSV line 1 / 4 | `"id","name",…,"tags"` / `"3","Carol, Jr.","carol@example.com","true","Berlin","10115",""` |
| UI | green bar "Converted 3 row(s) using top-level array.", grid 3 × 7 (columns A–G), right panel lists the 7 headers |

Edges: `{"users":[…], "admins":[…]}` has two array properties, so the **whole object becomes one row** with both
arrays stored as JSON text. And `{"a": {}}` gives a row with no keys at all: an empty nested object adds no column.

**B. JWT: the built-in sample token** (`JwtDecoder.jsx:33-61`).

| Step | Result |
|---|---|
| split | 3 parts; header `{"alg":"HS256","typ":"JWT"}`, payload has `sub, name, roles, scope, wid, iat, nbf, exp, iss, aud` |
| status | `exp` = 1719581200 = **2024-06-28 13:26:40 UTC**, which is in the past, so the sample always shows **Expired** ("expired 891 days … ago" as of Dec 2026) |
| claims | roles `user, admin`; scopes `api:read, api:write` (from the `scope` array); wid shown; no `wids` row |
| signature | `Sf1KxwRJsMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c`: a fixed string, not a real HS256 signature of this header and payload |

Edge: a payload with `exp` an hour from now and `nbf` tomorrow shows **Active**, because `nbf` is only checked
when there is no `exp`.

**C. URL decode + inspect, edge case.** Input `https%3A%2F%2Fx.com%2F%3Fq%3Da%2526b`
→ decoded `https://x.com/?q=a%26b` → Inspect shows `q = a&b`, which is right. But input `https://x.com/?q=a%26b`
(already a URL) is decoded **first** to `https://x.com/?q=a&b`, so Inspect shows **two** parameters (`q=a`, `b=`).
Decoding before parsing changes what the query means.

**D. String ⇄ JSON, edge case.** The tips say "Supports escaped JSON strings". But pasting a *quoted, escaped*
string such as `"{\"a\":1}"` parses to a JS **string**, and the output is that string again in quotes. It is never
unwrapped into the object `{ "a": 1 }`. What this tool really does is prettify and minify.

**E. Base64, edge case.** `QUJD` is valid Base64 for `ABC`, but it contains none of `+ / = _ -`. With auto-detect on,
the output is **empty**, yet the status box still says "Decoded successfully". Untick auto-detect and you get `ABC`.

---

## 6. Why it is this way — decisions

| Decision | Chosen | Over | Why | Confidence & source |
|---|---|---|---|---|
| Product shape | Multi-tool "IDE" with grouped nav rail | Single JSON page | "Unified 3-column IDE layout across all tools"; rail grouping "to mirror the reference design and to make the rail scale as more tools are added" | **direct**: Changelog v2.0/2.1, `NavigationRail.jsx:16-21` |
| Visual design | Copy a reference design | Original design | Comments repeatedly mention "the reference" / "reference image" (JWT sample, privacy banner, Base64 toolbar, Docs "based on the provided design") | **direct** that a reference existed; the reference itself was **not found** in the repo |
| Styling | Tailwind + CSS-variable themes | `App.css` (v1) | "Theme-aware color tokens (CSS variables)" | **direct** for intent: Changelog 2.1.0. Why there's no theme picker: **unknown** |
| Processing location | All client-side | Server | JWT banner and Docs "never uploaded to our servers"; README Privacy | **supported** |
| JWT signature | Decode only, never verify | Verify with a key | "decoding JWTs and verifying JWTs are separate concerns" | **direct**: `jwtDecoder.js:6-8` |
| Scope/wid handling | Accept `scope`/`scp`/`scopes`, `wids`/`wid` | One claim name | Azure AD uses `scp`/`wids`, Auth0/OIDC use `scope` | **direct**: `jwtDecoder.js:199-237` |
| CSV quoting | Quote every cell | Quote only when needed | "simpler and unambiguous for any delimiter" | **direct**: `jsonToCsv.js:82-89` |
| CSV headers | Union of keys, first-seen order | Sorted / first row only | "more user-friendly" | **direct**: `jsonToCsv.js:152` |
| CSV logic as a pure module | `utils/jsonToCsv.js` with a `__testing` export | Logic inside the component | "framework-agnostic … reused by … workers, Node scripts" | **direct** for intent (`jsonToCsv.js:4-5`); no tests exist yet |
| Viewer search by text line | Line `includes` | v1 JSON-path index | Not written down. The v2 commit removed path search, repair and markers together | **unknown**. Also **inferred**: dropped in the UI rewrite rather than on purpose, since the Changelog doesn't mention removing them |
| Repair removed | — | `jsonrepair` | Not written down | **unknown** (fixes v1's missing-dependency build break as a side effect) |

---

## 7. Non-functional

- **Privacy:** no `fetch`/XHR anywhere in `src/`. Data never leaves the tab. (Monaco may still load its own code
  from a CDN by default, as on master.)
- **Performance:** all work runs on the main thread. The Viewer re-parses on every keystroke for stats; Base64, URL,
  String and JWT re-run on every keystroke. The CSV grid renders every row (no virtualisation).
- **Browser APIs:** Clipboard read/write (Paste needs permission), FileReader, Blob, TextEncoder/Decoder,
  `atob`/`btoa`, `URL`, `localStorage`.
- **Version labels:** `package.json` says `2.1.0` and the rail shows `v2.1.0`; the package name is still `fastjson-devtool`.

---

## 8. Known defects and gaps (from reading the code; nothing was run)

**Build / platform**
1. `JsonDiffViewer.jsx:5` still imports `"../app.css"` but the file is `App.css`. That should break a build on Linux
   (case-sensitive) CI.
2. `/csv`, `/jwt` etc. are `BrowserRouter` paths, so a refresh or deep link 404s on a static host without a SPA
   rewrite. `sitemap.xml` still lists only `/`.

**Regressions vs master**
3. Viewer lost JSON-path search, copy-path, repair and error-position markers. None of this is mentioned in the
   Changelog, and the README still advertises path search and copy-path.

**Behaviour**
4. Viewer search results are stale after edits; stats keep the last valid numbers when the text becomes invalid.
5. JWT: `nbf` is ignored when `exp` exists (§5B). `Pill` colours build `"var(--accent)1a"`, which isn't valid CSS, so
   pill backgrounds and borders are dropped. `aud` as an array shows as joined text.
6. Base64: the auto-detect gate hides valid input and still reports success (§5E). It doesn't actually handle
   Base64URL. The "Variant" select does nothing.
7. URL: Inspect decodes before parsing, which can change query meaning (§5C). `+` is not treated as a space.
8. String ⇄ JSON: the "Minify" checkbox does nothing. "Supports escaped JSON strings" isn't true (§5D). Unticking
   "Escape special characters" produces text that is no longer valid JSON.
9. CSV: an object with 2+ array properties becomes one row (§5A). Changing the delimiter needs a re-convert. With BOM
   on, `parseCsv` keeps the BOM in the first header cell (the grid uses the other header list, so it isn't visible).
10. Theme: no switcher; Monaco is always light; `--accent-soft`/`--accent-border` are undefined.
11. Docs and Changelog: Docs shows non-working buttons and features that don't exist (drag & drop, `.txt`). Changelog
    dates disagree with git (it says v1.0.0 was 2026-04-01 and Diff came in v1.5.0 on 2026-05-12; git shows first
    commit 2026-03-06 and diff 2026-05-30). The 2.1.0 notes leave out JSON → CSV (commit `21f50c2`).
12. Navigation and "Load more history" buttons with no handler; tool state is lost when switching tools.

**Hygiene:** unused `ActionToolbar`, `VirtualJsonTree` (broken against react-window v2), `jsonWorker`, two unused
dependencies; `Card`/`Tabs`/`CopyButton`/`PasteButton`/`CharCount` are copy-pasted across 3–4 tool files; unused imports
(e.g. `useRef`/`editorRef` in the CSV tool, icons in several files, `navigate` in Diff); no tests despite the
`__testing` export.

---

## 9. What we don't know

- **The "reference design"** that many comments point to: not in the repo. Only the author can supply it.
- **Whether dropping repair, path search and markers was intentional.** The commit is just "v2", and nothing explains it.
- **Whether themes are meant to be user-selectable.** Six themes are defined, and nothing switches between them.
- **How production is built and deployed** for this branch (see §8.1–2), and whether `v2.0` is live at jsonport.in.
- **Whether the Changelog dates are meant to be real.** They don't match git.
- **The HLD/LLD docs** still describe v1 only (repair, path index). They weren't updated on this branch.

---

## 10. Source map

| Concern | Location |
|---|---|
| Shell & routes | `src/App.jsx:19-50` |
| Themes | `src/context/ThemeContext.jsx`, `src/index.css:5-64` |
| Navigation groups | `src/components/NavigationRail.jsx:28-60` |
| Viewer actions / search | `src/components/JsonViewer.jsx:31-170` |
| Viewer stats & validation panel | `src/components/ContextPanel.jsx:27-150` |
| CSV conversion | `src/utils/jsonToCsv.js:35-175` |
| CSV parse-back | `src/utils/jsonToCsv.js:185-247` |
| CSV UI / grid | `src/components/JsonToCsvViewer.jsx:109-132`, `src/components/CsvGrid.jsx` |
| Base64 | `src/components/Base64Viewer.jsx:25-77, 180-197` |
| URL | `src/components/UrlViewer.jsx:21-55, 152-173` |
| String ⇄ JSON | `src/components/StringJsonViewer.jsx:126-187` |
| JWT decode / status / claims | `src/utils/jwtDecoder.js:72-249` |
| JWT UI | `src/components/JwtDecoder.jsx:189-253` |
| Diff | `src/components/JsonDiffViewer.jsx:18-82` |

# ⚓ JSONPort

**Explore • Compare • Convert • Decode JSON**

JSONPort is a set of browser-based tools for working with JSON: explore and fix it, compare two documents,
convert it to CSV, and decode the formats it often travels in (Base64, URLs, escaped strings and JWTs).
Everything runs in your browser; nothing you paste is uploaded.

**Live demo:** https://jsonport.in

![Explore: search by key, value or path, with live validation and statistics](docs/screenshots/explore.png)

---

## ✨ Tools

### Explore

View, validate, format, search and repair JSON in a Monaco (VS Code) editor.

- **Live validation** with line and column for every problem; click a problem to jump to it. Duplicate keys get a warning.
- **Repair JSON** fixes trailing commas, single quotes, unquoted keys, comments and missing brackets, and highlights every change.
- **Lossless formatting:** Format and Minify keep numbers and strings exactly as written (`12345678901234567890` and `1.10` stay as they are). Choose 2 or 4 spaces or tabs, and optionally sort keys.
- **Mask secrets** replaces passwords, tokens, client secrets, API/access keys, private keys and similar fields with `"********"` (any spelling: `accessToken`, `access_token`…), so the JSON is safe to share. Add your own key names under Options.
- **Search** keys, values or paths such as `users[0].email`, and copy the path of any match.
- **Tree view** with expand/collapse, level shortcuts, Copy path and Show in code.
- **Statistics:** size, lines, objects, arrays, keys and depth.
- Upload or drag and drop files; download with a file name of your choice.

![Explore tree view in dark mode](docs/screenshots/explore-dark.png)

### XML

- **Well-formedness check** as you type: unclosed or mismatched tags, duplicate attributes, unquoted values, a bare `&` or `<`, unknown entities, more than one root. Every problem has a line and column; click to jump to it.
- **Safe formatting:** Format and Minify only change whitespace between tags. Text, mixed content (`<p>Hi <b>you</b></p>`), `xml:space="preserve"`, comments, CDATA and quote styles are kept. Optionally sort attributes; elements are never reordered.
- **Mask secrets** in elements (`<password>`, `<wsse:Password>`), attributes (`apiKey="…"`) and key/value pairs (`<add key="ClientSecret" value="…"/>`).
- **Search and Tree view** with XPath-style paths such as `/Envelope/Body/order/item[2]/@sku`.
- **Statistics:** size, lines, elements, attributes, text nodes, comments, namespaces and depth.
- **XML to JSON** with a live preview: attributes as `@id`, `_id` or `id`, repeated elements as arrays, optional number/boolean detection that keeps every digit, and an always-array mode for a stable shape. Open the result in Explore, copy it or download it.
- Paste XML into Explore and it offers to open it here.

### Diff

Compare two JSON documents.

- **JSON mode** (default) compares the data, not the text: formatting and key order are ignored, and changes are listed by path (`owner.email: "a@x" → "b@x"`). Type changes such as `"1"` → `1` are flagged.
- **Arrays:** items are aligned so one insertion doesn't make every later item look changed, or **matched by a key** such as `id` to show moved items.
- **Text mode** compares line by line, with an ignore-whitespace option and side-by-side or inline views.
- Jump between changes on both sides; **Copy summary** or **Copy JSON Patch** ([RFC 6902](https://datatracker.ietf.org/doc/html/rfc6902)).
- Each side is validated as you type and can be repaired, opened from a file, swapped or formatted.

![Diff in JSON mode, matching array items by id](docs/screenshots/diff.png)

### JSON to CSV

- Converts JSON arrays to CSV and shows them as a table; the input folds away after Convert.
- Nested objects become columns like `address.city`; lists are joined or kept as JSON. Both separators are configurable.
- Choose which array becomes the rows when there are several.
- Tick or untick columns; unticked ones are left out of the preview, Copy and Download.
- **Formula protection** stops spreadsheet apps from running cells that start with `=`, `+`, `-` or `@`.
- Optional UTF-8 BOM for Excel; downloads ask for a file name.

![JSON to CSV](docs/screenshots/json-to-csv.png)

### JWT Decoder

- Paste a token (`Bearer …`, `Authorization:` headers and quotes are cleaned up); header, payload and signature are colour-coded.
- **Token status:** expiry, not-before and issued-at, with live countdowns and warnings for odd timestamps.
- Summary of algorithm, issuer, subject, audience, roles and scopes, plus a Claims table that explains each claim.
- **Signature verification** in the browser (WebCrypto): HS256/384/512 with a secret, and RS, PS, ES and EdDSA with a PEM, JWK or JWKS public key.

![JWT Decoder with a verified signature](docs/screenshots/jwt-decoder.png)

### Base64

- Encode text or any file (choose or drag and drop); standard or URL-safe alphabet, 76-column wrapping, or a `data:` URI.
- Decode standard Base64, Base64URL, missing padding, line breaks and `data:` URIs, with exact error positions.
- Decoded files are recognised (PNG, JPEG, PDF, ZIP and more) with an image preview, hex view and download.
- Decoded JSON is pretty-printed and can be opened in Explore.

![Base64 decoding a PNG image](docs/screenshots/base64.png)

### URL

- **Encode** a full URL (keeps its structure and existing `%`-escapes, converts international domains to punycode) or a single component (optional strict RFC 3986 and `+` for spaces).
- **Decode** with `+` handled as a space in query strings, exact error positions, and detection of double-encoded input.
- **Inspect** every part of a URL; edit its query parameters and rebuild the URL, or copy the parameters as JSON.

![URL Inspect with editable query parameters](docs/screenshots/url.png)

### String ⇄ JSON

- **String → JSON** extracts the JSON from a string, as found in logs, databases and API fields: quoted (`"{\"a\":1}"`), escapes without quotes, single-quoted, or escaped more than once.
- **JSON → String** produces an escaped string literal, with options to minify first, drop the outer quotes or write ASCII only.
- Numbers and strings are kept exactly; results can be swapped back or opened in Explore.

### Also

- **Light, Dark and System themes**, switchable from the header.
- **Name this tab:** give a browser tab a name and colour so several JSONPort tabs are easy to tell apart. The name leads the tab title and the colour shows in the tab icon.
- In-app **Docs** and **Changelog**.

---

## 🔒 Privacy

All processing happens locally in your browser.

- Nothing you paste, type or open is sent to a server.
- Explore and XML (optional) and Diff keep your text in the current browser tab only (`sessionStorage`), cleared when the tab closes.
- Your theme and a few tool options are saved in `localStorage`.

---

## 🛠 Tech Stack

- [React 19](https://react.dev) and [Vite 7](https://vite.dev)
- [Tailwind CSS](https://tailwindcss.com) with CSS-variable themes
- [Monaco Editor](https://microsoft.github.io/monaco-editor/) via `@monaco-editor/react`
- [`jsonc-parser`](https://github.com/microsoft/node-jsonc-parser) for lossless parsing, [`jsonrepair`](https://github.com/josdejong/jsonrepair), [`diff`](https://github.com/kpdecker/jsdiff)
- [`react-window`](https://github.com/bvaughn/react-window) for the tree view, [`lucide-react`](https://lucide.dev) icons
- [Vitest](https://vitest.dev) for tests

---

## 📦 Getting Started

```bash
git clone https://github.com/yeshrajawat/jsonport.git
cd jsonport
npm install
npm run dev
```

Then open http://localhost:5173.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm test` | Run the unit tests (Vitest) |
| `npm run lint` | Lint with ESLint |
| `npm run build` | Build for production into `dist/` |
| `npm run preview` | Preview the production build |

### Project layout

```
src/
  components/      One component per tool, plus the app shell (header, sidebar, footer)
  components/ui/   Shared UI pieces (cards, tabs, copy/paste buttons, notes)
  utils/           Tool logic with tests: jsonTools, xmlTools, jsonDiff, jsonToCsv, jwtDecoder, jwtVerify, base64, url, stringJson
  context/         Theme state
docs/screenshots/  Images used in this README
```

---

## 🌐 Deployment

JSONPort is a static site: `npm run build` produces a `dist/` folder that can be served by any static host
(Vercel, Netlify, GitHub Pages and so on). Because the app uses client-side routing, configure the host to serve
`index.html` for unknown paths.

The repository is set up for Cloudflare Workers: `wrangler.jsonc` publishes `dist/` and handles those paths, and
`public/_headers` sets caching.

---

## 💡 Ideas

- Fetch JSON from an API URL
- JSON Schema validation

---

## ⭐ Contributing

Contributions are welcome. Feel free to open an issue or submit a pull request.

---

## 📄 License

[MIT](LICENSE) © 2026 Yesh Rajawat

---

## 👨‍💻 Author

Made by **Yesh Rajawat** · [github.com/yeshrajawat/jsonport](https://github.com/yeshrajawat/jsonport)

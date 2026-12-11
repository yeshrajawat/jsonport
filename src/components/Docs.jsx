import React from "react";
import { Link } from "react-router-dom";
import {
  CheckCircle,
  ArrowLeftRight,
  Table,
  Lock,
  Link2,
  Code2,
  Key,
  ShieldCheck,
  Palette,
  ArrowRight,
  BookOpen,
  Tag,
  CodeXml,
} from "lucide-react";

/* ---------- Content ---------- */

const TOOLS = [
  {
    id: "explore",
    path: "/",
    icon: CheckCircle,
    name: "Explore",
    summary: "View, validate, format, search and repair JSON.",
    steps: [
      "Paste or type JSON, use Upload, or drop a .json file onto the editor. Sample loads an example.",
      "Validation runs as you type. Problems are listed with line and column in the Validation panel; click one to jump to it. Duplicate keys get a warning, because only the last one counts.",
      "Repair JSON fixes common mistakes: trailing commas, single quotes, missing quotes around keys, comments and missing brackets. Every change is highlighted in the editor and listed under Repairs, so you can check it.",
      "Format and Minify keep numbers and strings exactly as written: 12345678901234567890 and 1.10 stay as they are. Choose the indent and whether to sort keys under Options.",
      "Mask replaces secret values with \"********\" so the JSON is safe to share: passwords, access and refresh tokens, client secrets and assertions, API and access keys, private and RSA keys, cookies and similar names, in any spelling (accessToken, access_token, ACCESS-TOKEN). Fields such as token_type and expires_in are left alone. Add your own key names under Options → Extra keys to mask. Masked values are listed in the panel; Ctrl+Z (⌘Z) undoes it.",
      "Search finds keys, values or paths such as users[0].email. Click a result to select it in the editor.",
      "Tree switches to a collapsible tree. Expand all, collapse all, or open a few levels, then Copy path or Show in code for the selected node.",
    ],
    tip: "With \"Keep my JSON while I use other tools\" on, your JSON stays when you visit another tool. It is kept only in this browser tab and cleared when you close it.",
  },
  {
    id: "diff",
    path: "/diff",
    icon: ArrowLeftRight,
    name: "Diff",
    summary: "Compare two JSON documents.",
    steps: [
      "Put the original on the left and the changed version on the right: paste, type, Open a file or drop one on either side. Each side is validated as you type and can be repaired.",
      "Compare in JSON mode (the default) to compare the data itself. Formatting and key order are ignored, and changes are listed by path, for example owner.email: \"a@x\" → \"b@x\". Type changes such as \"1\" → 1 are flagged.",
      "Arrays: by default, inserting an item doesn't make every later item look changed. Choose Match items by key (for example id) to pair items by that key and see items that moved, or Compare by position.",
      "Text mode compares line by line, exactly as written. You can ignore leading and trailing whitespace and switch to an inline view.",
      "Click a change, or use the arrows, to jump to it on both sides. Copy summary copies the list; Copy JSON Patch copies a standard RFC 6902 patch that turns the left document into the right one.",
    ],
    tip: "Format both (optionally sorting keys) before a Text comparison to remove differences that are only formatting.",
  },
  {
    id: "xml",
    path: "/xml",
    icon: CodeXml,
    name: "XML",
    summary: "View, validate, format, search and mask XML, and convert it to JSON.",
    steps: [
      "Paste or type XML, use Upload, or drop a .xml file (also .svg, .xsd, .wsdl, .plist, .config…) onto the editor. Sample loads a SOAP-style example.",
      "Validation checks that the XML is well-formed as you type: unclosed or mismatched tags, duplicate attributes, unquoted attribute values, a bare & or < and unknown entities, more than one root element, and text outside the root. Each problem has a line and column; click it to jump there. Schemas (XSD, DTD) are not checked.",
      "Format puts each child element on its own line with the indent chosen under Options. Text is never changed: an element holding text, including mixed text and tags such as <p>Hi <b>you</b></p>, is kept exactly as written inside, and so is anything under xml:space=\"preserve\". Comments, CDATA, the <?xml?> declaration and quote styles are kept.",
      "Minify removes only the whitespace between tags. Sort attributes when formatting (under Options) puts namespace declarations first, then the other attributes by name; child elements are never reordered, because their order matters in XML.",
      "Mask replaces secret values with ******** so the XML is safe to share: the text of elements such as <password> or <wsse:Password>, attributes such as apiKey=\"…\", and name/value pairs such as <add key=\"ClientSecret\" value=\"…\"/> or <entry key=\"token\">…</entry>. It uses the same names as Explore, and the same Extra keys to mask. Ctrl+Z (⌘Z) undoes it.",
      "Search finds element and attribute names, values and text, or paths such as order/item[2]/@sku. Paths are XPath-style: a name that repeats among its siblings gets a [n] number, starting at 1.",
      "Tree shows elements with their @attributes, text, CDATA and comments. Expand all, collapse all, or open a few levels, then Copy path or Show in code.",
      "To JSON converts the XML, with a live preview. Each element becomes a key; attributes become @keys (or _keys, or plain keys); an element that repeats becomes an array; text next to attributes or child elements goes under #text. You can turn \"42\" and \"true\" into a number and a boolean (every digit is kept, and values such as 007 stay text), put every element in an array so the shape never changes, and keep text untrimmed. Comments and processing instructions are left out. Then Open in Explore, Copy JSON or Download .json.",
    ],
    tip: "Pasted XML into Explore by mistake? Explore notices and offers Open in XML, which moves the text over.",
  },
  {
    id: "csv",
    path: "/csv",
    icon: Table,
    name: "JSON to CSV",
    summary: "Turn JSON arrays into a spreadsheet-ready CSV file.",
    steps: [
      "Paste or upload JSON and click Convert. The input folds away and the CSV appears as a table; click the input bar to edit again.",
      "Nested objects become columns such as address.city. Lists of plain values are joined (\"admin; beta\"); lists of objects are kept as compact JSON. Both separators can be changed under Conversion options.",
      "If the JSON has several arrays, choose which one becomes the rows.",
      "Protect against formulas (on by default) stops spreadsheet apps from running cells that start with = + - or @. Numbers like -5 are left alone.",
      "Under Columns, untick any column you don't want; the preview, Copy and Download leave it out. All and None tick or untick every column.",
      "Download asks for a file name. Turn on Include UTF-8 BOM if Excel shows accented characters incorrectly.",
    ],
    tip: "The table previews the first 1,000 rows; Copy and Download always include every row.",
  },
  {
    id: "base64",
    path: "/base64",
    icon: Lock,
    name: "Base64",
    summary: "Encode and decode Base64 text and files.",
    steps: [
      "Encode text, or switch the input to File (or drop a file) to encode any file.",
      "Options: UTF-8 or Latin-1 text, the standard or URL-safe alphabet, line wrapping at 76 characters for email, or output as a data: URI for HTML and CSS.",
      "Decode accepts standard Base64, Base64URL, missing padding, line breaks and data: URIs, and tells you what it cleaned up. Errors say which character is wrong and where.",
      "Decoded files are recognised (PNG, JPEG, PDF, ZIP and more) and shown with their size, an image preview and a hex view. Download file saves them.",
      "Decoded JSON is pretty-printed; Open in Explore takes it straight there.",
    ],
    tip: "Base64 is encoding, not encryption: anyone can decode it.",
  },
  {
    id: "url",
    path: "/url",
    icon: Link2,
    name: "URL",
    summary: "Encode and decode URLs, and inspect their parts.",
    steps: [
      "Encode with Full URL to keep the URL's structure (: / ? # & =) and any %-escapes already in it; international domains are converted to their ASCII (punycode) form. Use Component for a single value, such as a search term going into ?q=.",
      "Component options: Strict RFC 3986 also encodes ! ' ( ) * (needed for OAuth and AWS signing), and spaces can be written as +.",
      "Decode turns %-escapes back into text. \"+\" is read as a space in query strings, and errors say which escape is wrong and where. If the result still contains %-escapes, decode again or turn on Decode fully.",
      "Inspect shows every part of a URL (protocol, host, port, origin, path, hash, username and password). Edit, add or remove query parameters to rebuild the URL, or copy them as JSON.",
    ],
  },
  {
    id: "string-json",
    path: "/string-json",
    icon: Code2,
    name: "String ⇄ JSON",
    summary: "Convert between JSON and JSON written as an escaped string.",
    steps: [
      "String → JSON extracts the JSON from a string, as found in logs, databases and API fields. It accepts quoted strings (\"{\\\"a\\\":1}\"), escapes without the outer quotes, single-quoted strings, and JSON that was escaped more than once, and says what it unwrapped.",
      "If you paste plain JSON, it says so and offers to convert it to a string instead. If the string holds plain text, the unescaped text is shown.",
      "JSON → String produces an escaped string literal, ready for code or a string field. Options: Minify first, Include the outer quotes, and ASCII only (writes é as \\u00e9).",
      "Numbers and strings are kept exactly as written. Swap round-trips the result, and Open in Explore takes extracted JSON there.",
    ],
  },
  {
    id: "jwt",
    path: "/jwt",
    icon: Key,
    name: "JWT Decoder",
    summary: "Decode JSON Web Tokens and verify their signatures.",
    steps: [
      "Paste a token. \"Bearer \", an Authorization: header, quotes and line breaks are removed for you. The header, payload and signature are coloured to match the decoded panels.",
      "Token status shows whether the token has expired or isn't valid yet, with the issued, not-before and expiry times and how long ago or how soon each one is.",
      "Summary lists the algorithm, issuer, subject, audience, roles and scopes. The Claims tab explains each claim.",
      "Verify signature: for HS256/384/512 enter the secret (tick base64 if it's encoded). For RS, PS, ES and EdDSA paste the public key as PEM, a JWK or a JWKS.",
    ],
    tip: "Decoding a token doesn't prove it's genuine: only a verified signature does.",
  },
];

/* ---------- Pieces ---------- */

function Section({ id, title, icon, children }) {
  const Icon = icon;
  return (
    <section id={id} className="scroll-mt-6 mb-14">
      <h2 className="flex items-center gap-2 text-xl font-semibold mb-4">
        {Icon && (
          <span
            className="w-8 h-8 rounded-lg flex items-center justify-center"
            style={{ background: "color-mix(in srgb, var(--accent) 12%, transparent)", color: "var(--accent-icon)" }}
          >
            <Icon size={17} />
          </span>
        )}
        {title}
      </h2>
      {children}
    </section>
  );
}

function Callout({ icon, children }) {
  const Icon = icon;
  return (
    <div
      className="flex items-start gap-3 rounded-lg p-4 text-sm leading-relaxed"
      style={{
        background: "color-mix(in srgb, var(--accent) 8%, transparent)",
        border: "1px solid color-mix(in srgb, var(--accent) 30%, transparent)",
      }}
    >
      <Icon size={16} className="mt-0.5 flex-shrink-0" style={{ color: "var(--accent-icon)" }} />
      <div>{children}</div>
    </div>
  );
}

/* ---------- Page ---------- */

export default function Docs() {
  const contents = [
    { id: "overview", label: "Overview" },
    ...TOOLS.map((t) => ({ id: t.id, label: t.name })),
    { id: "themes", label: "Themes" },
    { id: "tab-names", label: "Tab names" },
    { id: "privacy", label: "Privacy & storage" },
  ];

  return (
    <div className="flex h-full bg-[var(--bg-primary)] text-[var(--text-main)]">
      <main className="flex-1 overflow-y-auto">
        <div className="max-w-5xl mx-auto px-8 py-10 flex gap-10">
          {/* Contents */}
          <nav aria-label="Contents" className="hidden lg:block w-44 flex-shrink-0">
            <div className="sticky top-0 pt-1">
              <div className="text-[10px] font-bold uppercase tracking-wider opacity-50 mb-2">On this page</div>
              <ul className="space-y-1 text-sm">
                {contents.map((c) => (
                  <li key={c.id}>
                    <a href={`#${c.id}`} className="block py-0.5 opacity-70 hover:opacity-100 hover:text-[var(--accent)]">
                      {c.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </nav>

          <article className="flex-1 min-w-0 max-w-3xl">
            <section id="overview" className="scroll-mt-6 mb-14">
              <h1 className="text-4xl font-bold mb-3 flex items-center gap-3">
                <BookOpen size={30} style={{ color: "var(--accent-icon)" }} /> Docs
              </h1>
              <p className="opacity-70 mb-8 leading-relaxed">
                JSONPort is a set of tools for working with JSON: explore and fix it, compare it, convert it to CSV,
                and decode the formats it often travels in. Everything runs in your browser.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-8">
                {TOOLS.map((t) => {
                  const Icon = t.icon;
                  return (
                    <Link
                      key={t.id}
                      to={t.path}
                      className="group flex items-start gap-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] p-3 hover:border-[var(--accent)] transition-colors"
                    >
                      <Icon size={18} className="mt-0.5 flex-shrink-0" style={{ color: "var(--accent-icon)" }} />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1 text-sm font-semibold">
                          {t.name}
                          <ArrowRight size={13} className="opacity-0 group-hover:opacity-60 transition-opacity" />
                        </span>
                        <span className="block text-xs opacity-60">{t.summary}</span>
                      </span>
                    </Link>
                  );
                })}
              </div>

              <Callout icon={ShieldCheck}>
                <strong>Your data stays on your device.</strong> All parsing, conversion, decoding and signature checks
                happen in your browser. Nothing you paste or open is uploaded.
              </Callout>
            </section>

            {TOOLS.map((t) => (
              <Section key={t.id} id={t.id} title={t.name} icon={t.icon}>
                <p className="opacity-70 mb-4">{t.summary}</p>
                <ol className="space-y-2.5 mb-4">
                  {t.steps.map((step, i) => (
                    <li key={i} className="flex gap-3 text-sm leading-relaxed">
                      <span
                        className="w-5 h-5 flex-shrink-0 rounded-full text-[11px] font-bold flex items-center justify-center mt-0.5"
                        style={{ background: "color-mix(in srgb, var(--accent) 15%, transparent)", color: "var(--accent)" }}
                      >
                        {i + 1}
                      </span>
                      <span className="opacity-90">{step}</span>
                    </li>
                  ))}
                </ol>
                {t.tip && <p className="text-sm opacity-70 border-l-2 border-[var(--accent)] pl-3 mb-4">{t.tip}</p>}
                <Link to={t.path} className="inline-flex items-center gap-1 text-sm font-medium text-[var(--accent)] hover:underline">
                  Open {t.name} <ArrowRight size={14} />
                </Link>
              </Section>
            ))}

            <Section id="themes" title="Themes" icon={Palette}>
              <p className="text-sm leading-relaxed opacity-90">
                Use the switch at the top right to choose <strong>Light</strong>, <strong>Dark</strong> or{" "}
                <strong>System</strong>. System follows your device's setting and changes with it. Your choice is
                remembered in this browser.
              </p>
            </Section>

            <Section id="tab-names" title="Tab names" icon={Tag}>
              <p className="text-sm leading-relaxed opacity-90">
                With several JSONPort tabs open, click <strong>Name this tab</strong> in the header to tell them apart.
                The name goes first in the browser tab title (for example "staging response — JSONPort"). Pick a colour
                too, and the tab's icon shows the colour with the name's first letter, and a strip of that colour runs
                along the top of the page. The name and colour belong to that tab only and are kept when you refresh;
                Reset removes them.
              </p>
            </Section>

            <Section id="privacy" title="Privacy & storage" icon={ShieldCheck}>
              <ul className="space-y-2 text-sm leading-relaxed opacity-90 list-disc pl-5">
                <li>Nothing you paste, type or open is sent to a server.</li>
                <li>
                  Explore and XML (when "Keep my … while I use other tools" is on) and Diff keep your text in this
                  browser tab only. It is cleared when you close the tab.
                </li>
                <li>Your theme and some tool options (such as Explore's indent and Diff's compare mode) are saved in this browser.</li>
                <li>A tab's name and colour are kept in that browser tab only.</li>
                <li>Downloads are created on your device; no file is stored anywhere else.</li>
              </ul>
            </Section>
          </article>
        </div>
      </main>
    </div>
  );
}

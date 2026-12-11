import React from "react";

/**
 * High-fidelity Changelog page. Colors follow JSONPort's theme accent
 * (var(--accent)) so the page reads as part of the rest of the app.
 */
export default function Changelog() {
  const updates = [
    {
      version: "v2.2.0",
      date: "December 6, 2026",
      tag: "Latest",
      changes: {
        added: [
          "XML: validate, format, minify, search, mask secrets and browse XML as a tree, with XPath-style paths; Explore offers to open pasted XML there",
          "XML to JSON: convert with a live preview, a choice of attribute and text keys, optional number and boolean detection, and always-array mode; open the result in Explore, copy or download it",
          "Name this tab: give a browser tab a name and colour, shown in its title and icon, to tell several JSONPort tabs apart",
          "Explore: Mask secrets replaces passwords, tokens, API keys and other secret values with ********; extra key names can be added under Options",
          "JSON to CSV: pick which columns to keep; unticked columns are left out of the preview, Copy and Download",
          "Dark theme, with a Light / Dark / System switch in the header",
          "Diff: JSON mode compares the data itself and lists changes by path, ignoring formatting and key order",
          "Diff: match array items by a key such as id to see moved items; Copy JSON Patch (RFC 6902)",
          "JWT Decoder: signature verification for HS, RS, PS, ES and EdDSA tokens with a secret, PEM, JWK or JWKS key",
          "Explore: tree view, search by key, value or path, Repair JSON with highlighted changes, and statistics",
          "Base64: encode files, preview and download decoded files, URL-safe, 76-column and data: URI output, Open in Explore",
          "URL: Inspect tab with every part of a URL, editable query parameters and Copy as JSON",
          "URL: strict RFC 3986 and + for spaces when encoding; Decode fully for double-encoded input",
          "String ⇄ JSON: unwraps quoted, unquoted, single-quoted and multiply escaped strings; Open in Explore",
          "JSON to CSV: choose which array becomes the rows",
          "Downloads ask for a file name",
        ],
        improved: [
          "Explore: formatting keeps numbers and strings exactly as written; validation runs as you type, with line and column",
          "Explore: the side panel can be collapsed, and your JSON is kept while you use other tools",
          "JWT Decoder: two-column layout with colour-coded token parts, a live token status and a claims table",
          "JSON to CSV: input and output stacked vertically; the input folds away after Convert",
          "Diff: open or drop a file on each side, validate and repair each side, Format both, Swap sides",
          "Copy and Paste say when the browser blocks the clipboard",
          "Code editors follow the theme",
          "Docs rewritten to cover every tool",
        ],
        fixed: [
          "Diff: the change list now matches the editor, and whitespace-only changes are handled consistently",
          "Base64: short input such as QUJD and URL-safe Base64 failed to decode",
          "Base64: binary data was shown as garbled text, and Latin-1 silently changed characters it can't hold",
          "JWT Decoder: tokens with object claims crashed the page; \"Bearer\" and quoted tokens are now accepted",
          "JWT Decoder: not-before (nbf) is checked on its own, and odd timestamps get a warning",
          "JSON to CSV: columns are no longer lost when a key like \"a.b\" clashes with nested data",
          "JSON to CSV: cells that spreadsheet apps would run as formulas are protected",
          "URL: Inspect split values containing an encoded & or = into separate parameters",
          "URL: full-URL encoding double-encoded existing %-escapes and didn't convert international domains",
          "URL: + is now read as a space in query strings, and errors say where the problem is",
          "String ⇄ JSON: String → JSON now extracts the JSON inside a string, and JSON → String now escapes it",
          "String ⇄ JSON: big numbers and decimals are kept exactly; the broken Minify and escape options are replaced",
          "One tool failing no longer blanks the whole app",
        ],
      },
    },
    {
      version: "v2.1.0",
      date: "August 21, 2026",
      changes: {
        added: [
          "JWT Decoder — inspect header, payload and signature of JSON Web Tokens with token-status, claims and permissions overview",
          "Base64 encoder/decoder with UTF-8 / Latin-1 modes and Base64URL auto-detect",
          "URL encoder/decoder with full-URL and component modes plus a URL-components inspector",
          "String ⇄ JSON converter for round-tripping JSON-encoded strings and JSON documents",
          "Dedicated Docs page to guide new users through the toolset",
        ],
        improved: [
          "Unified 3-column IDE layout across all tools",
          "Consistent toolbar and copy/clear/sample actions across Encode/Decode tools",
          "Theme-aware color tokens (CSS variables) applied to all newly added tools",
        ],
        fixed: [
          "Color scheme inconsistencies in newly added tools now follow the global theme",
          "Changelog and Docs pages now align with the rest of the app's accent palette",
        ],
      },
    },
    {
      version: "v2.0.0",
      date: "June 9, 2026",
      changes: {
        added: [
          "Complete UI overhaul with 3-column IDE layout",
          "Integrated Monaco Editor for high-performance editing",
          "Refreshed iconography and overall UX",
        ],
        improved: [],
        fixed: [],
      },
    },
    {
      version: "v1.5.0",
      date: "May 12, 2026",
      changes: {
        added: [
          "Integrated JSON Diff tool for side-by-side comparison",
          "Added 'Sample JSON' loader for testing",
        ],
        improved: [
          "Improved formatting algorithms",
          "Better handling of special characters",
        ],
        fixed: [
          "Fixed download filename issues",
        ],
      },
    },
    {
      version: "v1.0.0",
      date: "April 1, 2026",
      changes: {
        added: [
          "Initial release of JSONPort",
          "JSON Viewer with syntax highlighting",
          "JSON Validator with line error reporting",
          "JSON Formatter (Beautify and Minify)",
          "File upload support",
        ],
        improved: [],
        fixed: [],
      },
    },
  ];

  return (
    <div className="flex h-full bg-[var(--bg-primary)]">
      <main className="flex-1 overflow-y-auto p-12 bg-[var(--bg-primary)] text-[var(--text-main)]">
        <div className="max-w-4xl mx-auto">
          <div className="flex justify-between items-baseline mb-12">
            <div>
              <h1 className="text-4xl font-bold mb-2">Changelog</h1>
              <p className="opacity-60">Stay up to date with the latest features, improvements and fixes.</p>
            </div>
          </div>

          <div className="space-y-16">
            {updates.map((update) => (
              <div key={update.version} className="border-b border-[var(--border-color)] pb-12 last:border-0">
                <div className="flex items-center gap-3 mb-6">
                  {update.tag && (
                    <span className="bg-[var(--accent)] text-white text-[10px] font-bold uppercase px-2 py-0.5 rounded-full">
                      {update.tag}
                    </span>
                  )}
                  <h2 className="text-xl font-bold">{update.version}</h2>
                  <span className="text-sm opacity-50 ml-auto">{update.date}</span>
                </div>

                <div className="grid grid-cols-3 gap-8">
                  {/* Added Column */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold text-[var(--accent)] uppercase tracking-wider mb-3">Added</h3>
                    <ul className="space-y-2">
                      {update.changes.added.map((change, idx) => (
                        <li key={idx} className="text-sm opacity-80 flex gap-2">
                          <span className="text-[var(--accent)]">•</span> {change}
                        </li>
                      ))}
                      {update.changes.added.length === 0 && <li className="text-xs opacity-40 italic">None</li>}
                    </ul>
                  </div>

                  {/* Improved Column */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold text-[var(--accent)] uppercase tracking-wider mb-3">Improved</h3>
                    <ul className="space-y-2">
                      {update.changes.improved.map((change, idx) => (
                        <li key={idx} className="text-sm opacity-80 flex gap-2">
                          <span className="text-[var(--accent)] opacity-70">•</span> {change}
                        </li>
                      ))}
                      {update.changes.improved.length === 0 && <li className="text-xs opacity-40 italic">None</li>}
                    </ul>
                  </div>

                  {/* Fixed Column */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold text-[var(--accent)] uppercase tracking-wider mb-3">Fixed</h3>
                    <ul className="space-y-2">
                      {update.changes.fixed.map((change, idx) => (
                        <li key={idx} className="text-sm opacity-80 flex gap-2">
                          <span className="opacity-50">•</span> {change}
                        </li>
                      ))}
                      {update.changes.fixed.length === 0 && <li className="text-xs opacity-40 italic">None</li>}
                    </ul>
                  </div>
                </div>
              </div>
            ))}
          </div>

        </div>
      </main>
    </div>
  );
}

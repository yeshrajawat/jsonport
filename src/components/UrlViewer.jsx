import React, { useMemo, useState } from "react";
import { Link2, Trash2, Settings2, RefreshCcw, Info, Plus, X, ListTree, Braces, Copy } from "lucide-react";
import { Card, Tabs, CopyButton, PasteButton, Note, smallButtonClass } from "./ui";
import {
  encodeFullUrl,
  encodeComponent,
  decodeUrl,
  inspectUrl,
  paramsToJson,
  rebuildUrl,
  utf8Length,
} from "../utils/url";

/* ---------- Constants ---------- */

const SAMPLES = {
  encode: "https://münchen.example/search?q=hello world&city=São Paulo&note=100% sure",
  decode: "https://example.com/search?q=hello+world&city=S%C3%A3o%20Paulo&next=%2Fhome%3Ftab%3D1",
  inspect: "https://jane:secret@example.com:8080/docs/getting%20started?q=a%26b%3Dc&tag=json&tag=csv&name=Jane+Doe#section-2",
};

const DESCRIPTIONS = {
  encode: "Make text safe to put in a URL.",
  decode: "Turn %-escapes back into readable text.",
  inspect: "See every part of a URL, and edit its query parameters.",
};

const fieldClass =
  "px-2 py-1 text-xs rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]";
const textareaClass =
  "w-full px-3 py-2 text-xs font-mono rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] outline-none resize-y";

function Counter({ text }) {
  if (!text) return <span />;
  return (
    <span className="text-[10px] opacity-50 font-mono">
      {text.length.toLocaleString()} chars · {utf8Length(text).toLocaleString()} bytes
    </span>
  );
}

function NoteList({ notes }) {
  if (!notes?.length) return null;
  return (
    <ul className="mt-1 list-disc pl-4">
      {notes.map((n) => (
        <li key={n}>{n}</li>
      ))}
    </ul>
  );
}

/* ---------- Inspect ---------- */

function PartCell({ label, value }) {
  return (
    <div className="group rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] uppercase tracking-wider opacity-50">{label}</span>
        {value && (
          <button
            onClick={() => navigator.clipboard.writeText(value).catch(() => {})}
            className="opacity-0 group-hover:opacity-60 hover:!opacity-100 cursor-pointer"
            title={`Copy ${label.toLowerCase()}`}
            aria-label={`Copy ${label.toLowerCase()}`}
          >
            <Copy size={11} />
          </button>
        )}
      </div>
      <div className={`text-xs font-mono truncate ${value ? "" : "opacity-40"}`} title={value}>
        {value || "—"}
      </div>
    </div>
  );
}

function InspectPanel({ input, setInput }) {
  const result = useMemo(() => {
    if (!input.trim()) return null;
    try {
      return { url: inspectUrl(input) };
    } catch (e) {
      return { error: e.message };
    }
  }, [input]);
  const url = result?.url;

  // Parameter edits belong to the URL they were made on; a new URL starts fresh
  const [edits, setEdits] = useState({ href: null, rows: [] });
  const rows = url && edits.href === url.href ? edits.rows : url?.params ?? [];
  const edited = url && edits.href === url.href;
  const setRows = (next) => setEdits({ href: url.href, rows: next });
  const updateRow = (i, field, value) => setRows(rows.map((r, j) => (j === i ? { ...r, [field]: value } : r)));

  const rebuilt = edited ? rebuildUrl(url.href, rows) : "";

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="flex items-center justify-between mb-1">
          <span className="text-[11px] font-semibold opacity-70">URL</span>
          <PasteButton onPaste={setInput} />
        </div>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          spellCheck={false}
          placeholder="Paste a URL to inspect, e.g. https://example.com/path?q=1#top"
          className={`${textareaClass} h-20 focus:ring-2 focus:ring-[var(--accent)]`}
        />
        <Counter text={input} />
      </div>

      {result?.error && <Note kind="error" title="Can't read this URL">{result.error}</Note>}
      {url?.notes.length > 0 && <Note kind="info"><NoteList notes={url.notes} /></Note>}

      {url && (
        <>
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider opacity-60 mb-2 flex items-center gap-2">
              <ListTree size={12} /> Parts
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <PartCell label="Protocol" value={url.protocol} />
              <PartCell label="Host" value={url.hostname} />
              <PartCell label="Port" value={url.port} />
              <PartCell label="Origin" value={url.origin} />
              <PartCell label="Path" value={url.pathname} />
              <PartCell label="Hash" value={url.hash} />
              <PartCell label="Username" value={url.username} />
              <PartCell label="Password" value={url.password} />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="text-xs font-bold uppercase tracking-wider opacity-60 flex items-center gap-2">
                <Braces size={12} /> Query parameters ({rows.length})
              </h3>
              <div className="flex items-center gap-2">
                <button className={smallButtonClass} onClick={() => setRows([...rows, { key: "", value: "" }])}>
                  <Plus size={11} /> Add
                </button>
                {edited && (
                  <button className={smallButtonClass} onClick={() => setEdits({ href: null, rows: [] })} title="Discard your edits">
                    <RefreshCcw size={10} /> Reset
                  </button>
                )}
                <CopyButton getValue={() => paramsToJson(rows.filter((r) => r.key || r.value))} label="Copy as JSON" />
              </div>
            </div>

            {rows.length === 0 ? (
              <p className="text-[11px] opacity-50 italic">This URL has no query parameters. Use Add to create one.</p>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-wider opacity-60 border-b border-[var(--border-color)]">
                    <th className="py-1.5 pr-2 font-semibold w-1/3">Key</th>
                    <th className="py-1.5 pr-2 font-semibold">Value (decoded)</th>
                    <th className="w-8" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className="border-b border-[var(--border-color)] last:border-b-0">
                      <td className="py-1 pr-2">
                        <input
                          value={r.key}
                          onChange={(e) => updateRow(i, "key", e.target.value)}
                          aria-label={`Parameter ${i + 1} key`}
                          className={`${fieldClass} w-full font-mono`}
                        />
                      </td>
                      <td className="py-1 pr-2">
                        <input
                          value={r.value}
                          onChange={(e) => updateRow(i, "value", e.target.value)}
                          aria-label={`Parameter ${i + 1} value`}
                          className={`${fieldClass} w-full font-mono`}
                        />
                      </td>
                      <td className="py-1 text-center">
                        <button
                          onClick={() => setRows(rows.filter((_, j) => j !== i))}
                          className="opacity-50 hover:opacity-100 hover:text-[var(--danger)] cursor-pointer"
                          title="Remove parameter"
                          aria-label={`Remove parameter ${i + 1}`}
                        >
                          <X size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {edited && (
              <div className="mt-3">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-semibold opacity-70">Rebuilt URL</span>
                  <div className="flex items-center gap-2">
                    <CopyButton getValue={() => rebuilt} />
                    <button
                      className={smallButtonClass}
                      onClick={() => {
                        setInput(rebuilt);
                        setEdits({ href: null, rows: [] });
                      }}
                    >
                      Use as input
                    </button>
                  </div>
                </div>
                <div className="px-3 py-2 text-xs font-mono rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] break-all">
                  {rebuilt}
                </div>
                <p className="text-[10px] opacity-50 mt-1">Rebuilt with standard form encoding (spaces become +).</p>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/* ---------- Main component ---------- */

export default function UrlViewer() {
  const [mode, setMode] = useState("encode"); // "encode" | "decode" | "inspect"
  const [inputs, setInputs] = useState({ encode: "", decode: "", inspect: "" });
  const setInput = (m, v) => setInputs((s) => ({ ...s, [m]: v }));

  // Options
  const [encodeMode, setEncodeMode] = useState("full"); // "full" | "component"
  const [strict, setStrict] = useState(false);
  const [plusForSpace, setPlusForSpace] = useState(false);
  const [plus, setPlus] = useState("auto"); // "auto" | "always" | "never"
  const [full, setFull] = useState(false);

  const encoded = useMemo(() => {
    if (!inputs.encode) return null;
    try {
      return encodeMode === "full" ? encodeFullUrl(inputs.encode) : encodeComponent(inputs.encode, { strict, plusForSpace });
    } catch (e) {
      return { error: e.message };
    }
  }, [inputs.encode, encodeMode, strict, plusForSpace]);

  const decoded = useMemo(() => {
    if (!inputs.decode) return null;
    try {
      return decodeUrl(inputs.decode, { plus, full });
    } catch (e) {
      return { error: e.message };
    }
  }, [inputs.decode, plus, full]);

  const result = mode === "encode" ? encoded : mode === "decode" ? decoded : null;
  const output = result?.text ?? "";

  /* ---------- Toolbar ---------- */

  const canSwap = (mode === "encode" || mode === "decode") && !!output;
  const swap = () => {
    if (!canSwap) return;
    const target = mode === "encode" ? "decode" : "encode";
    setInput(target, output);
    setMode(target);
  };

  const inspectThis = () => {
    setInput("inspect", mode === "decode" ? inputs.decode : output);
    setMode("inspect");
  };
  const looksLikeUrl = (s) => /^\s*([a-z][a-z0-9+.-]*:\/\/|\/\/)/i.test(s);
  const canInspect =
    (mode === "decode" && decoded?.text !== undefined && looksLikeUrl(inputs.decode)) ||
    (mode === "encode" && encodeMode === "full" && looksLikeUrl(output));

  return (
    <div className="flex flex-col h-full w-full overflow-y-auto bg-[var(--bg-primary)] text-[var(--text-main)]">
      {/* Header */}
      <div className="px-6 pt-5 pb-3 border-b border-[var(--border-color)]">
        <div className="flex items-center gap-3 mb-1">
          <span
            className="w-9 h-9 rounded-lg flex items-center justify-center"
            style={{ background: "color-mix(in srgb, var(--accent) 12%, transparent)", color: "var(--accent-icon)" }}
          >
            <Link2 size={20} />
          </span>
          <h1 className="text-2xl font-bold">URL</h1>
        </div>
        <p className="text-xs opacity-60">{DESCRIPTIONS[mode]} Everything stays in your browser.</p>
      </div>

      <div className="px-6 py-4">
        <Card>
          <Tabs
            tabs={[
              { id: "encode", label: "Encode" },
              { id: "decode", label: "Decode" },
              { id: "inspect", label: "Inspect" },
            ]}
            value={mode}
            onChange={setMode}
          />

          {/* Toolbar */}
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <button className={smallButtonClass} onClick={() => setInput(mode, SAMPLES[mode])}>
                Load sample
              </button>
              {mode !== "inspect" && (
                <button
                  className={smallButtonClass}
                  onClick={swap}
                  disabled={!canSwap}
                  title={canSwap ? "Use the result as input in the other direction" : "Nothing valid to swap yet"}
                >
                  <RefreshCcw size={10} /> Swap
                </button>
              )}
              {canInspect && (
                <button className={smallButtonClass} onClick={inspectThis} title="Open this URL in the Inspect tab">
                  <ListTree size={11} /> Inspect
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              {mode !== "inspect" && <CopyButton getValue={() => output} label="Copy result" />}
              <button
                className="flex items-center gap-1 px-2 py-1 text-[10px] rounded-md bg-[var(--danger-muted)] text-[var(--danger)] hover:bg-[var(--danger-strong)] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                onClick={() => setInput(mode, "")}
                disabled={!inputs[mode]}
              >
                <Trash2 size={11} /> Clear
              </button>
            </div>
          </div>

          {mode === "inspect" ? (
            <InspectPanel input={inputs.inspect} setInput={(v) => setInput("inspect", v)} />
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Input */}
                <div className="flex flex-col min-w-0">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[11px] font-semibold opacity-70">
                      Input{mode === "decode" ? " (encoded)" : ""}
                    </span>
                    <PasteButton onPaste={(v) => setInput(mode, v)} />
                  </div>
                  <textarea
                    value={inputs[mode]}
                    onChange={(e) => setInput(mode, e.target.value)}
                    spellCheck={false}
                    placeholder={
                      mode === "encode"
                        ? encodeMode === "full"
                          ? "Enter a URL to encode…"
                          : "Enter a value to encode, e.g. a query parameter…"
                        : "Paste an encoded URL or value to decode…"
                    }
                    className={`${textareaClass} h-40 focus:ring-2 focus:ring-[var(--accent)]`}
                  />
                  <div className="mt-1">
                    <Counter text={inputs[mode]} />
                  </div>
                </div>

                {/* Output */}
                <div className="flex flex-col min-w-0">
                  <span className="text-[11px] font-semibold opacity-70 mb-1">
                    Output ({mode === "encode" ? "encoded" : "decoded"})
                  </span>
                  <textarea
                    readOnly
                    value={output}
                    placeholder={mode === "encode" ? "Encoded result appears here" : "Decoded result appears here"}
                    className={`${textareaClass} h-40`}
                  />
                  <div className="mt-1">
                    <Counter text={output} />
                  </div>

                  <div className="mt-3 space-y-2">
                    {result?.error && (
                      <Note kind="error" title={mode === "encode" ? "Can't encode" : "Can't decode"}>
                        {result.error}
                      </Note>
                    )}
                    {result?.notes?.length > 0 && (
                      <Note kind="info">
                        <NoteList notes={result.notes} />
                      </Note>
                    )}
                    {mode === "decode" && decoded?.stillEncoded && (
                      <Note kind="info" title="Still contains %-escapes">
                        The input may have been encoded twice.{" "}
                        {!full && (
                          <>
                            <button className="underline cursor-pointer" onClick={() => setInput("decode", output)}>
                              Decode again
                            </button>{" "}
                            or turn on <strong>Decode fully</strong> below.
                          </>
                        )}
                      </Note>
                    )}
                  </div>
                </div>
              </div>

              {/* Options + info */}
              <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider opacity-60 mb-2 flex items-center gap-2">
                    <Settings2 size={12} /> Options
                  </h3>
                  {mode === "encode" ? (
                    <div className="flex flex-col gap-2 text-xs">
                      <label className="flex items-center gap-2">
                        <span className="opacity-70 w-20">Encode as</span>
                        <select value={encodeMode} onChange={(e) => setEncodeMode(e.target.value)} className={fieldClass}>
                          <option value="full">Full URL (keeps : / ? # & =)</option>
                          <option value="component">Component (a single value)</option>
                        </select>
                      </label>
                      {encodeMode === "component" && (
                        <>
                          <label className="flex items-center gap-2 cursor-pointer select-none">
                            <input type="checkbox" checked={strict} onChange={(e) => setStrict(e.target.checked)} className="accent-[var(--accent)]" />
                            Strict RFC 3986: also encode ! ' ( ) * (OAuth, AWS signing)
                          </label>
                          <label className="flex items-center gap-2 cursor-pointer select-none">
                            <input type="checkbox" checked={plusForSpace} onChange={(e) => setPlusForSpace(e.target.checked)} className="accent-[var(--accent)]" />
                            Write spaces as + (HTML form encoding)
                          </label>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2 text-xs">
                      <label className="flex items-center gap-2">
                        <span className="opacity-70 w-20">Read + as</span>
                        <select value={plus} onChange={(e) => setPlus(e.target.value)} className={fieldClass}>
                          <option value="auto">A space in query strings (auto)</option>
                          <option value="always">Always a space</option>
                          <option value="never">Always a plus sign</option>
                        </select>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} className="accent-[var(--accent)]" />
                        Decode fully (repeat until no %-escapes are left)
                      </label>
                    </div>
                  )}
                </div>
                <div
                  className="rounded-md p-3 text-xs leading-relaxed self-start"
                  style={{
                    background: "color-mix(in srgb, var(--accent) 8%, transparent)",
                    border: "1px solid color-mix(in srgb, var(--accent) 30%, transparent)",
                  }}
                >
                  <div className="flex items-start gap-2">
                    <Info size={14} className="mt-0.5 flex-shrink-0" style={{ color: "var(--accent-icon)" }} />
                    <div>
                      <div className="font-semibold mb-0.5" style={{ color: "var(--accent)" }}>
                        {mode === "encode" ? "Full URL or component?" : "About + and %20"}
                      </div>
                      <div className="opacity-80">
                        {mode === "encode"
                          ? "Use Full URL for a whole address: its structure (: / ? # & =) is kept. Use Component for one piece, like a search term going into ?q=, so characters such as & and = inside it are encoded too."
                          : 'Both + and %20 can mean a space. In query strings (after "?") + is a space; in the path it is a literal plus. Auto handles both.'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

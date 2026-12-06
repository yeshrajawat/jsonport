import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Code2, Trash2, Settings2, RefreshCcw, Info, ExternalLink, ArrowRight } from "lucide-react";
import { Card, Tabs, CopyButton, PasteButton, Note, smallButtonClass } from "./ui";
import { stringToJson, jsonToString } from "../utils/stringJson";
import { utf8Length } from "../utils/url";

/* ---------- Constants ---------- */

// What a JSON payload looks like when it was stored in a string field or logged
const SAMPLE_STRING = String.raw`"{\"orderId\":12345678901234567890,\"customer\":{\"name\":\"Zoë\",\"email\":\"zoe@example.com\"},\"items\":[{\"sku\":\"A-1\",\"qty\":2,\"price\":9.90}],\"note\":\"Leave at the door\\nThanks!\"}"`;
const SAMPLE_JSON = `{
  "orderId": 12345678901234567890,
  "customer": { "name": "Zoë", "email": "zoe@example.com" },
  "items": [{ "sku": "A-1", "qty": 2, "price": 9.90 }],
  "note": "Leave at the door\\nThanks!"
}`;

const MODES = {
  "string-to-json": {
    description: "Extract the JSON from a string, as found in logs, databases and API fields.",
    placeholder: 'Paste a JSON string, e.g. "{\\"name\\":\\"John\\"}"',
    outputLabel: "Output (JSON)",
  },
  "json-to-string": {
    description: "Turn JSON into an escaped string, ready to paste into code or a string field.",
    placeholder: 'Paste JSON, e.g. {"name": "John"}',
    outputLabel: "Output (string)",
  },
};

const fieldClass =
  "px-2 py-1 text-xs rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]";
const textareaClass =
  "w-full h-56 px-3 py-2 text-xs font-mono rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] outline-none resize-y";

function Counter({ text, extra }) {
  if (!text) return <span />;
  return (
    <span className="text-[10px] opacity-50 font-mono">
      {text.length.toLocaleString()} chars · {utf8Length(text).toLocaleString()} bytes{extra ? ` · ${extra}` : ""}
    </span>
  );
}

/* ---------- Main component ---------- */

export default function StringJsonViewer() {
  const navigate = useNavigate();
  const [mode, setMode] = useState("string-to-json");
  const [inputs, setInputs] = useState({ "string-to-json": "", "json-to-string": "" });
  const setInput = (m, v) => setInputs((s) => ({ ...s, [m]: v }));

  // Options
  const [indent, setIndent] = useState("2");
  const [minify, setMinify] = useState(true);
  const [quotes, setQuotes] = useState(true);
  const [asciiOnly, setAsciiOnly] = useState(false);
  const indentValue = indent === "tab" ? "\t" : Number(indent);

  const toJson = useMemo(
    () => stringToJson(inputs["string-to-json"], { indent: indentValue }),
    [inputs, indentValue],
  );

  const toString = useMemo(() => {
    const input = inputs["json-to-string"];
    if (!input.trim()) return null;
    try {
      return jsonToString(input, { minify, quotes, asciiOnly, indent: indentValue });
    } catch (e) {
      return { error: e.message };
    }
  }, [inputs, minify, quotes, asciiOnly, indentValue]);

  const isToJson = mode === "string-to-json";
  const output = isToJson ? toJson?.output ?? "" : toString?.text ?? "";
  const jsonResult = isToJson && (toJson?.kind === "json" || toJson?.kind === "already-json") ? toJson.output : null;

  /* ---------- Actions ---------- */

  const canSwap = isToJson ? !!jsonResult : !!toString?.text;
  const swap = () => {
    if (!canSwap) return;
    const target = isToJson ? "json-to-string" : "string-to-json";
    setInput(target, output);
    setMode(target);
  };
  const convertToString = () => {
    setInput("json-to-string", inputs["string-to-json"]);
    setMode("json-to-string");
  };
  const openInExplore = () => navigate("/", { state: { json: jsonResult } });

  const lines = jsonResult ? jsonResult.split("\n").length : 0;

  return (
    <div className="flex flex-col h-full w-full overflow-y-auto bg-[var(--bg-primary)] text-[var(--text-main)]">
      {/* Header */}
      <div className="px-6 pt-5 pb-3 border-b border-[var(--border-color)]">
        <div className="flex items-center gap-3 mb-1">
          <span
            className="w-9 h-9 rounded-lg flex items-center justify-center"
            style={{ background: "color-mix(in srgb, var(--accent) 12%, transparent)", color: "var(--accent-icon)" }}
          >
            <Code2 size={20} />
          </span>
          <h1 className="text-2xl font-bold">String ⇄ JSON</h1>
        </div>
        <p className="text-xs opacity-60">{MODES[mode].description} Everything stays in your browser.</p>
      </div>

      <div className="px-6 py-4">
        <Card>
          <Tabs
            tabs={[
              { id: "string-to-json", label: "String → JSON" },
              { id: "json-to-string", label: "JSON → String" },
            ]}
            value={mode}
            onChange={setMode}
          />

          {/* Toolbar */}
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <button className={smallButtonClass} onClick={() => setInput(mode, isToJson ? SAMPLE_STRING : SAMPLE_JSON)}>
                Load sample
              </button>
              <button
                className={smallButtonClass}
                onClick={swap}
                disabled={!canSwap}
                title={canSwap ? "Use the result as input in the other direction" : "Nothing valid to swap yet"}
              >
                <RefreshCcw size={10} /> Swap
              </button>
              {jsonResult && (
                <button className={smallButtonClass} onClick={openInExplore}>
                  <ExternalLink size={10} /> Open in Explore
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <CopyButton getValue={() => output} label="Copy result" />
              <button
                className="flex items-center gap-1 px-2 py-1 text-[10px] rounded-md bg-[var(--danger-muted)] text-[var(--danger)] hover:bg-[var(--danger-strong)] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                onClick={() => setInput(mode, "")}
                disabled={!inputs[mode]}
              >
                <Trash2 size={11} /> Clear
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Input */}
            <div className="flex flex-col min-w-0">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-semibold opacity-70">Input ({isToJson ? "string" : "JSON"})</span>
                <PasteButton onPaste={(v) => setInput(mode, v)} />
              </div>
              <textarea
                value={inputs[mode]}
                onChange={(e) => setInput(mode, e.target.value)}
                spellCheck={false}
                placeholder={MODES[mode].placeholder}
                className={`${textareaClass} focus:ring-2 focus:ring-[var(--accent)]`}
              />
              <div className="mt-1">
                <Counter text={inputs[mode]} />
              </div>
            </div>

            {/* Output */}
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold opacity-70 mb-1">
                {isToJson && toJson?.kind === "text"
                  ? "Output (text)"
                  : isToJson && toJson?.kind === "invalid" && toJson.output
                    ? "Extracted text (not valid JSON)"
                    : MODES[mode].outputLabel}
              </span>
              <textarea
                readOnly
                value={output}
                placeholder={isToJson ? "The JSON inside the string appears here" : "The escaped string appears here"}
                className={textareaClass}
              />
              <div className="mt-1">
                <Counter text={output} extra={lines ? `${lines} lines` : ""} />
              </div>

              <div className="mt-3 space-y-2">
                {isToJson && toJson?.kind === "invalid" && <Note kind="error" title="Can't extract JSON">{toJson.error}</Note>}
                {isToJson && toJson?.kind === "already-json" && (
                  <Note kind="info" title="This is already JSON">
                    It isn't a string, so there's nothing to unwrap; it's shown formatted.{" "}
                    <button className="underline cursor-pointer" onClick={convertToString}>
                      Convert it to a string
                    </button>{" "}
                    instead?
                  </Note>
                )}
                {isToJson && toJson?.kind === "json" && (
                  <Note kind="success" title="Extracted JSON">
                    {toJson.levels === 1 ? "Unwrapped the string." : null}
                    {toJson.notes.length > 0 && (
                      <ul className="mt-1 list-disc pl-4">
                        {toJson.notes.map((n) => (
                          <li key={n}>{n}</li>
                        ))}
                      </ul>
                    )}
                  </Note>
                )}
                {isToJson && (toJson?.kind === "text" || toJson?.kind === "invalid") && toJson.notes.length > 0 && (
                  <Note kind="info">
                    <ul className="list-disc pl-4">
                      {toJson.notes.map((n) => (
                        <li key={n}>{n}</li>
                      ))}
                    </ul>
                  </Note>
                )}
                {!isToJson && toString?.error && <Note kind="error" title="Not valid JSON">{toString.error}</Note>}
              </div>
            </div>
          </div>

          {/* Options + info */}
          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider opacity-60 mb-2 flex items-center gap-2">
                <Settings2 size={12} /> Options
              </h3>
              <div className="flex flex-col gap-2 text-xs">
                {(isToJson || !minify) && (
                  <label className="flex items-center gap-2">
                    <span className="opacity-70 w-16">Indent</span>
                    <select value={indent} onChange={(e) => setIndent(e.target.value)} className={fieldClass}>
                      <option value="2">2 spaces</option>
                      <option value="4">4 spaces</option>
                      <option value="tab">Tab</option>
                    </select>
                  </label>
                )}
                {!isToJson && (
                  <>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input type="checkbox" checked={minify} onChange={(e) => setMinify(e.target.checked)} className="accent-[var(--accent)]" />
                      Minify first (one line; otherwise line breaks become \n)
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input type="checkbox" checked={quotes} onChange={(e) => setQuotes(e.target.checked)} className="accent-[var(--accent)]" />
                      Include the outer quotes
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input type="checkbox" checked={asciiOnly} onChange={(e) => setAsciiOnly(e.target.checked)} className="accent-[var(--accent)]" />
                      ASCII only (write é as é)
                    </label>
                  </>
                )}
                <p className="text-[11px] opacity-60">Numbers and strings are kept exactly as written.</p>
              </div>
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
                  <div className="font-semibold mb-1" style={{ color: "var(--accent)" }}>
                    {isToJson ? "What it accepts" : "When to use it"}
                  </div>
                  {isToJson ? (
                    <ul className="opacity-80 space-y-0.5">
                      <li className="flex gap-1.5"><ArrowRight size={11} className="mt-0.5 flex-shrink-0" /> Quoted strings: <code className="font-mono">"{'{\\"a\\":1}'}"</code></li>
                      <li className="flex gap-1.5"><ArrowRight size={11} className="mt-0.5 flex-shrink-0" /> Escapes without quotes: <code className="font-mono">{'{\\"a\\":1}'}</code></li>
                      <li className="flex gap-1.5"><ArrowRight size={11} className="mt-0.5 flex-shrink-0" /> Single-quoted: <code className="font-mono">{`'{"a":1}'`}</code></li>
                      <li className="flex gap-1.5"><ArrowRight size={11} className="mt-0.5 flex-shrink-0" /> JSON escaped more than once</li>
                    </ul>
                  ) : (
                    <div className="opacity-80">
                      To put JSON inside a JSON string field, a code string literal, an environment variable or a
                      message queue payload. The result reads back with String → JSON.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

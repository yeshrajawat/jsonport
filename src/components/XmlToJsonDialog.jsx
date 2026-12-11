import React, { useMemo, useState } from "react";
import { Braces, Copy, Check, Download, ArrowRight, X } from "lucide-react";
import { xmlToJson } from "../utils/xmlTools";

const PREVIEW_LINES = 400;

const DEFAULT_XML_TO_JSON = {
  attributePrefix: "@",
  textKey: "#text",
  detectTypes: false,
  alwaysArray: false,
  trimText: true,
};

/**
 * Modal for converting the XML page's (valid) XML to JSON: options on the
 * left, a live preview on the right, and Open in Explore / Copy / Download.
 *
 * Props:
 *  - xml:              well-formed XML text
 *  - indent:           2, 4 or "\t" (the XML page's Format indent)
 *  - options, onOptionsChange(next)
 *  - onOpenInExplore(json), onDownload(json), onClose()
 *  - onCopy(json): may return (a promise of) false when copying failed
 */
export default function XmlToJsonDialog({ xml, indent, options, onOptionsChange, onOpenInExplore, onCopy, onDownload, onClose }) {
  const opts = { ...DEFAULT_XML_TO_JSON, ...options };
  const set = (key, value) => onOptionsChange({ ...opts, [key]: value });
  const [copied, setCopied] = useState(false);
  const copy = async (json) => {
    const ok = await onCopy(json);
    if (ok === false) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const result = useMemo(() => {
    try {
      return { json: xmlToJson(xml, { ...opts, indent }) };
    } catch (e) {
      return { error: e.message };
    }
    // opts is rebuilt every render; its fields are the real inputs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [xml, indent, opts.attributePrefix, opts.textKey, opts.detectTypes, opts.alwaysArray, opts.trimText]);

  const lines = result.json ? result.json.split("\n") : [];
  const preview = lines.length > PREVIEW_LINES ? lines.slice(0, PREVIEW_LINES).join("\n") : result.json;

  const select =
    "w-full px-2 py-1.5 text-xs rounded-md border border-[var(--border-color)] bg-[var(--bg-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]";
  const btn =
    "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--bg-secondary)] border border-[var(--border-color)] hover:bg-[var(--bg-tertiary)] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";

  const check = (key, label, help) => (
    <label className="flex items-start gap-2 text-xs cursor-pointer select-none">
      <input
        type="checkbox"
        checked={opts[key]}
        onChange={(e) => set(key, e.target.checked)}
        className="accent-[var(--accent)] mt-0.5"
      />
      <span>
        {label}
        <span className="block text-[10px] opacity-60">{help}</span>
      </span>
    </label>
  );

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="xml-to-json-title"
        className="w-full max-w-5xl h-full max-h-[44rem] flex flex-col rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-main)] shadow-xl"
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-[var(--border-color)]">
          <h2 id="xml-to-json-title" className="text-sm font-semibold flex items-center gap-2">
            <Braces size={15} className="text-[var(--accent)]" /> XML to JSON
          </h2>
          <button onClick={onClose} className="opacity-60 hover:opacity-100 cursor-pointer" aria-label="Close" autoFocus>
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 flex min-h-0">
          {/* Options */}
          <div className="w-72 flex-shrink-0 p-5 space-y-4 border-r border-[var(--border-color)] overflow-y-auto">
            <div>
              <label htmlFor="x2j-attr" className="block text-[11px] opacity-70 mb-1">
                Attributes
              </label>
              <select id="x2j-attr" value={opts.attributePrefix} onChange={(e) => set("attributePrefix", e.target.value)} className={select}>
                <option value="@">@id</option>
                <option value="_">_id</option>
                <option value="">id (no prefix)</option>
              </select>
              {opts.attributePrefix === "" && (
                <p className="text-[10px] opacity-60 mt-1">
                  An attribute with the same name as a child element keeps the @, so neither is lost.
                </p>
              )}
            </div>
            <div>
              <label htmlFor="x2j-text" className="block text-[11px] opacity-70 mb-1">
                Text next to attributes or elements
              </label>
              <select id="x2j-text" value={opts.textKey} onChange={(e) => set("textKey", e.target.value)} className={select}>
                <option value="#text">#text</option>
                <option value="_text">_text</option>
                <option value="$">$</option>
              </select>
            </div>
            {check("detectTypes", "Convert numbers and true/false", "42 → 42, true → true. Every digit is kept; values such as 007 stay text.")}
            {check(
              "alwaysArray",
              "Always use arrays for elements",
              "Every child element goes in an array, so the shape is the same whether it appears once or many times.",
            )}
            {check("trimText", "Trim whitespace around text", "Turn off to keep text exactly as written.")}
            <p className="text-[10px] opacity-50 leading-relaxed">
              Repeated elements become arrays. CDATA counts as text. Comments, processing instructions and the XML
              declaration are left out.
            </p>
          </div>

          {/* Preview */}
          <div className="flex-1 min-w-0 flex flex-col">
            <div className="px-4 py-2 text-[11px] opacity-60 border-b border-[var(--border-color)]">
              {result.error
                ? "Preview"
                : lines.length > PREVIEW_LINES
                  ? `Preview: first ${PREVIEW_LINES} of ${lines.length.toLocaleString()} lines`
                  : `Preview: ${lines.length.toLocaleString()} line${lines.length === 1 ? "" : "s"}`}
            </div>
            {result.error ? (
              <p className="m-4 p-3 rounded-md text-xs bg-[var(--danger-soft)] text-[var(--danger)]">{result.error}</p>
            ) : (
              <pre
                data-testid="xml-to-json-preview"
                className="flex-1 overflow-auto m-0 px-4 py-3 text-[12px] leading-5 font-mono bg-[var(--bg-secondary)]"
              >
                {preview}
              </pre>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-[var(--border-color)]">
          <button className={btn} onClick={() => copy(result.json)} disabled={!result.json}>
            {copied ? <Check size={13} className="text-[var(--success)]" /> : <Copy size={13} />}
            {copied ? "Copied" : "Copy JSON"}
          </button>
          <button className={btn} onClick={() => onDownload(result.json)} disabled={!result.json}>
            <Download size={13} /> Download .json
          </button>
          <button
            onClick={() => onOpenInExplore(result.json)}
            disabled={!result.json}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--accent)] text-white hover:opacity-90 transition-all cursor-pointer disabled:opacity-50"
          >
            Open in Explore <ArrowRight size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}

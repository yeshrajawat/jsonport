import React, { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Lock, Trash2, Settings2, RefreshCcw, Upload, FileUp, X, Download, ExternalLink, Info } from "lucide-react";
import { Card, Tabs, CopyButton, PasteButton, Note, smallButtonClass } from "./ui";
import SaveFileDialog from "./SaveFileDialog";
import {
  textToBytes,
  bytesToText,
  encodeBytes,
  toDataUri,
  decodeBase64Input,
  detectFileType,
  isSvgText,
  hexDump,
  formatBytes,
  utf8Length,
} from "../utils/base64";
import { printJson } from "../utils/jsonTools";
import { downloadData } from "../utils/fileName";

/* ---------- Constants ---------- */

const SAMPLE_TEXT = "Hello, JSONPort! 👋";
const SAMPLE_BASE64 = encodeBytes(textToBytes('{"tool":"JSONPort","encoded":true,"tags":["base64","json"]}'));
// Textareas get slow with huge strings; show this much and say so
const DISPLAY_LIMIT = 1_000_000;
const LARGE_FILE_BYTES = 20 * 1024 * 1024;

const fieldClass =
  "px-2 py-1 text-xs rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] disabled:opacity-50";
const textareaClass =
  "w-full h-44 px-3 py-2 text-xs font-mono rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] outline-none resize-y";

const clip = (s) => (s.length > DISPLAY_LIMIT ? s.slice(0, DISPLAY_LIMIT) : s);

function Counter({ children }) {
  return <span className="text-[10px] opacity-50 font-mono">{children}</span>;
}

/* ---------- Main component ---------- */

export default function Base64Viewer() {
  const navigate = useNavigate();
  const [mode, setMode] = useState("encode"); // "encode" | "decode"

  // Encode
  const [source, setSource] = useState("text"); // "text" | "file"
  const [encodeInput, setEncodeInput] = useState("");
  const [file, setFile] = useState(null); // { name, size, type, bytes }
  const [charset, setCharset] = useState("utf-8");
  const [variant, setVariant] = useState("standard");
  const [wrap, setWrap] = useState(false);
  const [asDataUri, setAsDataUri] = useState(false);

  // Decode
  const [decodeInput, setDecodeInput] = useState("");
  const [prettyJson, setPrettyJson] = useState(true);

  const [dialog, setDialog] = useState(null); // { title, extension, defaultName, content, mime }
  const [fileError, setFileError] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef(null);

  /* ---------- Encode ---------- */

  const encoded = useMemo(() => {
    try {
      let bytes;
      let mime;
      if (source === "file") {
        if (!file) return { value: "" };
        bytes = file.bytes;
        mime = file.type || detectFileType(bytes)?.mime || "application/octet-stream";
      } else {
        if (!encodeInput) return { value: "" };
        bytes = textToBytes(encodeInput, charset);
        mime = `text/plain;charset=${charset === "utf-8" ? "utf-8" : "iso-8859-1"}`;
      }
      const value = asDataUri ? toDataUri(bytes, mime) : encodeBytes(bytes, { variant, wrap });
      return { value, inputBytes: bytes.length };
    } catch (e) {
      return { value: "", error: e.message };
    }
  }, [source, file, encodeInput, charset, variant, wrap, asDataUri]);

  /* ---------- Decode ---------- */

  const decoded = useMemo(() => {
    if (!decodeInput.trim()) return null;
    try {
      const r = decodeBase64Input(decodeInput);
      const { isText, text } = bytesToText(r.bytes, charset);
      let type = detectFileType(r.bytes);
      if (!type && isText && isSvgText(text)) type = { mime: "image/svg+xml", ext: "svg", label: "SVG image" };
      let json = null;
      if (isText && /^\s*[[{]/.test(text)) {
        try {
          json = printJson(text, { indent: 2 });
        } catch {
          /* not JSON after all */
        }
      }
      return { ...r, isText, text, type, json };
    } catch (e) {
      return { error: e.message };
    }
  }, [decodeInput, charset]);

  const decodedText = decoded?.isText ? (prettyJson && decoded.json ? decoded.json : decoded.text) : "";
  const imageMime =
    decoded?.bytes && (decoded.type?.mime.startsWith("image/") ? decoded.type.mime : decoded.dataUriMime?.startsWith("image/") ? decoded.dataUriMime : null);

  /* ---------- Files ---------- */

  const loadFile = (f) => {
    if (!f) return;
    setFileError("");
    const reader = new FileReader();
    reader.onload = (e) => {
      setFile({ name: f.name, size: f.size, type: f.type, bytes: new Uint8Array(e.target.result) });
      setSource("file");
      setMode("encode");
    };
    reader.onerror = () => setFileError(`Couldn't read ${f.name}.`);
    reader.readAsArrayBuffer(f);
  };

  const hasFiles = (e) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
  const dropHandlers = {
    onDragOver: (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: (e) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false);
    },
    onDrop: (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(false);
      loadFile(e.dataTransfer.files[0]);
    },
  };

  /* ---------- Toolbar ---------- */

  const handleClear = () => {
    if (mode === "encode") {
      setEncodeInput("");
      setFile(null);
      setSource("text");
      setFileError("");
    } else {
      setDecodeInput("");
    }
  };

  const handleLoadSample = () => {
    if (mode === "encode") {
      setSource("text");
      setEncodeInput(SAMPLE_TEXT);
    } else {
      setDecodeInput(SAMPLE_BASE64);
    }
  };

  const canSwap = mode === "encode" ? !!encoded.value : !!decoded?.isText;
  const handleSwap = () => {
    if (mode === "encode") {
      setDecodeInput(encoded.value);
      setMode("decode");
    } else if (decoded?.isText) {
      setSource("text");
      setEncodeInput(decoded.text);
      setMode("encode");
    }
  };

  const baseName = (file?.name || "data").replace(/\.[^.]+$/, "");

  const openDownload = () => {
    if (mode === "encode") {
      if (!encoded.value) return;
      setDialog({
        title: "Download Base64",
        extension: "txt",
        defaultName: source === "file" ? `${baseName}-base64` : "base64",
        content: encoded.value,
        mime: "text/plain;charset=utf-8",
      });
    } else if (decoded?.bytes) {
      const ext = decoded.isText ? (decoded.json ? "json" : decoded.type?.ext ?? "txt") : decoded.type?.ext ?? "bin";
      setDialog({
        title: "Download decoded file",
        extension: ext,
        defaultName: "decoded",
        content: decoded.isText && prettyJson && decoded.json ? decoded.json : decoded.bytes,
        mime: decoded.type?.mime ?? (decoded.isText ? "text/plain;charset=utf-8" : "application/octet-stream"),
      });
    }
  };

  /* ---------- Render ---------- */

  const encodeInputText = mode === "encode" ? encodeInput : decodeInput;
  const outputValue = mode === "encode" ? encoded.value : decodedText;

  return (
    <div className="flex flex-col h-full w-full overflow-y-auto bg-[var(--bg-primary)] text-[var(--text-main)]">
      {/* Header */}
      <div className="px-6 pt-5 pb-3 border-b border-[var(--border-color)]">
        <div className="flex items-center gap-3 mb-1">
          <span
            className="w-9 h-9 rounded-lg flex items-center justify-center"
            style={{ background: "color-mix(in srgb, var(--accent) 12%, transparent)", color: "var(--accent-icon)" }}
          >
            <Lock size={20} />
          </span>
          <h1 className="text-2xl font-bold">Base64</h1>
        </div>
        <p className="text-xs opacity-60">Encode and decode Base64 text and files. Everything stays in your browser.</p>
      </div>

      <div className="px-6 py-4">
        <Card>
          <Tabs
            tabs={[
              { id: "encode", label: "Encode" },
              { id: "decode", label: "Decode" },
            ]}
            value={mode}
            onChange={setMode}
          />

          {/* Toolbar */}
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <button className={smallButtonClass} onClick={handleLoadSample}>
                Load sample
              </button>
              <button
                className={smallButtonClass}
                onClick={handleSwap}
                disabled={!canSwap}
                title={canSwap ? "Use the result as input in the other direction" : mode === "decode" ? "Only text results can be swapped" : "Nothing to swap yet"}
              >
                <RefreshCcw size={10} /> Swap
              </button>
            </div>
            <div className="flex items-center gap-2">
              <CopyButton getValue={() => outputValue} label="Copy result" />
              <button className={smallButtonClass} onClick={openDownload} disabled={mode === "encode" ? !encoded.value : !decoded?.bytes}>
                <Download size={11} /> Download
              </button>
              <button
                className="flex items-center gap-1 px-2 py-1 text-[10px] rounded-md bg-[var(--danger-muted)] text-[var(--danger)] hover:bg-[var(--danger-strong)] transition-all cursor-pointer"
                onClick={handleClear}
              >
                <Trash2 size={11} /> Clear
              </button>
            </div>
          </div>

          {/* Input + Output */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* ---------- Input ---------- */}
            <div className="flex flex-col min-w-0 relative" {...dropHandlers}>
              <div className="flex items-center justify-between mb-1 gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold opacity-70">Input{mode === "decode" ? " (Base64)" : ""}</span>
                  {mode === "encode" && (
                    <div className="flex rounded-md border border-[var(--border-color)] overflow-hidden text-[10px]">
                      {[
                        ["text", "Text"],
                        ["file", "File"],
                      ].map(([id, label]) => (
                        <button
                          key={id}
                          onClick={() => setSource(id)}
                          className={`px-2 py-0.5 cursor-pointer ${
                            source === id ? "bg-[var(--accent)] text-white" : "bg-[var(--bg-primary)] hover:bg-[var(--bg-tertiary)]"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {!(mode === "encode" && source === "file") && (
                  <PasteButton onPaste={(v) => (mode === "encode" ? setEncodeInput(v) : setDecodeInput(v))} />
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={(e) => {
                  loadFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />

              {mode === "encode" && source === "file" ? (
                <div className="h-44 rounded-md border-2 border-dashed border-[var(--border-color)] bg-[var(--bg-primary)] flex flex-col items-center justify-center gap-2 text-center px-4">
                  {file ? (
                    <>
                      <FileUp size={22} className="text-[var(--accent-icon)]" />
                      <div className="text-xs font-semibold break-all">{file.name}</div>
                      <div className="text-[10px] opacity-60">
                        {formatBytes(file.size)} · {file.type || detectFileType(file.bytes)?.label || "unknown type"}
                      </div>
                      {file.size > LARGE_FILE_BYTES && (
                        <div className="text-[10px] text-[var(--warning)]">Large file: the output will be about {formatBytes(Math.ceil(file.size / 3) * 4)}.</div>
                      )}
                      <div className="flex gap-2">
                        <button className={smallButtonClass} onClick={() => fileInputRef.current?.click()}>
                          Choose another
                        </button>
                        <button className={smallButtonClass} onClick={() => setFile(null)}>
                          <X size={10} /> Remove
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <Upload size={22} className="opacity-40" />
                      <div className="text-xs opacity-70">Drop a file here to encode it</div>
                      <button className={smallButtonClass} onClick={() => fileInputRef.current?.click()}>
                        Choose file
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <textarea
                  value={encodeInputText}
                  onChange={(e) => (mode === "encode" ? setEncodeInput(e.target.value) : setDecodeInput(e.target.value))}
                  spellCheck={false}
                  placeholder={
                    mode === "encode"
                      ? "Type or paste text to encode… (or drop a file)"
                      : "Paste Base64, Base64URL or a data: URI to decode…"
                  }
                  className={`${textareaClass} focus:ring-2 focus:ring-[var(--accent)]`}
                />
              )}

              {dragging && (
                <div
                  className="absolute inset-0 z-10 rounded-md border-2 border-dashed border-[var(--accent)] flex items-center justify-center text-xs font-semibold text-[var(--accent)] pointer-events-none"
                  style={{ background: "color-mix(in srgb, var(--bg-primary) 85%, transparent)" }}
                >
                  Drop to encode this file
                </div>
              )}

              <div className="flex items-center justify-between mt-1">
                <Counter>
                  {mode === "encode" && source === "file"
                    ? file
                      ? `${file.size.toLocaleString()} bytes`
                      : ""
                    : `${encodeInputText.length.toLocaleString()} chars${
                        mode === "encode" && encodeInput ? ` · ${(encoded.inputBytes ?? utf8Length(encodeInput)).toLocaleString()} bytes` : ""
                      }`}
                </Counter>
              </div>
              {fileError && <div className="mt-2"><Note kind="error">{fileError}</Note></div>}
            </div>

            {/* ---------- Output ---------- */}
            <div className="flex flex-col min-w-0">
              <div className="flex items-center justify-between mb-1 gap-2">
                <span className="text-[11px] font-semibold opacity-70">
                  Output{mode === "encode" ? (asDataUri ? " (data: URI)" : variant === "url" ? " (Base64URL)" : " (Base64)") : " (Decoded)"}
                </span>
                {mode === "decode" && decoded?.json && (
                  <button className={smallButtonClass} onClick={() => navigate("/", { state: { json: decoded.json } })}>
                    <ExternalLink size={10} /> Open in Explore
                  </button>
                )}
              </div>

              {mode === "decode" && decoded?.bytes && !decoded.isText ? (
                /* Binary result */
                <div className="rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] p-3 flex flex-col gap-3 min-h-44">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold">{decoded.type?.label ?? "Binary data"}</div>
                      <div className="text-[10px] opacity-60">
                        {formatBytes(decoded.bytes.length)}
                        {decoded.type ? ` · ${decoded.type.mime}` : " · not readable as text"}
                      </div>
                    </div>
                    <button className={smallButtonClass} onClick={openDownload}>
                      <Download size={11} /> Download file
                    </button>
                  </div>
                  {imageMime && (
                    <img
                      src={`data:${imageMime};base64,${encodeBytes(decoded.bytes)}`}
                      alt="Decoded image preview"
                      className="min-w-12 min-h-12 max-h-48 max-w-full object-contain [image-rendering:pixelated] self-start rounded border border-[var(--border-color)] bg-[repeating-conic-gradient(#e5e7eb_0%_25%,transparent_0%_50%)] bg-[length:16px_16px]"
                    />
                  )}
                  <pre className="m-0 text-[10px] leading-4 font-mono overflow-x-auto opacity-80">{hexDump(decoded.bytes)}</pre>
                  {decoded.bytes.length > 256 && <div className="text-[10px] opacity-50">Showing the first 256 bytes.</div>}
                </div>
              ) : (
                <textarea
                  readOnly
                  value={clip(outputValue)}
                  placeholder={mode === "encode" ? "Encoded result appears here" : "Decoded result appears here"}
                  className={textareaClass}
                />
              )}

              <div className="flex items-center justify-between mt-1">
                <Counter>
                  {outputValue
                    ? `${outputValue.length.toLocaleString()} chars${
                        mode === "decode" && decoded?.bytes ? ` · ${decoded.bytes.length.toLocaleString()} bytes` : ""
                      }`
                    : ""}
                </Counter>
                {outputValue.length > DISPLAY_LIMIT && (
                  <span className="text-[10px] text-[var(--warning)]">Showing the first 1,000,000 characters; Copy and Download include everything.</span>
                )}
              </div>

              {/* Status */}
              <div className="mt-3 space-y-2">
                {mode === "encode" && encoded.error && <Note kind="error">{encoded.error}</Note>}
                {mode === "decode" && decoded?.error && <Note kind="error" title="Can't decode">{decoded.error}</Note>}
                {mode === "decode" && decoded?.bytes && (
                  <Note kind="success" title={decoded.bytes.length === 0 ? "Decoded: empty" : "Decoded successfully"}>
                    {decoded.isText
                      ? `${decoded.bytes.length.toLocaleString()} bytes of ${charset === "utf-8" ? "UTF-8" : "Latin-1"} text${decoded.json ? ", valid JSON" : ""}.`
                      : decoded.type
                        ? `${decoded.type.label}.`
                        : "Binary data: it isn't valid text, so it's shown as bytes. Download it to open it."}
                    {decoded.notes.length > 0 && (
                      <ul className="mt-1 list-disc pl-4">
                        {decoded.notes.map((n) => (
                          <li key={n}>{n}</li>
                        ))}
                      </ul>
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
              <div className="flex flex-col gap-2 text-xs">
                <label className="flex items-center gap-2">
                  <span className="opacity-70 w-24">{mode === "encode" ? "Text encoding" : "Show text as"}</span>
                  <select
                    value={charset}
                    onChange={(e) => setCharset(e.target.value)}
                    disabled={mode === "encode" && source === "file"}
                    className={fieldClass}
                  >
                    <option value="utf-8">UTF-8</option>
                    <option value="latin1">Latin-1 (ISO-8859-1)</option>
                  </select>
                </label>
                {mode === "encode" && (
                  <>
                    <label className="flex items-center gap-2">
                      <span className="opacity-70 w-24">Alphabet</span>
                      <select value={variant} onChange={(e) => setVariant(e.target.value)} disabled={asDataUri} className={fieldClass}>
                        <option value="standard">Standard (+ / and = padding)</option>
                        <option value="url">URL-safe (- _ and no padding)</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input type="checkbox" checked={wrap} disabled={asDataUri} onChange={(e) => setWrap(e.target.checked)} className="accent-[var(--accent)]" />
                      Wrap lines at 76 characters (email / MIME)
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input type="checkbox" checked={asDataUri} onChange={(e) => setAsDataUri(e.target.checked)} className="accent-[var(--accent)]" />
                      Output as a data: URI (for HTML / CSS)
                    </label>
                  </>
                )}
                {mode === "decode" && (
                  <>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input type="checkbox" checked={prettyJson} onChange={(e) => setPrettyJson(e.target.checked)} className="accent-[var(--accent)]" />
                      Pretty-print decoded JSON
                    </label>
                    <p className="text-[11px] opacity-60">
                      Standard Base64, Base64URL, missing padding, line breaks and data: URIs are all accepted.
                    </p>
                  </>
                )}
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
                  <div className="font-semibold mb-0.5" style={{ color: "var(--accent)" }}>
                    What is Base64?
                  </div>
                  <div className="opacity-80">
                    A way to write any bytes (text, images, files) using only 64 safe characters, so they can travel
                    through text-only places like JSON, URLs, emails and HTML. It is encoding, not encryption: anyone can
                    decode it.
                  </div>
                </div>
              </div>
            </div>
          </div>
        </Card>
      </div>

      {dialog && (
        <SaveFileDialog
          title={dialog.title}
          extension={dialog.extension}
          defaultName={dialog.defaultName}
          onConfirm={(name) => {
            downloadData(dialog.content, name, dialog.mime);
            setDialog(null);
          }}
          onCancel={() => setDialog(null)}
        />
      )}
    </div>
  );
}

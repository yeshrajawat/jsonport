import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Upload,
  FileText,
  CheckCircle,
  Type,
  Minimize,
  Copy,
  Download,
  Trash2,
  Code2,
  ListTree,
  EyeOff,
  Braces,
} from "lucide-react";
import Editor from "@monaco-editor/react";
import { useLocation, useNavigate } from "react-router-dom";
import ContextPanel from "./ContextPanel";
import JsonTreeView from "./JsonTreeView";
import SaveFileDialog from "./SaveFileDialog";
import XmlToJsonDialog from "./XmlToJsonDialog";
import { useTheme, monacoThemeFor, defineMonacoThemes } from "../context/theme";
import { analyzeXml, printXml, searchXml } from "../utils/xmlTools";
import { downloadText } from "../utils/fileName";
import { formatBytes } from "../utils/base64";
import { maskXmlSecrets, parseExtraKeys } from "../utils/secrets";

/* ---------- Settings ---------- */

const SESSION_KEY = "jsonport:xml:text"; // sessionStorage: this tab only
const PREFS_KEY = "jsonport:xml:prefs"; // localStorage: UI preferences only, never content
const EXPLORE_PREFS_KEY = "jsonport:explore:prefs";
const LARGE_FILE_BYTES = 5 * 1024 * 1024;
const FILE_EXTENSIONS = /\.(xml|svg|xsd|xsl|xslt|wsdl|plist|rss|atom|config|csproj|pom|txt)$/i;

const SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Sample order response -->
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Header>
    <auth>
      <user>alice</user>
      <password>s3cr3t-pass</password>
    </auth>
  </soap:Header>
  <soap:Body>
    <order id="A-1001" status="shipped" currency="USD">
      <customer email="alice@example.com">Alice</customer>
      <item sku="KB-01" qty="1">Keyboard</item>
      <item sku="MS-02" qty="2">Mouse</item>
      <note><![CDATA[Leave at the door & ring twice]]></note>
      <total>129.90</total>
    </order>
  </soap:Body>
</soap:Envelope>`;

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) || {};
  } catch {
    return {};
  }
}

/** `value`, updated only after it has stopped changing for `delay` ms. */
function useDebouncedValue(value, delay) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

/**
 * XmlViewer: the XML tool. The same layout as Explore (editor or tree, and a
 * side panel for search, problems, statistics and options), backed by
 * utils/xmlTools.js, which works on the original text so Format / Minify never
 * change values, text or element order.
 */
export default function XmlViewer() {
  const { theme } = useTheme();
  const [prefs, setPrefs] = useState(() => ({
    indent: 2,
    sortAttributes: false,
    remember: true,
    panelCollapsed: false,
    extraSecretKeys: readJson(EXPLORE_PREFS_KEY).extraSecretKeys ?? "",
    xmlToJson: {},
    ...readJson(PREFS_KEY),
  }));

  const location = useLocation();
  const navigate = useNavigate();
  // Explore hands XML over with navigate("/xml", { state: { xml } })
  const handedOver = typeof location.state?.xml === "string" ? location.state.xml : null;

  const [xmlText, setXmlText] = useState(() => {
    if (handedOver !== null) return handedOver;
    if (!prefs.remember) return "";
    try {
      return sessionStorage.getItem(SESSION_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [searchTerm, setSearchTerm] = useState("");
  const [viewMode, setViewMode] = useState("code"); // "code" | "tree"
  const [masked, setMasked] = useState(null); // values hidden by the last Mask secrets, or null
  const [flash, setFlash] = useState(null); // { kind: "ok" | "error" | "warn", text }
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [toJsonOpen, setToJsonOpen] = useState(false);
  const [jsonToSave, setJsonToSave] = useState(null); // converted JSON waiting for a file name
  const [fileName, setFileName] = useState("data");
  const [dragging, setDragging] = useState(false);

  const editorRef = useRef(null);
  const monacoRef = useRef(null);
  const fileInputRef = useRef(null);
  const flashTimer = useRef(null);

  /* ---------- Analysis (debounced; longer pause for big documents) ---------- */

  const checkedText = useDebouncedValue(xmlText, xmlText.length > 1_000_000 ? 600 : 250);
  const analysis = useMemo(() => analyzeXml(checkedText), [checkedText]);
  const checking = checkedText !== xmlText;
  const searchResult = useMemo(() => searchXml(analysis.index, searchTerm), [analysis, searchTerm]);

  /* ---------- Persistence ---------- */

  useEffect(() => {
    if (handedOver !== null) navigate(location.pathname, { replace: true, state: null });
    // run once on arrival
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  }, [prefs]);

  useEffect(() => {
    try {
      if (prefs.remember) sessionStorage.setItem(SESSION_KEY, checkedText);
      else sessionStorage.removeItem(SESSION_KEY);
    } catch {
      /* quota exceeded: keep working without persistence */
    }
  }, [checkedText, prefs.remember]);

  const updatePref = (key, value) => setPrefs((p) => ({ ...p, [key]: value }));

  /* ---------- Masked highlights ---------- */

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    const model = editor?.getModel();
    if (!masked?.length || !model || !monaco) return undefined;
    const collection = editor.createDecorationsCollection(
      masked.map((m) => {
        const start = model.getPositionAt(m.offset);
        const end = model.getPositionAt(m.offset + m.length);
        return {
          range: new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column),
          options: { inlineClassName: "json-repair-highlight" },
        };
      }),
    );
    const id = setTimeout(() => collection.clear(), 6000);
    return () => {
      clearTimeout(id);
      collection.clear();
    };
  }, [masked]);

  /* ---------- Helpers ---------- */

  const showFlash = (kind, text) => {
    clearTimeout(flashTimer.current);
    setFlash({ kind, text });
    flashTimer.current = setTimeout(() => setFlash(null), kind === "error" ? 5000 : 2500);
  };

  /** Select `length` characters at `offset` in the editor and scroll them into view. */
  const selectInEditor = (offset, length = 0) => {
    const run = () => {
      const editor = editorRef.current;
      const monaco = monacoRef.current;
      const model = editor?.getModel();
      if (!model || !monaco) return;
      const start = model.getPositionAt(offset);
      const end = model.getPositionAt(offset + length);
      const range = new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column);
      editor.setSelection(range);
      editor.revealRangeInCenter(range);
      editor.focus();
    };
    if (viewMode !== "code") {
      setViewMode("code");
      requestAnimationFrame(run); // wait for the editor to be visible and laid out
    } else {
      run();
    }
  };

  const copyText = async (text, what) => {
    try {
      await navigator.clipboard.writeText(text);
      showFlash("ok", `${what} copied to clipboard.`);
      return true;
    } catch {
      showFlash("error", "Couldn't copy: clipboard access was blocked by the browser.");
      return false;
    }
  };

  const setText = (text) => {
    setXmlText(text);
    setMasked(null);
  };

  const loadFile = (file) => {
    if (!file) return;
    if (file.size > LARGE_FILE_BYTES) {
      showFlash("warn", `Large file (${(file.size / 1024 / 1024).toFixed(1)} MB): editing and checking may be slow.`);
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      setText(String(e.target.result ?? ""));
      setFileName(file.name.replace(FILE_EXTENSIONS, "") || "data");
    };
    reader.onerror = () => showFlash("error", `Couldn't read ${file.name}.`);
    reader.readAsText(file);
  };

  /* ---------- Toolbar actions ---------- */

  const handleUpload = (event) => {
    loadFile(event.target.files?.[0]);
    event.target.value = "";
  };

  /** Check right away (no debounce); jump to the first problem if any. */
  const handleValidate = () => {
    const now = analyzeXml(xmlText);
    if (now.status === "valid") {
      showFlash("ok", "Well-formed XML.");
    } else if (now.status === "empty") {
      showFlash("warn", "Nothing to validate yet.");
    } else {
      updatePref("panelCollapsed", false);
      const first = now.errors[0];
      selectInEditor(first.offset, Math.max(first.length, 1));
      showFlash("error", `${first.message} (line ${first.line}, column ${first.column}).`);
    }
  };

  const reprint = (indent, label) => {
    try {
      setText(printXml(xmlText, { indent, sortAttributes: indent !== "" && prefs.sortAttributes }));
    } catch (e) {
      updatePref("panelCollapsed", false);
      showFlash("error", `Can't ${label}: ${e.message}`);
    }
  };

  /** Replace the values of password / token / key elements and attributes with "********". */
  const handleMask = () => {
    if (!xmlText.trim()) {
      showFlash("warn", "Nothing to mask yet.");
      return;
    }
    try {
      const result = maskXmlSecrets(xmlText, { extraKeys: parseExtraKeys(prefs.extraSecretKeys) });
      if (result.masked.length === 0) {
        setMasked(null);
        showFlash("ok", "No secret values found. Add your own names under Options → Extra keys to mask.");
        return;
      }
      setXmlText(result.text);
      setMasked(result.masked);
      updatePref("panelCollapsed", false);
      const names = [...new Set(result.masked.map((m) => m.key))];
      const shown = names.slice(0, 4).join(", ") + (names.length > 4 ? "…" : "");
      showFlash(
        "ok",
        `Masked ${result.masked.length} value${result.masked.length === 1 ? "" : "s"} (${shown}). Press Ctrl+Z (⌘Z) in the editor to undo.`,
      );
    } catch (e) {
      updatePref("panelCollapsed", false);
      showFlash("error", `Can't mask secrets: ${e.message}`);
    }
  };

  const handleDownload = () => {
    const now = analyzeXml(xmlText);
    if (now.status !== "valid") {
      showFlash("error", "Fix the problems in the XML before downloading.");
      return;
    }
    setSaveDialogOpen(true);
  };

  const confirmDownload = (name) => {
    downloadText(xmlText, name, "application/xml");
    setFileName(name.replace(/\.xml$/i, ""));
    setSaveDialogOpen(false);
    showFlash("ok", `Downloaded ${name}.`);
  };

  /** Open the XML to JSON dialog, or point at the first problem. */
  const handleToJson = () => {
    const now = analyzeXml(xmlText);
    if (now.status === "empty") {
      showFlash("warn", "Nothing to convert yet.");
    } else if (now.status === "invalid") {
      updatePref("panelCollapsed", false);
      const first = now.errors[0];
      selectInEditor(first.offset, Math.max(first.length, 1));
      showFlash("error", `Fix the XML before converting: ${first.message} (line ${first.line}, column ${first.column}).`);
    } else {
      setToJsonOpen(true);
    }
  };

  const confirmJsonDownload = (name) => {
    downloadText(jsonToSave, name, "application/json");
    setJsonToSave(null);
    showFlash("ok", `Downloaded ${name}.`);
  };

  const handleClear = () => {
    setText("");
    setSearchTerm("");
  };

  /* ---------- Drag & drop ---------- */

  const hasFiles = (e) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
  const dropHandlers = {
    // Capture phase so Monaco never receives the file drop
    onDragOverCapture: (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setDragging(true);
    },
    onDragLeaveCapture: (e) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false);
    },
    onDropCapture: (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setDragging(false);
      loadFile(e.dataTransfer.files[0]);
    },
  };

  /* ---------- Render ---------- */

  const btn =
    "flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap bg-[var(--bg-secondary)] border border-[var(--border-color)] hover:bg-[var(--bg-tertiary)] transition-all cursor-pointer";
  const iconBtn =
    "flex items-center p-1.5 rounded-md bg-[var(--bg-secondary)] border border-[var(--border-color)] hover:bg-[var(--bg-tertiary)] transition-all cursor-pointer";
  const flashColors = {
    ok: "bg-[var(--success-soft)] text-[var(--success)]",
    error: "bg-[var(--danger-soft)] text-[var(--danger)]",
    warn: "bg-[var(--warning-soft)] text-[var(--warning)]",
  };
  const treeReady = analysis.status === "valid" && !checking;
  const { stats } = analysis;
  const count = (v) => (stats ? v.toLocaleString() : "—");

  return (
    <div className="flex h-full w-full overflow-hidden">
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        {/* Toolbar */}
        <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-main)]">
          <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto">
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept=".xml,application/xml,text/xml,.svg,.xsd,.xsl,.xslt,.wsdl,.plist,.rss,.atom,.config,.csproj,.txt"
              onChange={handleUpload}
            />
            <button className={btn} onClick={() => fileInputRef.current?.click()}>
              <Upload size={14} /> <span>Upload</span>
            </button>
            <button className={btn} onClick={() => setText(SAMPLE)}>
              <FileText size={14} /> <span>Sample</span>
            </button>
            <button
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap bg-[var(--accent)] text-white hover:opacity-90 transition-all cursor-pointer"
              onClick={handleValidate}
            >
              <CheckCircle size={14} /> <span>Validate</span>
            </button>
            <button
              className={btn}
              onClick={() => reprint(prefs.indent, "format")}
              title="Format (keeps values, text and element order exactly)"
            >
              <Type size={14} /> <span>Format</span>
            </button>
            <button className={btn} onClick={() => reprint("", "minify")} title="Minify (removes whitespace between tags only)">
              <Minimize size={14} /> <span>Minify</span>
            </button>
            <button
              className={btn}
              onClick={handleMask}
              title="Mask secrets: replace passwords, tokens, API keys and other secrets with ******** so the XML is safe to share"
              aria-label="Mask secrets"
            >
              <EyeOff size={14} /> <span>Mask</span>
            </button>
            <button className={btn} onClick={handleToJson} title="Convert this XML to JSON">
              <Braces size={14} /> <span>To JSON</span>
            </button>
            <span className="w-px h-5 bg-[var(--border-color)] mx-0.5" aria-hidden="true" />
            <button className={iconBtn} onClick={() => xmlText && copyText(xmlText, "XML")} title="Copy XML" aria-label="Copy XML">
              <Copy size={14} />
            </button>
            <button className={iconBtn} onClick={handleDownload} title="Download XML" aria-label="Download XML">
              <Download size={14} />
            </button>
            <button
              className="flex items-center p-1.5 rounded-md bg-[var(--danger-muted)] text-[var(--danger)] hover:bg-[var(--danger-strong)] transition-all cursor-pointer"
              onClick={handleClear}
              title="Clear"
              aria-label="Clear"
            >
              <Trash2 size={14} />
            </button>
          </div>

          {/* Code / Tree toggle */}
          <div className="flex items-center gap-1 bg-[var(--bg-secondary)] p-1 rounded-lg border border-[var(--border-color)] flex-shrink-0">
            {[
              ["code", "Code", Code2],
              ["tree", "Tree", ListTree],
            ].map(([id, label, icon]) => {
              const Icon = icon;
              return (
                <button
                  key={id}
                  onClick={() => setViewMode(id)}
                  className={`flex items-center gap-1 px-3 py-1 rounded-md text-xs font-medium transition-all cursor-pointer ${
                    viewMode === id
                      ? "bg-[var(--bg-primary)] text-[var(--text-main)] shadow-sm"
                      : "text-[var(--text-muted)] hover:text-[var(--text-main)]"
                  }`}
                >
                  <Icon size={12} /> {label}
                </button>
              );
            })}
          </div>
        </div>

        {flash && (
          <div role="status" className={`px-4 py-2 text-xs border-b border-[var(--border-color)] ${flashColors[flash.kind]}`}>
            {flash.text}
          </div>
        )}

        {/* Editor / tree */}
        <div className="flex-1 relative min-h-0" {...dropHandlers}>
          {/* The editor stays mounted in tree view so undo history and cursor survive */}
          <div className={`absolute inset-0 ${viewMode === "code" ? "" : "invisible"}`}>
            <Editor
              beforeMount={defineMonacoThemes}
              height="100%"
              defaultLanguage="xml"
              theme={monacoThemeFor(theme)}
              value={xmlText}
              onChange={(v) => setText(v ?? "")}
              onMount={(editor, monaco) => {
                editorRef.current = editor;
                monacoRef.current = monaco;
              }}
              options={{
                minimap: { enabled: false },
                fontSize: 14,
                wordWrap: "on",
                automaticLayout: true,
                dropIntoEditor: { enabled: false },
              }}
            />
          </div>

          {viewMode === "tree" && (
            <div className="absolute inset-0">
              {treeReady ? (
                <JsonTreeView
                  format="xml"
                  text={checkedText}
                  tree={analysis.tree}
                  onShowInCode={(row) => selectInEditor(row.offset, row.length)}
                  onCopyPath={(path) => copyText(path, "Path")}
                />
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-[var(--text-muted)] bg-[var(--bg-primary)]">
                  {analysis.status === "empty"
                    ? "Paste, upload or drop XML to see the tree."
                    : checking
                      ? "Checking…"
                      : "Fix the problems in the panel to see the tree."}
                </div>
              )}
            </div>
          )}

          {dragging && (
            <div
              className="absolute inset-0 z-20 flex items-center justify-center border-2 border-dashed border-[var(--accent)] pointer-events-none"
              style={{ background: "color-mix(in srgb, var(--bg-primary) 85%, transparent)" }}
            >
              <div className="flex flex-col items-center gap-2 text-[var(--accent)]">
                <Upload size={28} />
                <span className="text-sm font-semibold">Drop an XML file to open it</span>
              </div>
            </div>
          )}
        </div>
      </div>

      <ContextPanel
        docLabel="XML"
        idPrefix="xml"
        pathEndFirst
        searchPlaceholder="Name, value or path (order/item[2]/@sku)"
        sortLabel="Sort attributes when formatting"
        maskHelp={
          'Comma-separated. Mask secrets already covers elements and attributes named like passwords, tokens, API keys, private keys and client secrets in any spelling, and key/value pairs such as <add key="ApiSecret" value="…"/>.'
        }
        statItems={[
          ["Size", stats ? formatBytes(stats.bytes) : "—"],
          ["Lines", count(stats?.lines ?? 0)],
          ["Elements", count(stats?.elements ?? 0)],
          ["Attributes", count(stats?.attributes ?? 0)],
          ["Text nodes", count(stats?.texts ?? 0)],
          ["Comments", count(stats?.comments ?? 0)],
          ["Namespaces", count(stats?.namespaces ?? 0)],
          ["Depth", stats ? stats.depth : "—"],
        ]}
        collapsed={prefs.panelCollapsed}
        onToggleCollapsed={() => updatePref("panelCollapsed", !prefs.panelCollapsed)}
        analysis={analysis}
        checking={checking}
        searchTerm={searchTerm}
        onSearchTermChange={setSearchTerm}
        searchResult={searchResult}
        onResultClick={(m) =>
          m.on === "key" ? selectInEditor(m.entry.keyOffset, m.entry.keyLength) : selectInEditor(m.entry.valueOffset, m.entry.valueLength)
        }
        onCopyPath={(path) => copyText(path, "Path")}
        onProblemClick={(p) => selectInEditor(p.offset, Math.max(p.length, 1))}
        repairs={null}
        masked={masked}
        onMaskedClick={(m) => selectInEditor(m.offset, m.length)}
        onDismissMasked={() => setMasked(null)}
        extraSecretKeys={prefs.extraSecretKeys}
        onExtraSecretKeysChange={(v) => updatePref("extraSecretKeys", v)}
        indent={prefs.indent}
        onIndentChange={(v) => updatePref("indent", v)}
        sortKeys={prefs.sortAttributes}
        onSortKeysChange={(v) => updatePref("sortAttributes", v)}
        remember={prefs.remember}
        onRememberChange={(v) => updatePref("remember", v)}
      />

      {toJsonOpen && (
        <XmlToJsonDialog
          xml={xmlText}
          indent={prefs.indent}
          options={prefs.xmlToJson}
          onOptionsChange={(v) => updatePref("xmlToJson", v)}
          onOpenInExplore={(json) => navigate("/", { state: { json } })}
          onCopy={(json) => copyText(json, "JSON")}
          onDownload={(json) => {
            setToJsonOpen(false);
            setJsonToSave(json);
          }}
          onClose={() => setToJsonOpen(false)}
        />
      )}

      {jsonToSave !== null && (
        <SaveFileDialog
          title="Download JSON"
          extension="json"
          defaultName={fileName}
          onConfirm={confirmJsonDownload}
          onCancel={() => setJsonToSave(null)}
        />
      )}

      {saveDialogOpen && (
        <SaveFileDialog
          title="Download XML"
          extension="xml"
          defaultName={fileName}
          onConfirm={confirmDownload}
          onCancel={() => setSaveDialogOpen(false)}
        />
      )}
    </div>
  );
}

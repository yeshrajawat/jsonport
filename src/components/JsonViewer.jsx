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
  Wrench,
  Code2,
  ListTree,
  EyeOff,
  CodeXml,
} from "lucide-react";
import Editor from "@monaco-editor/react";
import { useLocation, useNavigate } from "react-router-dom";
import ContextPanel from "./ContextPanel";
import JsonTreeView from "./JsonTreeView";
import SaveFileDialog from "./SaveFileDialog";
import { useTheme, monacoThemeFor, defineMonacoThemes } from "../context/theme";
import { analyzeJson, printJson, searchIndex, repairJson } from "../utils/jsonTools";
import { downloadText } from "../utils/fileName";
import { maskSecrets, parseExtraKeys } from "../utils/secrets";
import { looksLikeXml } from "../utils/xmlTools";

/* ---------- Settings ---------- */

const SESSION_KEY = "jsonport:explore:text"; // sessionStorage: this tab only
const PREFS_KEY = "jsonport:explore:prefs"; // localStorage: UI preferences only, never content
const LARGE_FILE_BYTES = 5 * 1024 * 1024;

const SAMPLE = {
  users: [
    { id: 1, name: "Alice", email: "alice@example.com", roles: ["admin", "editor"], active: true },
    { id: 2, name: "Bob", email: "bob@example.com", roles: ["viewer"], active: false },
  ],
  total: 2,
};

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY)) || {};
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
 * JsonViewer: the Explore tool. A Monaco editor (or a tree view) with a
 * collapsible right panel for search, validation, repairs, stats and options.
 *
 * All parsing goes through utils/jsonTools.js, which works on the original
 * text, so Format / Minify never change numbers, key order or duplicates.
 */
export default function JsonViewer() {
  const { theme } = useTheme();
  const [prefs, setPrefs] = useState(() => ({
    indent: 2,
    sortKeys: false,
    remember: true,
    panelCollapsed: false,
    extraSecretKeys: "",
    ...loadPrefs(),
  }));

  const location = useLocation();
  const navigate = useNavigate();
  // Another tool can hand JSON over with navigate("/", { state: { json } })
  const handedOver = typeof location.state?.json === "string" ? location.state.json : null;

  const [jsonText, setJsonText] = useState(() => {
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
  const [repairs, setRepairs] = useState(null); // changes from the last repair, or null
  const [masked, setMasked] = useState(null); // values hidden by the last Mask secrets, or null
  const [flash, setFlash] = useState(null); // { kind: "ok" | "error" | "warn", text }
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [fileName, setFileName] = useState("data");
  const [dragging, setDragging] = useState(false);

  const editorRef = useRef(null);
  const monacoRef = useRef(null);
  const fileInputRef = useRef(null);
  const flashTimer = useRef(null);

  /* ---------- Analysis (debounced; longer pause for big documents) ---------- */

  const checkedText = useDebouncedValue(jsonText, jsonText.length > 1_000_000 ? 600 : 250);
  const analysis = useMemo(() => analyzeJson(checkedText), [checkedText]);
  const checking = checkedText !== jsonText;
  const searchResult = useMemo(() => searchIndex(analysis.index, searchTerm), [analysis, searchTerm]);

  /* ---------- Persistence ---------- */

  // Drop the handed-over JSON from history so a reload shows the saved text instead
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

  /* ---------- Repair highlights ---------- */

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    const model = editor?.getModel();
    if (!repairs || !model || !monaco) return undefined;
    const decorations = repairs.map((c) => {
      const start = model.getPositionAt(c.offset);
      const end = model.getPositionAt(c.offset + Math.max(c.length, 1));
      return {
        range: new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column),
        options: { inlineClassName: c.type === "removed" ? "json-repair-removed" : "json-repair-highlight" },
      };
    });
    const collection = editor.createDecorationsCollection(decorations);
    const id = setTimeout(() => collection.clear(), 6000);
    return () => {
      clearTimeout(id);
      collection.clear();
    };
  }, [repairs]);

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
    } catch {
      showFlash("error", "Couldn't copy: clipboard access was blocked by the browser.");
    }
  };

  const setText = (text) => {
    setJsonText(text);
    setRepairs(null);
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
      setFileName(file.name.replace(/\.json$/i, "") || "data");
    };
    reader.onerror = () => showFlash("error", `Couldn't read ${file.name}.`);
    reader.readAsText(file);
  };

  /* ---------- Toolbar actions ---------- */

  const handleUpload = (event) => {
    loadFile(event.target.files?.[0]);
    event.target.value = "";
  };

  const handleLoadSample = () => setText(JSON.stringify(SAMPLE, null, 2));

  /** Check right away (no debounce); jump to the first problem if any. */
  const handleValidate = () => {
    const now = analyzeJson(jsonText);
    if (now.status === "valid") {
      showFlash("ok", now.duplicates.length ? "Valid JSON, but it has duplicate keys." : "Valid JSON.");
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
      setText(printJson(jsonText, { indent, sortKeys: indent !== "" && prefs.sortKeys }));
    } catch (e) {
      updatePref("panelCollapsed", false);
      showFlash("error", `Can't ${label}: ${e.message}`);
    }
  };

  const handleRepair = () => {
    try {
      const { text, changes } = repairJson(jsonText);
      setJsonText(text);
      setRepairs(changes);
      updatePref("panelCollapsed", false);
      showFlash("ok", `Repaired ${changes.length} issue${changes.length === 1 ? "" : "s"}. Changes are highlighted.`);
    } catch (e) {
      showFlash("error", `Couldn't repair this JSON: ${e.message}`);
    }
  };

  /** Replace the values of password / token / key fields with "********". */
  const handleMask = () => {
    if (!jsonText.trim()) {
      showFlash("warn", "Nothing to mask yet.");
      return;
    }
    try {
      const result = maskSecrets(jsonText, { extraKeys: parseExtraKeys(prefs.extraSecretKeys) });
      if (result.masked.length === 0) {
        setMasked(null);
        showFlash("ok", "No secret values found. Add your own key names under Options → Extra keys to mask.");
        return;
      }
      setJsonText(result.text);
      setRepairs(null);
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
    const now = analyzeJson(jsonText);
    if (now.status !== "valid") {
      showFlash("error", "Fix the JSON before downloading (or use Repair).");
      return;
    }
    setSaveDialogOpen(true);
  };

  const confirmDownload = (name) => {
    downloadText(jsonText, name, "application/json");
    setFileName(name.replace(/\.json$/i, ""));
    setSaveDialogOpen(false);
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
  const showXmlHint = analysis.status === "invalid" && !checking && looksLikeXml(checkedText);

  return (
    <div className="flex h-full w-full overflow-hidden">
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        {/* Toolbar */}
        <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-main)]">
          <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto">
            <input ref={fileInputRef} type="file" className="hidden" accept=".json,application/json,.txt" onChange={handleUpload} />
            <button className={btn} onClick={() => fileInputRef.current?.click()}>
              <Upload size={14} /> <span>Upload</span>
            </button>
            <button className={btn} onClick={handleLoadSample}>
              <FileText size={14} /> <span>Sample</span>
            </button>
            <button
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap bg-[var(--accent)] text-white hover:opacity-90 transition-all cursor-pointer"
              onClick={handleValidate}
            >
              <CheckCircle size={14} /> <span>Validate</span>
            </button>
            {analysis.status === "invalid" && (
              <button className={btn} onClick={handleRepair}>
                <Wrench size={14} /> <span>Repair</span>
              </button>
            )}
            <button className={btn} onClick={() => reprint(prefs.indent, "format")} title="Format (keeps numbers and key order exactly)">
              <Type size={14} /> <span>Format</span>
            </button>
            <button className={btn} onClick={() => reprint("", "minify")}>
              <Minimize size={14} /> <span>Minify</span>
            </button>
            <button
              className={btn}
              onClick={handleMask}
              title="Mask secrets: replace passwords, tokens, API keys and other secrets with ******** so the JSON is safe to share"
              aria-label="Mask secrets"
            >
              <EyeOff size={14} /> <span>Mask</span>
            </button>
            <span className="w-px h-5 bg-[var(--border-color)] mx-0.5" aria-hidden="true" />
            <button className={iconBtn} onClick={() => jsonText && copyText(jsonText, "JSON")} title="Copy JSON" aria-label="Copy JSON">
              <Copy size={14} />
            </button>
            <button className={iconBtn} onClick={handleDownload} title="Download JSON" aria-label="Download JSON">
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

        {showXmlHint && (
          <div className="flex items-center gap-2 px-4 py-2 text-xs border-b border-[var(--border-color)] bg-[var(--bg-secondary)]">
            <CodeXml size={14} className="text-[var(--accent)] flex-shrink-0" />
            <span>This looks like XML, not JSON.</span>
            <button
              onClick={() => navigate("/xml", { state: { xml: jsonText } })}
              className="px-2 py-1 rounded-md text-[11px] font-medium bg-[var(--accent)] text-white hover:opacity-90 cursor-pointer"
            >
              Open in XML
            </button>
          </div>
        )}

        {/* Editor / tree */}
        <div className="flex-1 relative min-h-0" {...dropHandlers}>
          {/* The editor stays mounted in tree view so undo history and cursor survive */}
          <div className={`absolute inset-0 ${viewMode === "code" ? "" : "invisible"}`}>
            <Editor
              beforeMount={defineMonacoThemes}
              height="100%"
              defaultLanguage="json"
              theme={monacoThemeFor(theme)}
              value={jsonText}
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
                  text={checkedText}
                  tree={analysis.tree}
                  onShowInCode={(row) => selectInEditor(row.keyOffset ?? row.offset, row.keyOffset === null ? row.length : 0)}
                  onCopyPath={(path) => copyText(path || "(root)", "Path")}
                />
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-[var(--text-muted)] bg-[var(--bg-primary)]">
                  {analysis.status === "empty"
                    ? "Paste, upload or drop JSON to see the tree."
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
                <span className="text-sm font-semibold">Drop a JSON file to open it</span>
              </div>
            </div>
          )}
        </div>
      </div>

      <ContextPanel
        collapsed={prefs.panelCollapsed}
        onToggleCollapsed={() => updatePref("panelCollapsed", !prefs.panelCollapsed)}
        analysis={analysis}
        checking={checking}
        searchTerm={searchTerm}
        onSearchTermChange={setSearchTerm}
        searchResult={searchResult}
        onResultClick={(m) =>
          m.on === "key" && m.entry.keyOffset !== null
            ? selectInEditor(m.entry.keyOffset, m.entry.keyLength)
            : selectInEditor(m.entry.valueOffset, m.entry.valueLength)
        }
        onCopyPath={(path) => copyText(path, "Path")}
        onProblemClick={(p) => selectInEditor(p.offset, Math.max(p.length, 1))}
        onRepair={handleRepair}
        repairs={repairs}
        onRepairClick={(c) => selectInEditor(c.offset, c.length)}
        onDismissRepairs={() => setRepairs(null)}
        masked={masked}
        onMaskedClick={(m) => selectInEditor(m.offset, m.length)}
        onDismissMasked={() => setMasked(null)}
        extraSecretKeys={prefs.extraSecretKeys}
        onExtraSecretKeysChange={(v) => updatePref("extraSecretKeys", v)}
        indent={prefs.indent}
        onIndentChange={(v) => updatePref("indent", v)}
        sortKeys={prefs.sortKeys}
        onSortKeysChange={(v) => updatePref("sortKeys", v)}
        remember={prefs.remember}
        onRememberChange={(v) => updatePref("remember", v)}
      />

      {saveDialogOpen && (
        <SaveFileDialog
          title="Download JSON"
          extension="json"
          defaultName={fileName}
          onConfirm={confirmDownload}
          onCancel={() => setSaveDialogOpen(false)}
        />
      )}
    </div>
  );
}

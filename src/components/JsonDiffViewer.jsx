import React, { useEffect, useMemo, useRef, useState } from "react";
import Editor, { DiffEditor } from "@monaco-editor/react";
import {
  GitCompare,
  ArrowLeftRight,
  Wand2,
  ChevronUp,
  ChevronDown,
  Pencil,
  Upload,
  X,
  CheckCircle2,
  AlertTriangle,
  FileJson,
  FileText,
} from "lucide-react";
import { useTheme, monacoThemeFor, defineMonacoThemes } from "../context/theme";
import { CopyButton, PasteButton, smallButtonClass } from "./ui";
import { analyzeJson, printJson, repairJson } from "../utils/jsonTools";
import { diffJson, summarize, toJsonPatch } from "../utils/jsonDiff";

/* ---------- Constants ---------- */

const PREFS_KEY = "jsonport:diff:prefs"; // localStorage
const TEXT_KEYS = { left: "jsonport:diff:left", right: "jsonport:diff:right" }; // sessionStorage
const LIST_LIMIT = 2000;
const PREVIEW_MAX = 80;

const DEFAULT_PREFS = {
  mode: "json", // "json" | "text"
  arrays: "smart", // "smart" | "position" | "key"
  arrayKey: "id",
  ignoreWhitespace: true,
  sideBySide: true,
  sortKeys: false,
};

const SIDES = {
  left: { title: "Original", hint: "left" },
  right: { title: "Changed", hint: "right" },
};

const KIND = {
  added: { sign: "+", label: "Added", badge: "bg-green-500/15 text-[var(--success)]", deco: "jd-added", ruler: "#22c55e" },
  removed: { sign: "−", label: "Removed", badge: "bg-red-500/15 text-[var(--danger)]", deco: "jd-removed", ruler: "#ef4444" },
  changed: { sign: "~", label: "Changed", badge: "bg-amber-500/20 text-[var(--warning)]", deco: "jd-changed", ruler: "#f59e0b" },
  moved: { sign: "↔", label: "Moved", badge: "bg-blue-500/15 text-[var(--info)]", deco: "jd-moved", ruler: "#3b82f6" },
};

const SAMPLE_LEFT = `{
  "id": 1024,
  "name": "JSONPort",
  "version": "2.0.0",
  "price": 0,
  "tags": ["json", "viewer", "csv"],
  "owner": { "name": "Ana", "email": "ana@example.com" },
  "features": [
    { "id": "diff", "enabled": false },
    { "id": "explore", "enabled": true }
  ],
  "beta": true
}`;

const SAMPLE_RIGHT = `{
  "name": "JSONPort",
  "id": 1024,
  "version": "2.1.0",
  "price": "0",
  "tags": ["fast", "json", "viewer", "csv"],
  "owner": { "name": "Ana", "email": "ana@jsonport.dev" },
  "features": [
    { "id": "explore", "enabled": true },
    { "id": "diff", "enabled": true },
    { "id": "csv", "enabled": true }
  ],
  "license": "MIT"
}`;

const EDITOR_OPTIONS = {
  minimap: { enabled: false },
  fontSize: 13,
  wordWrap: "on",
  automaticLayout: true,
  scrollBeyondLastLine: false,
  dropIntoEditor: { enabled: false },
};

/* ---------- Helpers ---------- */

const cut = (s, max = PREVIEW_MAX) => (s.length > max ? `${s.slice(0, max)}…` : s);

function readPrefs() {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") };
  } catch {
    return DEFAULT_PREFS;
  }
}

function readText(side) {
  try {
    return sessionStorage.getItem(TEXT_KEYS[side]) ?? "";
  } catch {
    return "";
  }
}

function useDebounced(value, delay) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

/** Human description of a JSON-mode side ({3} → "object · 3 keys"). */
function describeValue(side) {
  if (!side) return "";
  if (side.type === "object") return `object · ${side.preview.slice(1, -1)} keys`;
  if (side.type === "array") return `array · ${side.preview.slice(1, -1)} items`;
  return side.preview;
}

function rangeOf(model, offset, length) {
  const s = model.getPositionAt(offset);
  const e = model.getPositionAt(offset + length);
  return { startLineNumber: s.lineNumber, startColumn: s.column, endLineNumber: e.lineNumber, endColumn: e.column };
}

function reveal(editor, offset, length) {
  const model = editor?.getModel();
  if (!model) return;
  const range = rangeOf(model, offset, length);
  editor.revealRangeInCenterIfOutsideViewport(range);
  editor.setSelection(range);
}

/** Text-mode change from Monaco's ILineChange. */
function toTextChange(lc, leftLines, rightLines) {
  const kind = lc.originalEndLineNumber === 0 ? "added" : lc.modifiedEndLineNumber === 0 ? "removed" : "changed";
  const span = (start, end) => (end === 0 ? null : start === end ? `${start}` : `${start}–${end}`);
  const leftSpan = span(lc.originalStartLineNumber, lc.originalEndLineNumber);
  const rightSpan = span(lc.modifiedStartLineNumber, lc.modifiedEndLineNumber);
  const first = (lines, n) => (lines[n - 1] ?? "").trim();
  return {
    kind,
    lc,
    title:
      kind === "added"
        ? `Line ${rightSpan} added`
        : kind === "removed"
          ? `Line ${leftSpan} removed`
          : leftSpan === rightSpan
            ? `Line ${leftSpan}`
            : `Line ${leftSpan} → ${rightSpan}`,
    before: kind === "added" ? "" : cut(first(leftLines, lc.originalStartLineNumber)),
    after: kind === "removed" ? "" : cut(first(rightLines, lc.modifiedStartLineNumber)),
  };
}

/* ---------- Input pane ---------- */

function InputPane({ side, value, onChange, analysis, onRepair, onFile, monacoTheme }) {
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef(null);
  const { title, hint } = SIDES[side];

  const hasFiles = (e) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
  const first = analysis.errors[0];

  return (
    <div
      className="relative flex flex-col min-w-0 min-h-0 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] overflow-hidden"
      onDragOverCapture={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false);
      }}
      onDropCapture={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setDragging(false);
        onFile(e.dataTransfer.files[0]);
      }}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[var(--border-color)]">
        <div className="text-xs font-semibold">
          {title} <span className="opacity-50 font-normal">({hint})</span>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json,text/plain"
            className="hidden"
            onChange={(e) => {
              onFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button className={smallButtonClass} onClick={() => fileRef.current?.click()} title="Open a file (or drop one here)">
            <Upload size={11} /> Open
          </button>
          <PasteButton onPaste={onChange} />
          <button className={smallButtonClass} onClick={() => onChange("")} disabled={!value} title="Clear">
            <X size={11} />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0">
        <Editor
          beforeMount={defineMonacoThemes}
          height="100%"
          language="json"
          theme={monacoTheme}
          value={value}
          onChange={(v) => onChange(v ?? "")}
          options={EDITOR_OPTIONS}
        />
      </div>

      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-t border-[var(--border-color)] text-[11px] min-h-8">
        {analysis.status === "empty" && <span className="opacity-50">Paste, type, open or drop JSON</span>}
        {analysis.status === "valid" && (
          <span className="flex items-center gap-1 text-[var(--success)]">
            <CheckCircle2 size={12} /> Valid JSON · {analysis.stats.lines.toLocaleString()} lines
            {analysis.duplicates.length > 0 && (
              <span className="text-[var(--warning)] ml-2">
                {analysis.duplicates.length} duplicate key{analysis.duplicates.length > 1 ? "s" : ""} (the last one counts)
              </span>
            )}
          </span>
        )}
        {analysis.status === "invalid" && (
          <>
            <span className="flex items-center gap-1 text-[var(--danger)] min-w-0" title={first ? first.message : ""}>
              <AlertTriangle size={12} className="flex-shrink-0" />
              <span className="truncate">
                {first ? `Line ${first.line}, col ${first.column}: ${first.message}` : "Invalid JSON"}
              </span>
            </span>
            <button className={smallButtonClass} onClick={onRepair}>
              <Wand2 size={11} /> Repair
            </button>
          </>
        )}
      </div>

      {dragging && (
        <div
          className="absolute inset-0 z-10 m-1 rounded-md border-2 border-dashed border-[var(--accent)] flex items-center justify-center text-xs font-semibold text-[var(--accent)] pointer-events-none"
          style={{ background: "color-mix(in srgb, var(--bg-primary) 85%, transparent)" }}
        >
          Drop to load into {title}
        </div>
      )}
    </div>
  );
}

/* ---------- Text-mode diff editor ---------- */

/**
 * Monaco's diff editor. Detaches and disposes its models itself on unmount:
 * letting @monaco-editor/react dispose them first throws "TextModel got
 * disposed before DiffEditorWidget model got reset".
 */
function TextDiff({ original, modified, theme, sideBySide, ignoreWhitespace, onMount, onChanges }) {
  const editorRef = useRef(null);
  useEffect(
    () => () => {
      const ed = editorRef.current;
      if (!ed) return;
      const models = ed.getModel();
      try {
        ed.setModel(null);
      } catch {
        /* already disposed */
      }
      models?.original.dispose();
      models?.modified.dispose();
    },
    [],
  );
  return (
    <DiffEditor
      beforeMount={defineMonacoThemes}
      height="100%"
      language="json"
      theme={theme}
      original={original}
      modified={modified}
      keepCurrentOriginalModel
      keepCurrentModifiedModel
      options={{
        ...EDITOR_OPTIONS,
        readOnly: true,
        originalEditable: false,
        renderSideBySide: sideBySide,
        // Monaco switches to inline below 900px by default; respect the user's choice
        useInlineViewWhenSpaceIsLimited: false,
        ignoreTrimWhitespace: ignoreWhitespace,
      }}
      onMount={(ed) => {
        editorRef.current = ed;
        onMount(ed);
        ed.onDidUpdateDiff(() => onChanges(ed.getLineChanges() ?? []));
      }}
    />
  );
}

/* ---------- Change list ---------- */

function ChangeItem({ change, mode, active, onClick }) {
  const k = KIND[change.kind];
  return (
    <button
      onClick={onClick}
      className={`w-full text-left px-3 py-2 border-b border-[var(--border-color)] flex gap-2 items-start cursor-pointer transition-colors ${
        active ? "bg-[var(--bg-tertiary)]" : "hover:bg-[var(--bg-tertiary)]"
      }`}
      style={active ? { boxShadow: "inset 3px 0 0 var(--accent)" } : undefined}
    >
      <span className={`w-5 h-5 flex-shrink-0 rounded text-xs font-bold flex items-center justify-center ${k.badge}`} title={k.label}>
        {k.sign}
      </span>
      <span className="min-w-0 flex-1">
        {mode === "json" ? (
          <>
            <span className="block font-mono text-xs truncate" title={change.path}>
              {change.path}
            </span>
            <span className="block font-mono text-[11px] opacity-70 truncate">
              {change.kind === "changed" && (
                <>
                  {describeValue(change.left)} → {describeValue(change.right)}
                  {change.typeChanged && <span className="text-[var(--warning)]"> ({change.left.type} → {change.right.type})</span>}
                </>
              )}
              {change.kind === "added" && describeValue(change.right)}
              {change.kind === "removed" && describeValue(change.left)}
              {change.kind === "moved" && `position ${change.from} → ${change.to}`}
            </span>
          </>
        ) : (
          <>
            <span className="block text-xs">{change.title}</span>
            {change.before && <span className="block font-mono text-[11px] text-[var(--danger)] truncate">− {change.before}</span>}
            {change.after && <span className="block font-mono text-[11px] text-[var(--success)] truncate">+ {change.after}</span>}
          </>
        )}
      </span>
    </button>
  );
}

/* ---------- Main component ---------- */

export default function JsonDiffViewer() {
  const { theme } = useTheme();
  const monacoTheme = monacoThemeFor(theme);

  const [prefs, setPrefs] = useState(readPrefs);
  const setPref = (key, value) => {
    setPrefs((p) => ({ ...p, [key]: value }));
    setCurrent(0);
  };
  const { mode } = prefs;

  const [texts, setTexts] = useState(() => ({ left: readText("left"), right: readText("right") }));
  const setText = (side, value) => setTexts((t) => ({ ...t, [side]: value }));

  const [stage, setStage] = useState("input"); // "input" | "result"
  const [current, setCurrent] = useState(0);
  const [lineChanges, setLineChanges] = useState(null); // Text mode, from Monaco
  const [flash, setFlash] = useState(null);
  const flashTimer = useRef(null);

  const diffEditorRef = useRef(null);
  const editorRefs = useRef({ left: null, right: null });
  const [editorsMounted, setEditorsMounted] = useState(0);

  /* ---------- Persistence ---------- */

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      /* storage unavailable */
    }
  }, [prefs]);

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        for (const side of ["left", "right"]) sessionStorage.setItem(TEXT_KEYS[side], texts[side]);
      } catch {
        /* too big or unavailable: keep working without saving */
      }
    }, 400);
    return () => clearTimeout(t);
  }, [texts]);

  /* ---------- Analysis ---------- */

  const debLeft = useDebounced(texts.left, 250);
  const debRight = useDebounced(texts.right, 250);
  const leftAnalysis = useMemo(() => analyzeJson(debLeft), [debLeft]);
  const rightAnalysis = useMemo(() => analyzeJson(debRight), [debRight]);

  const arrayKey = useDebounced(prefs.arrayKey.trim() || "id", 300);
  const jsonResult = useMemo(
    () =>
      stage === "result" && mode === "json"
        ? diffJson(texts.left, texts.right, { arrays: prefs.arrays, arrayKey })
        : null,
    [stage, mode, texts.left, texts.right, prefs.arrays, arrayKey],
  );

  const textChanges = useMemo(() => {
    if (mode !== "text" || !lineChanges) return [];
    const leftLines = texts.left.split(/\r?\n/);
    const rightLines = texts.right.split(/\r?\n/);
    return lineChanges.map((lc) => toTextChange(lc, leftLines, rightLines));
  }, [mode, lineChanges, texts.left, texts.right]);

  const changes = mode === "json" ? (jsonResult?.ok ? jsonResult.changes : []) : textChanges;
  const index = Math.min(current, Math.max(changes.length - 1, 0));
  const ready = mode === "json" ? !!jsonResult?.ok : lineChanges !== null;

  /* ---------- Messages ---------- */

  const showFlash = (text, kind = "info") => {
    clearTimeout(flashTimer.current);
    setFlash({ text, kind });
    flashTimer.current = setTimeout(() => setFlash(null), 3500);
  };

  /* ---------- Input actions ---------- */

  const loadFile = (side, file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      setText(side, String(e.target.result));
      showFlash(`Loaded ${file.name} into ${SIDES[side].title}.`);
    };
    reader.onerror = () => showFlash(`Couldn't read ${file.name}.`, "error");
    reader.readAsText(file);
  };

  const repair = (side) => {
    try {
      const { text, changes: fixes } = repairJson(texts[side]);
      setText(side, text);
      showFlash(`${SIDES[side].title}: repaired ${fixes.length} problem${fixes.length === 1 ? "" : "s"}. Check the result.`);
    } catch (e) {
      showFlash(`${SIDES[side].title}: couldn't repair (${e.message}).`, "error");
    }
  };

  const formatBoth = () => {
    const next = { ...texts };
    const failed = [];
    for (const side of ["left", "right"]) {
      if (!texts[side].trim()) continue;
      try {
        next[side] = printJson(texts[side], { indent: 2, sortKeys: prefs.sortKeys });
      } catch {
        failed.push(SIDES[side].title);
      }
    }
    setTexts(next);
    if (failed.length) showFlash(`${failed.join(" and ")} ${failed.length > 1 ? "aren't" : "isn't"} valid JSON, so it was left as is.`, "error");
  };

  const swap = () => setTexts((t) => ({ left: t.right, right: t.left }));

  const loadSample = () => setTexts({ left: SAMPLE_LEFT, right: SAMPLE_RIGHT });

  const bothEmpty = !texts.left.trim() && !texts.right.trim();
  const invalidSides = [leftAnalysis, rightAnalysis].filter((a) => a.status !== "valid");
  const compareBlocked =
    bothEmpty ? "Add JSON to both sides first" : mode === "json" && invalidSides.length ? "JSON mode needs valid JSON on both sides. Fix or repair it, or switch to Text mode." : "";

  const compare = () => {
    setCurrent(0);
    setLineChanges(null);
    setStage("result");
  };

  const edit = () => {
    setStage("input");
    setLineChanges(null);
    editorRefs.current = { left: null, right: null };
    diffEditorRef.current = null;
  };

  /* ---------- Result navigation ---------- */

  const jump = (i) => {
    const change = changes[i];
    if (!change) return;
    setCurrent(i);
    if (mode === "json") {
      const { left, right } = editorRefs.current;
      const target = change.kind === "changed" ? "value" : "whole";
      if (change.left) reveal(left, target === "value" ? change.left.valueOffset : change.left.offset, target === "value" ? change.left.valueLength : change.left.length);
      else if (change.leftAnchor !== undefined) reveal(left, change.leftAnchor, 0);
      if (change.right) reveal(right, target === "value" ? change.right.valueOffset : change.right.offset, target === "value" ? change.right.valueLength : change.right.length);
      else if (change.rightAnchor !== undefined) reveal(right, change.rightAnchor, 0);
    } else {
      const ed = diffEditorRef.current;
      if (!ed) return;
      const { lc } = change;
      const line = (editor, start, end) => {
        const n = Math.max(start, 1);
        editor.revealLineInCenterIfOutsideViewport(n);
        editor.setSelection({ startLineNumber: n, startColumn: 1, endLineNumber: Math.max(end, n), endColumn: 1 });
      };
      line(ed.getOriginalEditor(), lc.originalStartLineNumber, lc.originalEndLineNumber);
      line(ed.getModifiedEditor(), lc.modifiedStartLineNumber, lc.modifiedEndLineNumber);
    }
  };

  const step = (delta) => changes.length && jump((index + delta + changes.length) % changes.length);

  /* ---------- JSON-mode highlights ---------- */

  useEffect(() => {
    if (!jsonResult?.ok || editorsMounted < 2) return;
    const { left, right } = editorRefs.current;
    if (!left?.getModel() || !right?.getModel()) return;
    const decos = { left: [], right: [] };
    const add = (side, kind, offset, length) => {
      const model = editorRefs.current[side].getModel();
      decos[side].push({
        range: rangeOf(model, offset, length),
        options: {
          className: KIND[kind].deco,
          linesDecorationsClassName: `${KIND[kind].deco}-gutter`,
          overviewRuler: { color: KIND[kind].ruler, position: 7 },
        },
      });
    };
    for (const c of jsonResult.changes.slice(0, 5000)) {
      const useValue = c.kind === "changed" || c.kind === "moved";
      if (c.left) add("left", c.kind, useValue ? c.left.valueOffset : c.left.offset, useValue ? c.left.valueLength : c.left.length);
      if (c.right) add("right", c.kind, useValue ? c.right.valueOffset : c.right.offset, useValue ? c.right.valueLength : c.right.length);
    }
    const lc = left.createDecorationsCollection(decos.left);
    const rc = right.createDecorationsCollection(decos.right);
    return () => {
      try {
        lc.clear();
        rc.clear();
      } catch {
        /* editor already gone */
      }
    };
  }, [jsonResult, editorsMounted]);

  /* ---------- Export ---------- */

  const summaryText = () => {
    if (mode === "json") {
      const lines = changes.map((c) => {
        if (c.kind === "changed") return `~ ${c.path}: ${describeValue(c.left)} → ${describeValue(c.right)}`;
        if (c.kind === "added") return `+ ${c.path}: ${describeValue(c.right)}`;
        if (c.kind === "removed") return `− ${c.path}: ${describeValue(c.left)}`;
        return `↔ ${c.path}: position ${c.from} → ${c.to}`;
      });
      return [summarize(jsonResult.counts), "", ...lines].join("\n");
    }
    const lines = changes.map((c) => [c.title, c.before && `  − ${c.before}`, c.after && `  + ${c.after}`].filter(Boolean).join("\n"));
    return [`${changes.length} changed block${changes.length === 1 ? "" : "s"}`, "", ...lines].join("\n");
  };

  /* ---------- Render ---------- */

  const summary =
    mode === "json"
      ? jsonResult?.ok
        ? summarize(jsonResult.counts)
        : ""
      : lineChanges
        ? changes.length
          ? `${changes.length} changed block${changes.length === 1 ? "" : "s"}`
          : "No differences"
        : "Comparing…";

  const modeToggle = (
    <div className="flex rounded-md border border-[var(--border-color)] overflow-hidden text-xs" role="tablist" aria-label="Compare mode">
      {[
        ["json", "JSON", FileJson, "Compare the data: ignores formatting and key order"],
        ["text", "Text", FileText, "Compare line by line, exactly as written"],
      ].map(([id, label, icon, title]) => {
        const Icon = icon;
        return (
          <button
            key={id}
            role="tab"
            aria-selected={mode === id}
            title={title}
            onClick={() => {
              setPref("mode", id);
              setLineChanges(null);
            }}
            className={`flex items-center gap-1 px-2.5 py-1 cursor-pointer ${
              mode === id ? "bg-[var(--accent)] text-white" : "bg-[var(--bg-primary)] hover:bg-[var(--bg-tertiary)]"
            }`}
          >
            <Icon size={12} /> {label}
          </button>
        );
      })}
    </div>
  );

  const fieldClass =
    "px-2 py-1 text-xs rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]";

  return (
    <div className="flex flex-col h-full w-full min-h-0 bg-[var(--bg-primary)] text-[var(--text-main)]">
      {/* Header */}
      <div className="px-6 pt-5 pb-3 border-b border-[var(--border-color)]">
        <div className="flex items-center gap-3 mb-1">
          <span
            className="w-9 h-9 rounded-lg flex items-center justify-center"
            style={{ background: "color-mix(in srgb, var(--accent) 12%, transparent)", color: "var(--accent-icon)" }}
          >
            <GitCompare size={20} />
          </span>
          <h1 className="text-2xl font-bold">Diff</h1>
        </div>
        <p className="text-xs opacity-60">
          Compare two JSON documents by their data (JSON mode) or line by line (Text mode). Everything stays in your browser.
        </p>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 px-6 py-2 border-b border-[var(--border-color)]">
        {modeToggle}

        {stage === "input" ? (
          <>
            <button className={smallButtonClass} onClick={loadSample}>
              Load sample
            </button>
            <button className={smallButtonClass} onClick={swap} disabled={bothEmpty} title="Swap left and right">
              <ArrowLeftRight size={11} /> Swap sides
            </button>
            <button className={smallButtonClass} onClick={formatBoth} disabled={bothEmpty} title="Pretty-print both sides (numbers and strings are kept exactly)">
              <Wand2 size={11} /> Format both
            </button>
            <label className="flex items-center gap-1 text-[11px] cursor-pointer select-none">
              <input type="checkbox" checked={prefs.sortKeys} onChange={(e) => setPref("sortKeys", e.target.checked)} className="accent-[var(--accent)]" />
              sort keys
            </label>
          </>
        ) : mode === "json" ? (
          <>
            <label className="flex items-center gap-1.5 text-[11px]">
              <span className="opacity-70">Arrays</span>
              <select value={prefs.arrays} onChange={(e) => setPref("arrays", e.target.value)} className={fieldClass}>
                <option value="smart">Align items (inserts don't shift the rest)</option>
                <option value="position">Compare by position</option>
                <option value="key">Match items by key</option>
              </select>
            </label>
            {prefs.arrays === "key" && (
              <input
                value={prefs.arrayKey}
                onChange={(e) => setPref("arrayKey", e.target.value)}
                placeholder="id"
                aria-label="Key to match array items by"
                className={`${fieldClass} w-24 font-mono`}
              />
            )}
          </>
        ) : (
          <>
            <label className="flex items-center gap-1 text-[11px] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={prefs.ignoreWhitespace}
                onChange={(e) => setPref("ignoreWhitespace", e.target.checked)}
                className="accent-[var(--accent)]"
              />
              Ignore leading/trailing whitespace
            </label>
            <label className="flex items-center gap-1 text-[11px] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={!prefs.sideBySide}
                onChange={(e) => setPref("sideBySide", !e.target.checked)}
                className="accent-[var(--accent)]"
              />
              Inline view
            </label>
          </>
        )}

        {flash && (
          <span className={`text-[11px] ${flash.kind === "error" ? "text-[var(--danger)]" : "opacity-70"}`} role="status">
            {flash.text}
          </span>
        )}

        <div className="ml-auto flex items-center gap-2">
          {stage === "input" ? (
            <button
              onClick={compare}
              disabled={!!compareBlocked}
              title={compareBlocked}
              className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-md bg-[var(--accent)] text-white hover:opacity-90 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <GitCompare size={13} /> Compare
            </button>
          ) : (
            <>
              {summary && <span data-testid="diff-summary" className="text-xs font-medium whitespace-nowrap">{summary}</span>}
              <div className="flex items-center rounded-md border border-[var(--border-color)] overflow-hidden">
                <button className="px-1.5 py-1 hover:bg-[var(--bg-tertiary)] cursor-pointer disabled:opacity-40" onClick={() => step(-1)} disabled={!changes.length} title="Previous change">
                  <ChevronUp size={13} />
                </button>
                <span className="px-2 text-[11px] font-mono whitespace-nowrap">
                  {changes.length ? `${index + 1} / ${changes.length}` : "0 / 0"}
                </span>
                <button className="px-1.5 py-1 hover:bg-[var(--bg-tertiary)] cursor-pointer disabled:opacity-40" onClick={() => step(1)} disabled={!changes.length} title="Next change">
                  <ChevronDown size={13} />
                </button>
              </div>
              <CopyButton getValue={() => (ready ? summaryText() : "")} label="Copy summary" />
              {mode === "json" && jsonResult?.ok && (
                <CopyButton getValue={() => toJsonPatch(texts.left, texts.right)} label="Copy JSON Patch" />
              )}
              <button
                onClick={edit}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--bg-tertiary)] cursor-pointer"
              >
                <Pencil size={12} /> Edit inputs
              </button>
            </>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 p-4">
        {stage === "input" ? (
          <div className="h-full grid grid-cols-1 md:grid-cols-2 gap-4 min-h-[480px]">
            {["left", "right"].map((side) => (
              <InputPane
                key={side}
                side={side}
                value={texts[side]}
                onChange={(v) => setText(side, v)}
                analysis={side === "left" ? leftAnalysis : rightAnalysis}
                onRepair={() => repair(side)}
                onFile={(f) => loadFile(side, f)}
                monacoTheme={monacoTheme}
              />
            ))}
          </div>
        ) : mode === "json" && !jsonResult?.ok ? (
          <div className="max-w-xl mx-auto mt-10 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] p-5 text-sm">
            <div className="flex items-center gap-2 font-semibold text-[var(--danger)] mb-2">
              <AlertTriangle size={16} /> JSON mode needs valid JSON on both sides
            </div>
            <ul className="text-xs list-disc pl-5 mb-4 space-y-1">
              {["left", "right"].map((side) => {
                const a = jsonResult?.[side];
                if (!a || a.status === "valid") return null;
                const e = a.errors[0];
                return (
                  <li key={side}>
                    {SIDES[side].title}: {a.status === "empty" ? "empty" : e ? `line ${e.line}, col ${e.column}: ${e.message}` : "invalid"}
                  </li>
                );
              })}
            </ul>
            <div className="flex gap-2">
              <button className={smallButtonClass} onClick={edit}>
                <Pencil size={11} /> Edit inputs
              </button>
              <button className={smallButtonClass} onClick={() => setPref("mode", "text")}>
                <FileText size={11} /> Compare as text instead
              </button>
            </div>
          </div>
        ) : (
          <div className="h-full grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-4 min-h-[480px]">
            {/* Editors */}
            <div className="min-h-0 min-w-0 rounded-lg border border-[var(--border-color)] overflow-hidden flex flex-col bg-[var(--bg-secondary)]">
              {mode === "json" ? (
                <>
                  <div className="grid grid-cols-2 text-xs font-semibold border-b border-[var(--border-color)]">
                    <div className="px-3 py-1.5">Original</div>
                    <div className="px-3 py-1.5 border-l border-[var(--border-color)]">Changed</div>
                  </div>
                  <div className="flex-1 min-h-0 grid grid-cols-2">
                    {["left", "right"].map((side) => (
                      <div key={side} className={`min-w-0 min-h-0 ${side === "right" ? "border-l border-[var(--border-color)]" : ""}`}>
                        <Editor
                          beforeMount={defineMonacoThemes}
                          height="100%"
                          language="json"
                          theme={monacoTheme}
                          value={texts[side]}
                          options={{ ...EDITOR_OPTIONS, readOnly: true, domReadOnly: true }}
                          onMount={(ed) => {
                            editorRefs.current[side] = ed;
                            setEditorsMounted((n) => n + 1);
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <TextDiff
                  original={texts.left}
                  modified={texts.right}
                  theme={monacoTheme}
                  sideBySide={prefs.sideBySide}
                  ignoreWhitespace={prefs.ignoreWhitespace}
                  onMount={(ed) => (diffEditorRef.current = ed)}
                  onChanges={setLineChanges}
                />
              )}
            </div>

            {/* Change list */}
            <div className="min-h-0 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] flex flex-col overflow-hidden">
              <div className="px-3 py-2 border-b border-[var(--border-color)] text-xs font-semibold flex items-center justify-between">
                <span>Changes{ready ? ` (${changes.length.toLocaleString()})` : ""}</span>
                {mode === "json" && <span className="font-normal opacity-60">by path</span>}
              </div>
              {mode === "json" &&
                jsonResult?.notes.map((n) => (
                  <div key={n} className="px-3 py-2 text-[11px] text-[var(--warning)] bg-amber-500/10 border-b border-[var(--border-color)]">
                    {n}
                  </div>
                ))}
              <div data-testid="diff-changes" className="flex-1 min-h-0 overflow-y-auto">
                {!ready ? (
                  <div className="p-6 text-center text-xs opacity-60">Comparing…</div>
                ) : changes.length === 0 ? (
                  <div className="p-6 text-center text-xs">
                    <CheckCircle2 size={20} className="mx-auto mb-2 text-[var(--success)]" />
                    <div className="font-semibold">No differences</div>
                    <div className="opacity-60 mt-1">
                      {mode === "json"
                        ? "Both sides hold the same data (formatting and key order are ignored)."
                        : prefs.ignoreWhitespace
                          ? "The texts match, ignoring leading/trailing whitespace."
                          : "The texts are identical."}
                    </div>
                  </div>
                ) : (
                  <>
                    {changes.slice(0, LIST_LIMIT).map((c, i) => (
                      <ChangeItem key={i} change={c} mode={mode} active={i === index} onClick={() => jump(i)} />
                    ))}
                    {changes.length > LIST_LIMIT && (
                      <div className="p-3 text-[11px] opacity-60">
                        Showing the first {LIST_LIMIT.toLocaleString()} changes. Prev/Next and Copy summary cover all of them.
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

import React, { useMemo, useState } from "react";
import Editor from "@monaco-editor/react";
import {
  Upload,
  FileText,
  CheckCircle,
  Copy,
  Download,
  Trash2,
  Table,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import {
  jsonTextToCsv,
  withBom,
  selectColumns,
  DEFAULTS as CSV_DEFAULTS,
  WHOLE_OBJECT,
} from "../utils/jsonToCsv";
import CsvGrid from "./CsvGrid";
import { useTheme, monacoThemeFor, defineMonacoThemes } from "../context/theme";
import SaveFileDialog from "./SaveFileDialog";
import { downloadText } from "../utils/fileName";

const SAMPLE_JSON = JSON.stringify(
  [
    {
      id: 1,
      name: "Alice Johnson",
      email: "alice@example.com",
      active: true,
      address: { city: "Seattle", zip: "98101" },
      tags: ["admin", "beta"],
    },
    {
      id: 2,
      name: "Bob Singh",
      email: "bob@example.com",
      active: false,
      address: { city: "Austin", zip: "73301" },
      tags: ["user"],
    },
    {
      id: 3,
      name: "Carol, Jr.",
      email: "carol@example.com",
      active: true,
      address: { city: "Berlin", zip: "10115" },
      tags: [],
    },
  ],
  null,
  2,
);

const DELIMITER_OPTIONS = [
  { value: ",", label: "Comma (,)" },
  { value: ";", label: "Semicolon (;)" },
  { value: "\t", label: "Tab (\\t)" },
  { value: "|", label: "Pipe (|)" },
];

const FIELD_CLASS =
  "w-full px-2 py-1.5 text-xs rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]";

const EMPTY_META = {
  rowCount: 0,
  headers: [],
  source: "",
  skipped: 0,
  arrayProperties: [],
};

/** Human-readable warnings for things the conversion changed or left out. */
function buildWarnings(result) {
  const out = [];
  if (result.skipped > 0) {
    out.push(
      `Skipped ${result.skipped} item(s) in the row array that are not objects (numbers, strings or nested arrays).`,
    );
  }
  if (result.arrayProperties.length > 1 && result.source.startsWith("property")) {
    out.push(
      `Found ${result.arrayProperties.length} arrays (${result.arrayProperties.join(", ")}); using ${result.source}. Choose another under Conversion Options → Rows.`,
    );
  }
  for (const { from, to } of result.renamedHeaders) {
    out.push(`Two different fields both flatten to "${from}"; the second is shown as "${to}".`);
  }
  return out;
}

/**
 * JsonToCsvViewer — converts a JSON document into CSV.
 *
 * Layout: input and output are stacked vertically. Before a conversion the
 * input editor fills the area. After a successful Convert the input collapses
 * to a one-line bar and the CSV output takes the space; the input can be
 * expanded again to edit (both panes are then shown, one above the other).
 * A right context panel holds conversion options and metadata.
 */
export default function JsonToCsvViewer() {
  const { theme } = useTheme();
  const [jsonText, setJsonText] = useState("");
  const [csvText, setCsvText] = useState("");
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [warnings, setWarnings] = useState([]);
  const [meta, setMeta] = useState(EMPTY_META);
  // Header names the user unchecked; left out of the preview, Copy and Download.
  // Kept by name so they survive a re-convert after an option change.
  const [excluded, setExcluded] = useState(() => new Set());

  // Conversion options (passed to jsonToCsv). Changing one re-converts.
  const [opts, setOpts] = useState({
    delimiter: CSV_DEFAULTS.delimiter,
    flattenSeparator: CSV_DEFAULTS.flattenSeparator,
    arraySeparator: CSV_DEFAULTS.arraySeparator,
    protectFormulas: CSV_DEFAULTS.protectFormulas,
    rowsKey: undefined,
  });
  // BOM only affects the downloaded file, never the preview or clipboard
  const [includeBom, setIncludeBom] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);

  // Vertical layout: input collapses after a successful conversion
  const [inputCollapsed, setInputCollapsed] = useState(false);
  // True when the input was edited after the last conversion
  const [outputStale, setOutputStale] = useState(false);

  // Download "save as" dialog
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  // Last name used, offered again next time
  const [fileName, setFileName] = useState("data");

  const hasOutput = csvText.length > 0;

  // The conversion result with unchecked columns removed
  const view = useMemo(
    () =>
      excluded.size === 0
        ? { csv: csvText, headers: meta.headers, rows }
        : selectColumns(meta.headers, rows, (h) => !excluded.has(h), {
            delimiter: opts.delimiter,
          }),
    [csvText, meta.headers, rows, excluded, opts.delimiter],
  );
  const selectedCount = view.headers.length;

  const toggleColumn = (header) =>
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(header)) next.delete(header);
      else next.add(header);
      return next;
    });
  const selectAllColumns = () => setExcluded(new Set());
  const selectNoColumns = () => setExcluded(new Set(meta.headers));
  const showInputEditor = !hasOutput || !inputCollapsed;

  /* ---------- Toolbar Actions ---------- */

  /** Drop any previous conversion result and show the input editor again. */
  const resetOutput = () => {
    setCsvText("");
    setRows([]);
    setMeta(EMPTY_META);
    setWarnings([]);
    setExcluded(new Set());
    setInputCollapsed(false);
    setOutputStale(false);
    // A new document may have different arrays; go back to "first array"
    setOpts((o) => ({ ...o, rowsKey: undefined }));
  };

  const handleUpload = (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      setJsonText(e.target.result);
      resetOutput();
      setError("");
      setSuccess("");
    };
    reader.readAsText(file);
    event.target.value = "";
  };

  const handleLoadSample = () => {
    setJsonText(SAMPLE_JSON);
    resetOutput();
    setError("");
    setSuccess("Sample loaded — click Convert to generate CSV.");
  };

  const handleClear = () => {
    setJsonText("");
    resetOutput();
    setError("");
    setSuccess("");
  };

  /**
   * Convert the current input with the given options and show the result.
   * Takes the options explicitly so an option change can re-convert with the
   * new value in the same event (state updates are not visible until re-render).
   */
  const runConvert = (options = opts) => {
    try {
      const result = jsonTextToCsv(jsonText, {
        ...options,
        // An empty flatten separator would glue keys together; fall back to the default
        flattenSeparator: options.flattenSeparator || CSV_DEFAULTS.flattenSeparator,
      });
      setCsvText(result.csv);
      setRows(result.rows);
      setError("");
      setSuccess(
        result.rowCount > 0
          ? `Converted ${result.rowCount} row(s) from ${result.source}.`
          : "JSON parsed but no rows were found to convert.",
      );
      setWarnings(buildWarnings(result));
      setMeta({
        rowCount: result.rowCount,
        headers: result.headers,
        source: result.source,
        skipped: result.skipped,
        arrayProperties: result.arrayProperties,
      });
      setOutputStale(false);
      // Minimise the input only when there is a table to look at;
      // with no rows, keep the editor open so the user can fix the input.
      setInputCollapsed(result.rowCount > 0);
    } catch (err) {
      resetOutput();
      setError(err.message);
      setSuccess("");
    }
  };

  const handleConvert = () => runConvert();

  /** Change one option; re-convert right away if a result is already showing. */
  const updateOption = (key, value) => {
    const next = { ...opts, [key]: value };
    setOpts(next);
    if (hasOutput) runConvert(next);
  };

  /** Text options update on every keystroke but only re-convert on blur / Enter. */
  const commitTextOptions = () => {
    if (hasOutput) runConvert(opts);
  };

  const handleCopy = async () => {
    if (!csvText) return;
    if (selectedCount === 0) {
      setError("Select at least one column to copy.");
      return;
    }
    try {
      await navigator.clipboard.writeText(view.csv);
      setError("");
      setSuccess(
        excluded.size > 0
          ? `CSV copied to clipboard (${selectedCount} of ${meta.headers.length} columns).`
          : "CSV copied to clipboard.",
      );
    } catch {
      setError("Clipboard access denied.");
    }
  };

  /** Download button: ask for a file name first. */
  const handleDownload = () => {
    if (!csvText) {
      setError("Convert first before downloading.");
      return;
    }
    if (selectedCount === 0) {
      setError("Select at least one column to download.");
      return;
    }
    setSaveDialogOpen(true);
  };

  /** Save the CSV under the name chosen in the dialog. */
  const confirmDownload = (name) => {
    downloadText(includeBom ? withBom(view.csv) : view.csv, name, "text/csv;charset=utf-8");
    setFileName(name.replace(/\.csv$/i, ""));
    setSaveDialogOpen(false);
    setError("");
    setSuccess(
      excluded.size > 0
        ? `Downloaded ${name} (${selectedCount} of ${meta.headers.length} columns).`
        : `Downloaded ${name}.`,
    );
  };

  return (
    <div className="flex h-full w-full overflow-hidden">
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Toolbar */}
        <div className="flex items-center justify-between px-4 py-2 border-b border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-main)]">
          <div className="flex items-center gap-2">
            <input
              type="file"
              id="csv-file-upload"
              className="hidden"
              accept=".json,application/json"
              onChange={handleUpload}
            />
            <button
              className="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--bg-secondary)] border border-[var(--border-color)] hover:bg-[var(--bg-tertiary)] transition-all"
              onClick={() => document.getElementById("csv-file-upload").click()}
            >
              <Upload size={14} />
              <span>Upload</span>
            </button>
            <button
              className="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--bg-secondary)] border border-[var(--border-color)] hover:bg-[var(--bg-tertiary)] transition-all"
              onClick={handleLoadSample}
            >
              <FileText size={14} />
              <span>Sample</span>
            </button>
            <button
              className="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--accent)] text-white hover:bg-opacity-90 transition-all"
              onClick={handleConvert}
            >
              <CheckCircle size={14} />
              <span>Convert</span>
            </button>
            <button
              className="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--bg-secondary)] border border-[var(--border-color)] hover:bg-[var(--bg-tertiary)] transition-all"
              onClick={handleCopy}
            >
              <Copy size={14} />
              <span>Copy</span>
            </button>
            <button
              className="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--bg-secondary)] border border-[var(--border-color)] hover:bg-[var(--bg-tertiary)] transition-all"
              onClick={handleDownload}
            >
              <Download size={14} />
              <span>Download</span>
            </button>
            <button
              className="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--danger-muted)] text-[var(--danger)] hover:bg-[var(--danger-strong)] transition-all"
              onClick={handleClear}
            >
              <Trash2 size={14} />
              <span>Clear</span>
            </button>
          </div>
        </div>

        {/* Status / Error bar */}
        {(error || success) && (
          <div
            className={`px-4 py-2 text-xs border-b border-[var(--border-color)] ${
              error
                ? "bg-[var(--danger-soft)] text-[var(--danger)]"
                : "bg-[var(--success-soft)] text-[var(--success)]"
            }`}
          >
            {error || success}
          </div>
        )}
        {!error && warnings.length > 0 && (
          <ul className="px-4 py-2 text-xs border-b border-[var(--border-color)] bg-[var(--warning-soft)] text-[var(--warning)] space-y-0.5">
            {warnings.map((w) => (
              <li key={w}>⚠ {w}</li>
            ))}
          </ul>
        )}

        {/* Vertical panes: JSON input (top) + CSV output (bottom, after Convert) */}
        <div className="flex-1 flex flex-col overflow-hidden min-h-0">
          {/* Input pane */}
          <div
            className={`flex flex-col min-h-0 ${
              !hasOutput
                ? "flex-1"
                : showInputEditor
                  ? "flex-[2] border-b border-[var(--border-color)]"
                  : "flex-none border-b border-[var(--border-color)]"
            }`}
          >
            <div className="px-3 py-1.5 bg-[var(--bg-secondary)] border-b border-[var(--border-color)] flex items-center justify-between">
              {hasOutput ? (
                <button
                  onClick={() => setInputCollapsed((v) => !v)}
                  className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider opacity-60 hover:opacity-100 transition-opacity cursor-pointer"
                  title={inputCollapsed ? "Expand input" : "Minimise input"}
                >
                  {inputCollapsed ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
                  Input JSON
                </button>
              ) : (
                <span className="text-[10px] font-bold uppercase tracking-wider opacity-60">
                  Input JSON
                </span>
              )}
              {hasOutput && inputCollapsed && (
                <button
                  onClick={() => setInputCollapsed(false)}
                  className="text-[10px] opacity-50 hover:opacity-100 transition-opacity cursor-pointer"
                >
                  {jsonText.split("\n").length} lines · click to edit
                </button>
              )}
            </div>
            {/* Kept mounted while minimised so undo history and cursor survive */}
            <div className={`flex-1 min-h-0 ${showInputEditor ? "" : "hidden"}`}>
              <Editor
                beforeMount={defineMonacoThemes}
                height="100%"
                defaultLanguage="json"
                theme={monacoThemeFor(theme)}
                value={jsonText}
                onChange={(v) => {
                  setJsonText(v || "");
                  setError("");
                  setSuccess("");
                  if (hasOutput) setOutputStale(true);
                }}
                options={{
                  minimap: { enabled: false },
                  fontSize: 14,
                  wordWrap: "on",
                  automaticLayout: true,
                }}
              />
            </div>
          </div>

          {/* Output pane — appears once there is CSV to show */}
          {hasOutput && (
            <div className="flex-[3] flex flex-col min-h-0 min-w-0">
              <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider opacity-60 bg-[var(--bg-secondary)] border-b border-[var(--border-color)] flex items-center justify-between">
                <span>CSV Output</span>
                <span className="flex items-center gap-3 normal-case font-normal tracking-normal">
                  {outputStale && (
                    <span className="text-[var(--warning)] font-medium">
                      Input changed — click Convert to refresh
                    </span>
                  )}
                  <span className="opacity-50">
                    {meta.rowCount} rows ·{" "}
                    {excluded.size > 0
                      ? `${selectedCount} of ${meta.headers.length} columns`
                      : `${meta.headers.length} columns`}
                  </span>
                </span>
              </div>
              <div className="flex-1 min-h-0 min-w-0 overflow-auto">
                {selectedCount === 0 ? (
                  <p className="p-4 text-xs opacity-60">
                    No columns selected. Tick at least one under Columns in the right panel.
                  </p>
                ) : (
                  <CsvGrid headers={view.headers} rows={view.rows} />
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right context panel: options + metadata */}
      <aside
        className={`relative h-full border-l border-[var(--border-color)] bg-[var(--bg-secondary)] text-[var(--text-main)] flex flex-col transition-all duration-300 ${
          rightCollapsed ? "w-12" : "w-80"
        }`}
      >
        {/* Floating toggle button — mirrors left NavigationRail */}
        <button
          onClick={() => setRightCollapsed((v) => !v)}
          className="absolute -left-3 top-12 z-50 w-6 h-6 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-color)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-tertiary)] transition-all shadow-sm cursor-pointer"
          title={rightCollapsed ? "Expand panel" : "Collapse panel"}
        >
          {rightCollapsed ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
        </button>

        {rightCollapsed ? (
          // Collapsed view — just the icon hint
          <div className="flex flex-col items-center pt-16 gap-4 text-[var(--text-muted)]">
            <Table size={16} />
          </div>
        ) : (
          <div className="flex flex-col h-full overflow-y-auto">
        <div className="p-4 border-b border-[var(--border-color)]">
          <h3 className="text-xs font-bold uppercase tracking-wider opacity-60 mb-3 flex items-center gap-2">
            <Table size={12} /> Conversion Options
          </h3>

          {meta.arrayProperties.length > 1 && (
            <>
              <label htmlFor="csv-rows" className="block text-[11px] opacity-70 mb-1">Rows</label>
              <select
                id="csv-rows"
                value={opts.rowsKey ?? meta.arrayProperties[0]}
                onChange={(e) => updateOption("rowsKey", e.target.value)}
                className={`${FIELD_CLASS} mb-3`}
              >
                {meta.arrayProperties.map((k) => (
                  <option key={k} value={k}>
                    Array "{k}"
                  </option>
                ))}
                <option value={WHOLE_OBJECT}>Whole object as one row</option>
              </select>
            </>
          )}

          <label htmlFor="csv-delimiter" className="block text-[11px] opacity-70 mb-1">Delimiter</label>
          <select
            id="csv-delimiter"
            value={opts.delimiter}
            onChange={(e) => updateOption("delimiter", e.target.value)}
            className={`${FIELD_CLASS} mb-3`}
          >
            {DELIMITER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <div className="grid grid-cols-2 gap-2 mb-3">
            <div>
              <label htmlFor="csv-flatten-sep" className="block text-[11px] opacity-70 mb-1">
                Nested key separator
              </label>
              <input
                id="csv-flatten-sep"
                type="text"
                value={opts.flattenSeparator}
                placeholder={CSV_DEFAULTS.flattenSeparator}
                onChange={(e) => setOpts((o) => ({ ...o, flattenSeparator: e.target.value }))}
                onBlur={commitTextOptions}
                onKeyDown={(e) => e.key === "Enter" && commitTextOptions()}
                className={`${FIELD_CLASS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="csv-array-sep" className="block text-[11px] opacity-70 mb-1">
                List separator
              </label>
              <input
                id="csv-array-sep"
                type="text"
                value={opts.arraySeparator}
                onChange={(e) => setOpts((o) => ({ ...o, arraySeparator: e.target.value }))}
                onBlur={commitTextOptions}
                onKeyDown={(e) => e.key === "Enter" && commitTextOptions()}
                className={`${FIELD_CLASS} font-mono`}
              />
            </div>
          </div>

          <label className="flex items-start gap-2 text-xs cursor-pointer select-none mb-2">
            <input
              type="checkbox"
              checked={opts.protectFormulas}
              onChange={(e) => updateOption("protectFormulas", e.target.checked)}
              className="accent-[var(--accent)] mt-0.5"
            />
            <span>
              Protect against formulas
              <span className="block text-[10px] opacity-60">
                Adds ' before cells starting with = + - @ so Excel or Sheets won't run them.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2 text-xs cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeBom}
              onChange={(e) => setIncludeBom(e.target.checked)}
              className="accent-[var(--accent)] mt-0.5"
            />
            <span>
              Include UTF-8 BOM (helps Excel)
              <span className="block text-[10px] opacity-60">Applied to the downloaded file only.</span>
            </span>
          </label>
        </div>

        <div className="p-4 border-b border-[var(--border-color)]">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-bold uppercase tracking-wider opacity-60">
              Columns
              {meta.headers.length > 0 && (
                <span className="ml-1 normal-case font-normal tracking-normal">
                  ({selectedCount}/{meta.headers.length})
                </span>
              )}
            </h3>
            {meta.headers.length > 0 && (
              <span className="flex items-center gap-2 text-[11px]">
                <button
                  onClick={selectAllColumns}
                  disabled={excluded.size === 0}
                  className="text-[var(--accent)] hover:underline disabled:opacity-40 disabled:no-underline cursor-pointer disabled:cursor-default"
                >
                  All
                </button>
                <button
                  onClick={selectNoColumns}
                  disabled={selectedCount === 0}
                  className="text-[var(--accent)] hover:underline disabled:opacity-40 disabled:no-underline cursor-pointer disabled:cursor-default"
                >
                  None
                </button>
              </span>
            )}
          </div>
          {meta.headers.length === 0 ? (
            <p className="text-[11px] opacity-50 italic">No conversion yet.</p>
          ) : (
            <>
              <ul className="text-[11px] font-mono space-y-1 max-h-48 overflow-y-auto pr-1">
                {meta.headers.map((h) => {
                  const checked = !excluded.has(h);
                  return (
                    <li key={h}>
                      <label
                        className={`flex items-center gap-2 px-2 py-1 rounded bg-[var(--bg-primary)] border border-[var(--border-color)] cursor-pointer select-none ${
                          checked ? "" : "opacity-50"
                        }`}
                        title={h}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleColumn(h)}
                          className="accent-[var(--accent)] shrink-0"
                        />
                        <span className="truncate">{h}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              <p className="text-[10px] opacity-50 mt-2">
                Unchecked columns are left out of the preview, Copy and Download.
              </p>
            </>
          )}
        </div>

        <div className="p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider opacity-60 mb-3">Status</h3>
          <div className="p-3 rounded-md border bg-[var(--bg-primary)] border-[var(--border-color)]">
            <div className="flex justify-between text-[11px] mb-1">
              <span className="opacity-60">Source</span>
              <span className="font-medium">{meta.source || "—"}</span>
            </div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="opacity-60">Rows</span>
              <span className="font-medium">{meta.rowCount}</span>
            </div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="opacity-60">Columns</span>
              <span className="font-medium">
                {excluded.size > 0
                  ? `${selectedCount} of ${meta.headers.length}`
                  : meta.headers.length}
              </span>
            </div>
            <div className="flex justify-between text-[11px]">
              <span className="opacity-60">Skipped items</span>
              <span className="font-medium">{meta.skipped}</span>
            </div>
          </div>
          <p className="text-[10px] opacity-50 mt-3 leading-relaxed">
            Nested objects are flattened using the nested key separator
            (“{opts.flattenSeparator || CSV_DEFAULTS.flattenSeparator}”). Lists of plain
            values are joined with the list separator (“{opts.arraySeparator}”); lists
            that contain objects are kept as compact JSON.
          </p>
        </div>
          </div>
        )}
      </aside>

      {/* Save-as dialog for Download */}
      {saveDialogOpen && (
        <SaveFileDialog
          title="Download CSV"
          extension="csv"
          defaultName={fileName}
          onConfirm={confirmDownload}
          onCancel={() => setSaveDialogOpen(false)}
        />
      )}
    </div>
  );
}

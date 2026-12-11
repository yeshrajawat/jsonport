import React, { useRef } from "react";
import {
  Search,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  BarChart3,
  Wrench,
  Settings2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  X,
  EyeOff,
} from "lucide-react";

/** 1234 → "1.21 KB" */
function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function SectionTitle({ icon, children, right }) {
  const Icon = icon;
  return (
    <div className="flex items-center justify-between mb-2">
      <h3 className="text-xs font-bold uppercase tracking-wider opacity-60 flex items-center gap-1.5">
        <Icon size={12} /> {children}
      </h3>
      {right}
    </div>
  );
}

const MATCH_BADGE = { key: "key", value: "value", path: "path" };

/**
 * Right-hand panel of the Explore tool: search, problems, repairs,
 * statistics and formatting options. Collapses to a narrow icon rail.
 */
export default function ContextPanel({
  collapsed,
  onToggleCollapsed,
  analysis,
  checking,
  // search
  searchTerm,
  onSearchTermChange,
  searchResult,
  onResultClick,
  onCopyPath,
  // problems & repair
  onProblemClick,
  onRepair,
  repairs,
  onRepairClick,
  onDismissRepairs,
  // masked secrets
  masked,
  onMaskedClick,
  onDismissMasked,
  // options
  indent,
  onIndentChange,
  sortKeys,
  onSortKeysChange,
  remember,
  onRememberChange,
  extraSecretKeys,
  onExtraSecretKeysChange,
  // wording and layout for other document types (the XML page)
  docLabel = "JSON",
  searchPlaceholder = "Key, value or path (users[0].email)",
  statItems,
  sortLabel = "Sort keys when formatting",
  maskHelp = "Comma-separated. Mask secrets already covers passwords, tokens, API keys, private keys, client secrets and similar names in any spelling (accessToken, access_token…).",
  idPrefix = "explore",
  pathEndFirst = false, // long paths: cut the start, not the end (XML paths end in the useful part)
}) {
  const searchRef = useRef(null);
  const { status, errors, duplicates, stats } = analysis;
  const problemCount = errors.length + duplicates.length;

  /* ---------- Collapsed: icon rail ---------- */
  if (collapsed) {
    const railBtn =
      "relative w-8 h-8 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-tertiary)] cursor-pointer";
    return (
      <aside className="relative w-12 h-full border-l border-[var(--border-color)] bg-[var(--bg-secondary)] flex flex-col items-center gap-2 pt-14 transition-all duration-300">
        <ToggleButton collapsed onClick={onToggleCollapsed} />
        <button className={railBtn} title="Search" onClick={onToggleCollapsed}>
          <Search size={16} />
        </button>
        <button className={railBtn} title={status === "invalid" ? "Problems" : "Validation"} onClick={onToggleCollapsed}>
          {status === "invalid" ? (
            <XCircle size={16} className="text-[var(--danger)]" />
          ) : status === "valid" ? (
            <CheckCircle2 size={16} className="text-[var(--success)]" />
          ) : (
            <CheckCircle2 size={16} />
          )}
          {problemCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-red-600 text-white text-[9px] font-bold flex items-center justify-center">
              {problemCount > 99 ? "99+" : problemCount}
            </span>
          )}
        </button>
        <button className={railBtn} title="Statistics" onClick={onToggleCollapsed}>
          <BarChart3 size={16} />
        </button>
      </aside>
    );
  }

  /* ---------- Expanded ---------- */
  const canSearch = status === "valid";

  return (
    <aside className="relative w-80 h-full border-l border-[var(--border-color)] bg-[var(--bg-secondary)] text-[var(--text-main)] flex flex-col transition-all duration-300">
      <ToggleButton onClick={onToggleCollapsed} />
      <div className="flex-1 overflow-y-auto">
        {/* Search */}
        <div className="p-4 border-b border-[var(--border-color)]">
          <SectionTitle icon={Search}>Search {docLabel}</SectionTitle>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" size={14} />
            <input
              ref={searchRef}
              type="text"
              value={searchTerm}
              onChange={(e) => onSearchTermChange(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
          {searchTerm.trim() && !canSearch && (
            <p className="mt-2 text-[11px] opacity-60">Search works once the {docLabel} is valid.</p>
          )}
          {searchTerm.trim() && canSearch && (
            <>
              <p className="mt-2 text-[10px] opacity-60">
                {searchResult.total === 0
                  ? "No matches."
                  : searchResult.total > searchResult.matches.length
                    ? `Showing ${searchResult.matches.length} of ${searchResult.total.toLocaleString()} matches`
                    : `${searchResult.total} match${searchResult.total === 1 ? "" : "es"}`}
              </p>
              {searchResult.matches.length > 0 && (
                <ul className="mt-1 max-h-64 overflow-y-auto border border-[var(--border-color)] rounded-md bg-[var(--bg-primary)]">
                  {searchResult.matches.map((m) => (
                    <li
                      key={m.entry.path}
                      onClick={() => onResultClick(m)}
                      className="group p-2 text-[11px] border-b border-[var(--border-color)] last:border-b-0 hover:bg-[var(--bg-tertiary)] cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5">
                        <PathText path={m.entry.path} endFirst={pathEndFirst} />
                        <span className="text-[9px] uppercase tracking-wider opacity-50">{MATCH_BADGE[m.on]}</span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onCopyPath(m.entry.path);
                          }}
                          className="opacity-40 group-hover:opacity-100 hover:text-[var(--accent)] cursor-pointer"
                          title="Copy path"
                          aria-label="Copy path"
                        >
                          <Copy size={11} />
                        </button>
                      </div>
                      <div className="font-mono opacity-60 truncate mt-0.5">{m.entry.preview}</div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        {/* Validation / problems */}
        <div className="p-4 border-b border-[var(--border-color)]">
          <SectionTitle
            icon={status === "invalid" ? XCircle : CheckCircle2}
            right={checking && <Loader2 size={12} className="animate-spin opacity-50" aria-label="Checking" />}
          >
            Validation
          </SectionTitle>

          {status === "empty" && <p className="text-[11px] opacity-60">Paste, upload or drop a {docLabel} file.</p>}

          {status === "valid" && (
            <div className="p-3 rounded-md border flex items-start gap-2 bg-[var(--success-soft)] border-[var(--success-border)] text-[var(--success)]">
              <CheckCircle2 size={15} className="mt-0.5 flex-shrink-0" />
              <span className="text-xs font-semibold">Valid {docLabel}</span>
            </div>
          )}

          {status === "invalid" && (
            <>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-[var(--danger)]">
                  {errors.length} problem{errors.length === 1 ? "" : "s"}
                </span>
                {onRepair && <button
                  onClick={onRepair}
                  className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-[var(--accent)] text-white hover:opacity-90 cursor-pointer"
                >
                  <Wrench size={11} /> Repair JSON
                </button>}
              </div>
              <ul className="max-h-48 overflow-y-auto rounded-md border border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]">
                {errors.map((e, i) => (
                  <li
                    key={`${e.offset}-${i}`}
                    onClick={() => onProblemClick(e)}
                    className="px-2 py-1.5 text-[11px] border-b border-[var(--danger-border)] last:border-b-0 hover:bg-[var(--danger-muted)] cursor-pointer"
                  >
                    <span className="font-mono opacity-70 mr-1.5">
                      {e.line}:{e.column}
                    </span>
                    {e.message}
                  </li>
                ))}
              </ul>
            </>
          )}

          {duplicates.length > 0 && (
            <ul className="mt-2 max-h-32 overflow-y-auto rounded-md border border-[var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning)]">
              {duplicates.map((d) => (
                <li
                  key={d.offset}
                  onClick={() => onProblemClick(d)}
                  className="px-2 py-1.5 text-[11px] border-b border-[var(--warning-border)] last:border-b-0 hover:bg-[var(--warning-muted)] cursor-pointer"
                >
                  <AlertTriangle size={11} className="inline mr-1 -mt-0.5" />
                  <span className="font-mono opacity-70 mr-1.5">
                    {d.line}:{d.column}
                  </span>
                  Duplicate key <code className="font-mono">{d.path || d.key}</code>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Repairs */}
        {repairs && (
          <div className="p-4 border-b border-[var(--border-color)]">
            <SectionTitle
              icon={Wrench}
              right={
                <button onClick={onDismissRepairs} className="opacity-50 hover:opacity-100 cursor-pointer" aria-label="Dismiss repairs">
                  <X size={13} />
                </button>
              }
            >
              Repairs ({repairs.length})
            </SectionTitle>
            {repairs.length === 0 ? (
              <p className="text-[11px] opacity-60">Only whitespace changed.</p>
            ) : (
              <ul className="max-h-48 overflow-y-auto rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)]">
                {repairs.map((c, i) => (
                  <li
                    key={`${c.offset}-${i}`}
                    onClick={() => onRepairClick(c)}
                    className="px-2 py-1.5 text-[11px] border-b border-[var(--border-color)] last:border-b-0 hover:bg-[var(--bg-tertiary)] cursor-pointer"
                  >
                    <span className="font-mono opacity-60 mr-1.5">
                      {c.line}:{c.column}
                    </span>
                    {c.type === "added" && (
                      <>
                        Added <code className="font-mono">{c.text}</code>
                      </>
                    )}
                    {c.type === "removed" && (
                      <>
                        Removed <code className="font-mono">{c.text}</code>
                      </>
                    )}
                    {c.type === "replaced" && (
                      <>
                        Replaced <code className="font-mono">{c.before}</code> with{" "}
                        <code className="font-mono">{c.after}</code>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Masked secrets */}
        {masked && (
          <div className="p-4 border-b border-[var(--border-color)]">
            <SectionTitle
              icon={EyeOff}
              right={
                <button onClick={onDismissMasked} className="opacity-50 hover:opacity-100 cursor-pointer" aria-label="Dismiss masked values">
                  <X size={13} />
                </button>
              }
            >
              Masked ({masked.length})
            </SectionTitle>
            <ul className="max-h-48 overflow-y-auto rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)]">
              {masked.map((m) => (
                <li
                  key={m.offset}
                  onClick={() => onMaskedClick(m)}
                  className="flex px-2 py-1.5 text-[11px] border-b border-[var(--border-color)] last:border-b-0 hover:bg-[var(--bg-tertiary)] cursor-pointer"
                >
                  <span className="font-mono opacity-60 mr-1.5 flex-shrink-0">
                    {m.line}:{m.column}
                  </span>
                  <PathText path={m.path} endFirst={pathEndFirst} />
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Statistics */}
        <div className="p-4 border-b border-[var(--border-color)]">
          <SectionTitle icon={BarChart3}>Statistics</SectionTitle>
          <div className="grid grid-cols-2 gap-2">
            {(statItems ?? [
              ["Size", stats ? formatBytes(stats.bytes) : "—"],
              ["Lines", stats ? stats.lines.toLocaleString() : "—"],
              ["Objects", stats ? stats.objects.toLocaleString() : "—"],
              ["Arrays", stats ? stats.arrays.toLocaleString() : "—"],
              ["Keys", stats ? stats.keys.toLocaleString() : "—"],
              ["Depth", stats ? stats.depth : "—"],
            ]).map(([label, value]) => (
              <div key={label} className="p-2 rounded-md bg-[var(--bg-primary)] border border-[var(--border-color)]">
                <div className="text-[10px] opacity-60 mb-0.5">{label}</div>
                <div className="text-sm font-semibold">{value}</div>
              </div>
            ))}
          </div>
          {status === "invalid" && <p className="text-[10px] opacity-50 mt-2">Statistics appear once the {docLabel} is valid.</p>}
        </div>

        {/* Options */}
        <div className="p-4">
          <SectionTitle icon={Settings2}>Options</SectionTitle>
          <label htmlFor={`${idPrefix}-indent`} className="block text-[11px] opacity-70 mb-1">
            Format indent
          </label>
          <select
            id={`${idPrefix}-indent`}
            value={indent}
            onChange={(e) => onIndentChange(e.target.value === "\t" ? "\t" : Number(e.target.value))}
            className="w-full mb-3 px-2 py-1.5 text-xs rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          >
            <option value={2}>2 spaces</option>
            <option value={4}>4 spaces</option>
            <option value={"\t"}>Tab</option>
          </select>
          <label className="flex items-center gap-2 text-xs cursor-pointer select-none mb-2">
            <input
              type="checkbox"
              checked={sortKeys}
              onChange={(e) => onSortKeysChange(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            {sortLabel}
          </label>
          <label className="flex items-start gap-2 text-xs cursor-pointer select-none">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => onRememberChange(e.target.checked)}
              className="accent-[var(--accent)] mt-0.5"
            />
            <span>
              Keep my {docLabel} while I use other tools
              <span className="block text-[10px] opacity-60">
                Stored only in this browser tab and cleared when you close it.
              </span>
            </span>
          </label>
          <label htmlFor={`${idPrefix}-extra-secret-keys`} className="block text-[11px] opacity-70 mt-3 mb-1">
            Extra keys to mask
          </label>
          <input
            id={`${idPrefix}-extra-secret-keys`}
            type="text"
            value={extraSecretKeys}
            onChange={(e) => onExtraSecretKeysChange(e.target.value)}
            placeholder="e.g. tenantKey, merchant_pin"
            className="w-full px-2 py-1.5 text-xs font-mono rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
          <p className="text-[10px] opacity-60 mt-1">{maskHelp}</p>
        </div>
      </div>
    </aside>
  );
}

/** A path in one line; with `endFirst`, a long path loses its start ("…/order/item[2]/@sku"). */
function PathText({ path, endFirst }) {
  return endFirst ? (
    <code className="font-mono truncate flex-1 text-left" dir="rtl" title={path}>
      <bdi dir="ltr">{path}</bdi>
    </code>
  ) : (
    <code className="font-mono truncate flex-1" title={path}>
      {path}
    </code>
  );
}

function ToggleButton({ collapsed = false, onClick }) {
  return (
    <button
      onClick={onClick}
      className="absolute -left-3 top-12 z-50 w-6 h-6 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-color)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-tertiary)] transition-all shadow-sm cursor-pointer"
      title={collapsed ? "Expand panel" : "Collapse panel"}
      aria-label={collapsed ? "Expand panel" : "Collapse panel"}
    >
      {collapsed ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
    </button>
  );
}

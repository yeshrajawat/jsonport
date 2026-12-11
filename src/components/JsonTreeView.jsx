import React, { useMemo, useState } from "react";
import { List } from "react-window";
import { ChevronRight, ChevronDown, Copy, Code2 } from "lucide-react";
import { flattenTree, containerPaths } from "../utils/jsonTools";
import { flattenXmlTree, xmlContainerPaths } from "../utils/xmlTools";

const ROW_HEIGHT = 26;

const VALUE_COLORS = {
  string: "var(--json-string)",
  number: "var(--json-number)",
  boolean: "var(--json-literal)",
  null: "var(--json-literal)",
};

/** Label and value of a JSON row. */
function JsonRowLabel({ row }) {
  const isContainer = row.kind === "object" || row.kind === "array";
  return (
    <>
      {row.depth === 0 ? (
        <span className="text-[var(--text-muted)]">root</span>
      ) : row.key !== undefined ? (
        <span style={{ color: "var(--json-key)" }}>{JSON.stringify(row.key)}</span>
      ) : (
        <span className="text-[var(--text-muted)]">{row.index}</span>
      )}
      <span className="text-[var(--text-muted)] mr-1">:</span>
      {isContainer ? (
        <span className="text-[var(--text-muted)]">
          {row.kind === "object" ? `{ ${row.count} ${row.count === 1 ? "key" : "keys"} }` : `[ ${row.count} ${row.count === 1 ? "item" : "items"} ]`}
        </span>
      ) : (
        <span className="truncate" style={{ color: VALUE_COLORS[row.kind] }}>
          {row.preview}
        </span>
      )}
    </>
  );
}

/** Label and value of an XML row: <element>, @attribute, text, CDATA, comment or PI. */
function XmlRowLabel({ row }) {
  const muted = "text-[var(--text-muted)]";
  switch (row.kind) {
    case "element":
      return (
        <>
          <span style={{ color: "var(--json-key)" }}>&lt;{row.name}&gt;</span>
          {row.summary ? (
            <span className={`${muted} ml-1`}>{row.summary}</span>
          ) : (
            <span className="truncate ml-1" style={{ color: "var(--json-string)" }}>
              {row.preview}
            </span>
          )}
        </>
      );
    case "attribute":
      return (
        <>
          <span style={{ color: "var(--json-number)" }}>@{row.name}</span>
          <span className={`${muted} mx-1`}>=</span>
          <span className="truncate" style={{ color: "var(--json-string)" }}>
            &quot;{row.preview}&quot;
          </span>
        </>
      );
    case "text":
    case "cdata":
      return (
        <>
          <span className={`${muted} mr-1`}>{row.kind === "cdata" ? "CDATA" : "text"}</span>
          <span className="truncate" style={{ color: "var(--json-string)" }}>
            {row.preview}
          </span>
        </>
      );
    default:
      return <span className={`truncate italic ${muted}`}>{row.preview}</span>;
  }
}

/** One visible row of the tree. Receives react-window's `index`/`style` plus our rowProps. */
function TreeRow({ index, style, ariaAttributes, rows, selectedPath, onToggle, onSelect, rowLabel }) {
  const RowLabel = rowLabel;
  const row = rows[index];
  const selected = row.path === selectedPath;

  return (
    <div
      {...ariaAttributes}
      style={style}
      onClick={() => onSelect(row)}
      onDoubleClick={() => row.expandable && onToggle(row)}
      className={`flex items-center gap-1 pr-3 font-mono text-[13px] cursor-pointer select-none whitespace-nowrap ${
        selected ? "bg-[var(--bg-tertiary)]" : "hover:bg-[var(--bg-secondary)]"
      }`}
    >
      <span style={{ width: row.depth * 16 + 4 }} className="flex-shrink-0" />
      {row.expandable ? (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onToggle(row);
          }}
          className="w-4 h-4 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
          aria-label={row.expanded ? "Collapse" : "Expand"}
        >
          {row.expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </button>
      ) : (
        <span className="w-4 flex-shrink-0" />
      )}
      <RowLabel row={row} />
    </div>
  );
}

/**
 * Collapsible, virtualised tree of a valid JSON or XML document.
 *
 * Props:
 *  - text, tree:   source text and its tree (from analyzeJson, or analyzeXml with format="xml")
 *  - format:       "json" (default) or "xml"
 *  - onShowInCode(row): switch to the code view and select this node
 *  - onCopyPath(path)
 */
export default function JsonTreeView({ text, tree, format = "json", onShowInCode, onCopyPath }) {
  const xml = format === "xml";
  const openTo = (level) => (xml ? xmlContainerPaths(text, tree, level) : containerPaths(tree, level));
  // Open paths; kept across edits because ids are paths, not node objects
  const [expanded, setExpanded] = useState(() => openTo(1));
  const [selectedPath, setSelectedPath] = useState(null);

  const rows = useMemo(
    () => (xml ? flattenXmlTree(text, tree, expanded) : flattenTree(text, tree, expanded)),
    [xml, text, tree, expanded],
  );
  const selectedRow = rows.find((r) => r.path === selectedPath) ?? null;

  const toggle = (row) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(row.path)) next.delete(row.path);
      else next.add(row.path);
      return next;
    });
  };

  const expandTo = (level) => setExpanded(openTo(level));

  const rowProps = useMemo(
    () => ({
      rows,
      selectedPath,
      onToggle: toggle,
      onSelect: (row) => setSelectedPath(row.path),
      rowLabel: xml ? XmlRowLabel : JsonRowLabel,
    }),
    [rows, selectedPath, xml],
  );

  const btn =
    "px-2 py-1 rounded-md text-[11px] font-medium border border-[var(--border-color)] bg-[var(--bg-primary)] hover:bg-[var(--bg-tertiary)] cursor-pointer";

  return (
    <div className="h-full flex flex-col bg-[var(--bg-primary)] text-[var(--text-main)]">
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-[var(--border-color)] bg-[var(--bg-secondary)]">
        <button className={btn} onClick={() => expandTo(Infinity)}>
          Expand all
        </button>
        <button className={btn} onClick={() => setExpanded(new Set())}>
          Collapse all
        </button>
        <span className="text-[11px] opacity-60 ml-2">Level:</span>
        {[1, 2, 3].map((l) => (
          <button key={l} className={btn} onClick={() => expandTo(l)}>
            {l}
          </button>
        ))}
        <span className="ml-auto text-[11px] opacity-50">{rows.length.toLocaleString()} rows shown</span>
      </div>

      <div className="flex-1 min-h-0">
        <List
          rowComponent={TreeRow}
          rowCount={rows.length}
          rowHeight={ROW_HEIGHT}
          rowProps={rowProps}
          overscanCount={20}
          style={{ height: "100%" }}
        />
      </div>

      {selectedRow && (
        <div className="flex items-center gap-2 px-3 py-1.5 border-t border-[var(--border-color)] bg-[var(--bg-secondary)] text-[11px]">
          <span className="opacity-60">Path</span>
          <code className="font-mono truncate flex-1" title={selectedRow.path}>
            {selectedRow.path || "(root)"}
          </code>
          <button className={`${btn} flex items-center gap-1`} onClick={() => onCopyPath(selectedRow.path)}>
            <Copy size={11} /> Copy path
          </button>
          <button className={`${btn} flex items-center gap-1`} onClick={() => onShowInCode(selectedRow)}>
            <Code2 size={11} /> Show in code
          </button>
        </div>
      )}
    </div>
  );
}

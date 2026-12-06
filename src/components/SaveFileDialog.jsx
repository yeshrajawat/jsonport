import React, { useState } from "react";
import { Download } from "lucide-react";
import { toFileName } from "../utils/fileName";

/**
 * Modal that asks for a file name before downloading.
 *
 * Props:
 *  - title:        dialog heading, e.g. "Download CSV"
 *  - extension:    "csv", "json", … (added automatically)
 *  - defaultName:  initial name without extension
 *  - onConfirm(fileName): called with the full, sanitised name
 *  - onCancel()
 *
 * Mount it only while open; it keeps the typed name in its own state.
 */
export default function SaveFileDialog({ title, extension, defaultName = "data", onConfirm, onCancel }) {
  const [name, setName] = useState(defaultName);
  const fileName = toFileName(name, extension);

  const submit = (e) => {
    e.preventDefault();
    if (fileName) onConfirm(fileName);
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
      }}
    >
      <form
        onSubmit={submit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-file-title"
        className="w-96 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-main)] shadow-xl p-5"
      >
        <h2 id="save-file-title" className="text-sm font-semibold mb-3">
          {title}
        </h2>
        <label htmlFor="save-file-name" className="block text-[11px] opacity-70 mb-1">
          File name
        </label>
        <div className="flex items-center rounded-md border border-[var(--border-color)] bg-[var(--bg-secondary)] focus-within:ring-2 focus-within:ring-[var(--accent)]">
          <input
            id="save-file-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onFocus={(e) => e.target.select()}
            autoFocus
            spellCheck={false}
            className="flex-1 min-w-0 px-3 py-2 text-xs bg-transparent outline-none"
          />
          <span className="pr-3 text-xs opacity-50">.{extension}</span>
        </div>
        <p className="text-[10px] opacity-50 mt-1 h-4">
          {fileName ? `Saves as ${fileName}` : "Enter a file name."}
        </p>
        <div className="flex justify-end gap-2 mt-4">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--bg-secondary)] border border-[var(--border-color)] hover:bg-[var(--bg-tertiary)] transition-all cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!fileName}
            className="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--accent)] text-white hover:bg-opacity-90 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Download size={14} />
            Download
          </button>
        </div>
      </form>
    </div>
  );
}

/**
 * Turn whatever the user typed into a safe file name with the given extension.
 * Replaces characters that are invalid in file names on common OSes and makes
 * sure the name ends in exactly one `.ext`. Returns "" if nothing usable is left.
 *
 * toFileName("report", "csv")     -> "report.csv"
 * toFileName("a/b.JSON", "json")  -> "a_b.json"
 */
export function toFileName(raw, ext) {
  const suffix = new RegExp(`\\.${ext}$`, "i");
  const base = (raw || "")
    .trim()
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(suffix, "")
    .trim();
  return base ? `${base}.${ext}` : "";
}

/** Save text as a file through a temporary download link. */
export function downloadText(content, fileName, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

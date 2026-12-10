/**
 * A name and colour the user gives one browser tab, so several JSONPort tabs
 * can be told apart. Kept in sessionStorage: it belongs to this tab only and
 * survives a refresh (localStorage would be shared by every tab).
 */

export const TAB_IDENTITY_KEY = "jsonport-tab";
export const DEFAULT_TITLE = "JSONPort — Fast JSON Explorer";
export const DEFAULT_FAVICON = "/jsonport.svg";
export const MAX_NAME_LENGTH = 60;

/** Colours to pick from: distinct from each other and readable with white text. */
export const TAB_COLORS = [
  { id: "red", label: "Red", value: "#dc2626" },
  { id: "orange", label: "Orange", value: "#ea580c" },
  { id: "amber", label: "Amber", value: "#ca8a04" },
  { id: "green", label: "Green", value: "#16a34a" },
  { id: "teal", label: "Teal", value: "#0d9488" },
  { id: "blue", label: "Blue", value: "#2563eb" },
  { id: "violet", label: "Violet", value: "#7c3aed" },
  { id: "pink", label: "Pink", value: "#db2777" },
];

const EMPTY = { name: "", color: null };

/** Hex value for a colour id, or null when there is none. */
export const colorValue = (id) => TAB_COLORS.find((c) => c.id === id)?.value ?? null;

/** Trimmed, length-limited name. */
export function cleanName(name) {
  return String(name ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME_LENGTH);
}

/** Read the saved identity; anything missing or broken gives an empty one. */
export function loadTabIdentity(storage) {
  try {
    const raw = storage?.getItem(TAB_IDENTITY_KEY);
    if (!raw) return { ...EMPTY };
    const data = JSON.parse(raw);
    return {
      name: cleanName(data?.name),
      color: colorValue(data?.color) ? data.color : null,
    };
  } catch {
    return { ...EMPTY };
  }
}

/** Save the identity, or remove it when it is empty. */
export function saveTabIdentity(storage, { name, color }) {
  try {
    const clean = cleanName(name);
    if (!clean && !color) storage?.removeItem(TAB_IDENTITY_KEY);
    else storage?.setItem(TAB_IDENTITY_KEY, JSON.stringify({ name: clean, color: color || null }));
  } catch {
    // Storage can be blocked (private mode, sandboxed frames): the name still applies until reload.
  }
}

/** Browser tab title: the name first, so it stays visible when tabs are narrow. */
export function titleFor(name) {
  const clean = cleanName(name);
  return clean ? `${clean} — JSONPort` : DEFAULT_TITLE;
}

const escapeXml = (s) =>
  s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[ch]);

/**
 * Favicon for the tab: a rounded square in the chosen colour showing the
 * first letter of the name (or the anchor when unnamed). Returns null when no
 * colour is chosen, meaning "use the normal icon".
 */
export function faviconSvg({ name, color }) {
  const fill = colorValue(color);
  if (!fill) return null;
  const first = Array.from(cleanName(name))[0];
  const mark = first
    ? `<text x="50" y="52" text-anchor="middle" dominant-baseline="central" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="68" font-weight="700" fill="#ffffff">${escapeXml(first.toUpperCase())}</text>`
    : `<text x="50" y="54" text-anchor="middle" dominant-baseline="central" font-size="62">⚓</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="${fill}"/>${mark}</svg>`;
}

/** href for the favicon <link>. */
export function faviconHref(identity) {
  const svg = faviconSvg(identity);
  return svg ? `data:image/svg+xml,${encodeURIComponent(svg)}` : DEFAULT_FAVICON;
}

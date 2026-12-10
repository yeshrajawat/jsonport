import React, { useEffect, useRef, useState } from "react";
import { Pencil, Tag, X, Check } from "lucide-react";
import {
  TAB_COLORS,
  MAX_NAME_LENGTH,
  cleanName,
  colorValue,
  loadTabIdentity,
  saveTabIdentity,
  titleFor,
  faviconHref,
} from "../utils/tabIdentity";

const storage = () => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

/** Name and colour for this browser tab; applies them to the title and favicon. */
function useTabIdentity() {
  const [identity, setIdentity] = useState(() => loadTabIdentity(storage()));

  useEffect(() => {
    saveTabIdentity(storage(), identity);
    document.title = titleFor(identity.name);
    let link = document.querySelector('link[rel="icon"]');
    if (!link) {
      link = document.createElement("link");
      link.rel = "icon";
      document.head.appendChild(link);
    }
    link.type = "image/svg+xml";
    link.href = faviconHref(identity);
  }, [identity]);

  return [identity, setIdentity];
}

/**
 * Header control: "Name this tab". Opens a small panel to type a name and
 * pick a colour. The name goes in the browser tab title, the colour in the
 * favicon and a strip along the top of the page.
 */
export default function TabIdentity() {
  const [identity, setIdentity] = useTabIdentity();
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const inputRef = useRef(null);
  const color = colorValue(identity.color);
  const name = cleanName(identity.name);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    inputRef.current?.select();
    const onDown = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    setIdentity((cur) => ({ ...cur, name: cleanName(cur.name) }));
  };

  return (
    <div ref={boxRef} className="relative">
      {color && (
        <div aria-hidden className="fixed top-0 inset-x-0 h-[3px] z-50 pointer-events-none" style={{ background: color }} />
      )}

      <button
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Name this browser tab and give it a colour, to tell JSONPort tabs apart"
        className={`group flex items-center gap-1.5 max-w-[16rem] px-2 py-1 text-xs rounded-md border transition-colors cursor-pointer ${
          name || color
            ? "border-[var(--border-color)] bg-[var(--bg-secondary)] text-[var(--text-main)] hover:bg-[var(--bg-tertiary)]"
            : "border-dashed border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
        }`}
      >
        {color ? (
          <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: color }} />
        ) : (
          <Tag size={12} className="flex-shrink-0" />
        )}
        <span className="truncate font-medium">{name || "Name this tab"}</span>
        <Pencil size={11} className="flex-shrink-0 opacity-50 group-hover:opacity-100" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Name this tab"
          className="absolute left-0 top-full mt-2 z-50 w-80 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] shadow-lg p-3 space-y-3"
          onKeyDown={(e) => {
            if (e.key === "Escape" || (e.key === "Enter" && e.target.tagName === "INPUT")) {
              e.preventDefault();
              close();
            }
          }}
        >
          <div className="space-y-1">
            <label htmlFor="tab-identity-name" className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Tab name
            </label>
            <input
              id="tab-identity-name"
              ref={inputRef}
              value={identity.name}
              maxLength={MAX_NAME_LENGTH}
              placeholder="e.g. prod response"
              onChange={(e) => setIdentity((cur) => ({ ...cur, name: e.target.value }))}
              className="w-full px-2 py-1.5 text-sm rounded-md border border-[var(--border-color)] bg-[var(--bg-secondary)] text-[var(--text-main)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="space-y-1">
            <div id="tab-identity-color" className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Colour
            </div>
            <div role="radiogroup" aria-labelledby="tab-identity-color" className="flex flex-wrap items-center gap-1.5">
              <button
                role="radio"
                aria-checked={!identity.color}
                aria-label="No colour"
                title="No colour"
                onClick={() => setIdentity((cur) => ({ ...cur, color: null }))}
                className={`w-6 h-6 rounded-full border border-[var(--border-color)] flex items-center justify-center text-[var(--text-muted)] cursor-pointer ${
                  !identity.color ? "ring-2 ring-offset-1 ring-[var(--text-main)] ring-offset-[var(--bg-primary)]" : ""
                }`}
              >
                <X size={12} />
              </button>
              {TAB_COLORS.map((c) => {
                const active = identity.color === c.id;
                return (
                  <button
                    key={c.id}
                    role="radio"
                    aria-checked={active}
                    aria-label={c.label}
                    title={c.label}
                    onClick={() => setIdentity((cur) => ({ ...cur, color: c.id }))}
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-white cursor-pointer ${
                      active ? "ring-2 ring-offset-1 ring-[var(--text-main)] ring-offset-[var(--bg-primary)]" : ""
                    }`}
                    style={{ background: c.value }}
                  >
                    {active && <Check size={12} strokeWidth={3} />}
                  </button>
                );
              })}
            </div>
          </div>

          <p className="text-[11px] leading-snug text-[var(--text-muted)]">
            Shown in the browser tab title and icon. Applies to this tab only and is kept when you refresh.
          </p>

          <div className="flex justify-between">
            <button
              onClick={() => setIdentity({ name: "", color: null })}
              disabled={!identity.name && !identity.color}
              className="px-2 py-1 text-xs rounded-md text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Reset
            </button>
            <button
              onClick={close}
              className="px-3 py-1 text-xs rounded-md bg-[var(--accent)] text-white font-medium hover:opacity-90 cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

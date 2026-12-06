/**
 * Small UI building blocks shared by the encode/decode tools
 * (Base64 today; URL and String ⇄ JSON can move over to them).
 */
import React, { useRef, useState } from "react";
import { Copy, ClipboardPaste, Check, AlertTriangle, CheckCircle2, Info } from "lucide-react";

export function Card({ children, className = "" }) {
  return (
    <div className={`rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4 ${className}`}>
      {children}
    </div>
  );
}

export function Tabs({ tabs, value, onChange, className = "" }) {
  return (
    <div role="tablist" className={`flex gap-1 border-b border-[var(--border-color)] -mx-4 px-4 mb-4 ${className}`}>
      {tabs.map((t) => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.id)}
            className={`relative px-3 py-2 text-sm font-medium transition-colors cursor-pointer ${
              active ? "text-[var(--accent)]" : "text-[var(--text-muted)] hover:text-[var(--text-main)]"
            }`}
          >
            {t.label}
            {active && <span className="absolute left-0 right-0 -bottom-px h-0.5 bg-[var(--accent)]" />}
          </button>
        );
      })}
    </div>
  );
}

export const smallButtonClass =
  "flex items-center gap-1 px-2 py-1 text-[10px] rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] hover:bg-[var(--bg-tertiary)] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";

/** Shows a short result ("Copied", "Blocked") on a button for a moment. */
function useFeedback() {
  const [state, setState] = useState(null);
  const timer = useRef(null);
  const show = (value) => {
    clearTimeout(timer.current);
    setState(value);
    timer.current = setTimeout(() => setState(null), 1500);
  };
  return [state, show];
}

/** Copies `getValue()` and says whether it worked. */
export function CopyButton({ getValue, label = "Copy", className = smallButtonClass }) {
  const [state, show] = useFeedback();
  const handle = async () => {
    const v = getValue();
    if (!v) return;
    try {
      await navigator.clipboard.writeText(v);
      show("ok");
    } catch {
      show("blocked");
    }
  };
  return (
    <button
      onClick={handle}
      className={className}
      title={state === "blocked" ? "The browser blocked clipboard access" : label}
    >
      {state === "ok" ? <Check size={11} /> : state === "blocked" ? <AlertTriangle size={11} /> : <Copy size={11} />}
      {state === "ok" ? "Copied" : state === "blocked" ? "Blocked" : label}
    </button>
  );
}

/** Reads the clipboard into `onPaste`; says so when the browser refuses. */
export function PasteButton({ onPaste }) {
  const [state, show] = useFeedback();
  const handle = async () => {
    try {
      onPaste((await navigator.clipboard.readText()) || "");
    } catch {
      show("blocked");
    }
  };
  return (
    <button
      onClick={handle}
      className={smallButtonClass}
      title={state === "blocked" ? "The browser blocked clipboard access. Paste with Ctrl/⌘+V instead." : "Paste from clipboard"}
    >
      {state === "blocked" ? <AlertTriangle size={11} /> : <ClipboardPaste size={11} />}
      {state === "blocked" ? "Blocked: use ⌘/Ctrl+V" : "Paste"}
    </button>
  );
}

/** Coloured message box. kind: "error" | "success" | "info" */
export function Note({ kind = "info", title, children }) {
  const look = {
    error: { cls: "text-[var(--danger)] bg-[var(--danger-soft)] border-[var(--danger-border)]", Icon: AlertTriangle },
    success: { cls: "text-[var(--success)] bg-[var(--success-soft)] border-[var(--success-border)]", Icon: CheckCircle2 },
    info: { cls: "text-[var(--text-main)] bg-[var(--bg-primary)] border-[var(--border-color)]", Icon: Info },
  }[kind];
  const Icon = look.Icon;
  return (
    <div className={`flex items-start gap-2 text-xs border rounded-md px-3 py-2 ${look.cls}`}>
      <Icon size={14} className="mt-0.5 flex-shrink-0" />
      <div className="min-w-0">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className={title ? "opacity-80" : ""}>{children}</div>}
      </div>
    </div>
  );
}

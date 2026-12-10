import React from "react";
import { Link } from "react-router-dom";
import { Sun, Moon, Monitor } from "lucide-react";
import { useTheme } from "../context/theme";
import TabIdentity from "./TabIdentity";

const CHOICES = [
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
  { id: "system", label: "System", icon: Monitor, title: "Follow your device's setting" },
];

/** Light / Dark / System switch. */
function ThemeSwitch() {
  const { preference, setPreference } = useTheme();
  return (
    <div role="radiogroup" aria-label="Theme" className="flex items-center rounded-full border border-[var(--border-color)] p-0.5 bg-[var(--bg-secondary)]">
      {CHOICES.map((c) => {
        const Icon = c.icon;
        const active = preference === c.id;
        return (
          <button
            key={c.id}
            role="radio"
            aria-checked={active}
            aria-label={`${c.label} theme`}
            title={c.title ?? `${c.label} theme`}
            onClick={() => setPreference(c.id)}
            className={`w-7 h-6 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              active ? "bg-[var(--accent)] text-white" : "text-[var(--text-muted)] hover:text-[var(--text-main)]"
            }`}
          >
            <Icon size={13} />
          </button>
        );
      })}
    </div>
  );
}

/**
 * GlobalHeader provides branding, top-level links and the theme switch.
 */
export default function GlobalHeader() {
  return (
    <header className="h-12 flex items-center justify-between px-4 border-b border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-main)] transition-colors duration-200">
      <div className="flex items-center gap-4">
        <Link to="/" className="text-lg font-bold tracking-tight">
          ⚓ JSONPort
        </Link>
        <span className="text-xs opacity-60 font-medium hidden lg:block">
          The Fastest JSON Viewer, Validator & Transformer
        </span>
        <TabIdentity />
      </div>

      <nav className="flex items-center gap-6 text-sm font-medium">
        <Link to="/docs" className="opacity-80 hover:opacity-100 hover:text-[var(--accent)] transition-colors">
          Docs
        </Link>
        <Link to="/changelog" className="opacity-80 hover:opacity-100 hover:text-[var(--accent)] transition-colors">
          Changelog
        </Link>
        <ThemeSwitch />
      </nav>
    </header>
  );
}

import React, { useEffect, useState } from "react";
import { DARK_THEMES, THEME_STORAGE_KEY, ThemeContext } from "./theme";

const systemDark = () => window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;

function readPreference() {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) || "system";
  } catch {
    return "system";
  }
}

/**
 * Holds the user's theme choice ("light", "dark", "system" or one of the
 * extra themes in index.css), saves it, and applies it as <html data-theme>.
 * index.html applies the saved theme before React starts, so there's no flash.
 */
export function ThemeProvider({ children }) {
  const [preference, setPreference] = useState(readPreference);
  const [osDark, setOsDark] = useState(systemDark);

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const onChange = (e) => setOsDark(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const theme = preference === "system" ? (osDark ? "dark" : "light") : preference;

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, preference);
    } catch {
      /* storage unavailable */
    }
  }, [theme, preference]);

  return (
    <ThemeContext.Provider value={{ theme, preference, setPreference, isDark: DARK_THEMES.has(theme) }}>
      {children}
    </ThemeContext.Provider>
  );
}

/**
 * Theme state shared by ThemeProvider (ThemeContext.jsx) and the components
 * that read it. Kept out of the provider's file so Fast Refresh keeps working.
 */
import { createContext, useContext } from "react";

export const THEME_STORAGE_KEY = "jsonport-theme";

/** Themes with a dark background: Monaco uses vs-dark and colours switch. */
export const DARK_THEMES = new Set(["dark", "forest", "aurora"]);

/** What the user can pick in the header. "system" follows the OS setting. */
export const THEME_CHOICES = ["light", "dark", "system"];

export const ThemeContext = createContext({
  theme: "light", // the theme in effect
  preference: "system", // what the user picked
  setPreference: () => {},
  isDark: false,
});

export const useTheme = () => useContext(ThemeContext);

/** Monaco editor theme for the current app theme. */
export const monacoThemeFor = (theme) => (DARK_THEMES.has(theme) ? "jsonport-dark" : "vs");

/**
 * Register JSONPort's editor themes with Monaco. Pass as `beforeMount` to
 * every <Editor>/<DiffEditor>; defining a theme twice is harmless.
 * The dark theme is vs-dark with the app's dark background (index.css), so
 * the editor doesn't sit as a charcoal block on a navy page.
 */
export function defineMonacoThemes(monaco) {
  monaco.editor.defineTheme("jsonport-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#0f172a",
      "editorGutter.background": "#0f172a",
      "editor.lineHighlightBackground": "#1e293b99",
      "editor.lineHighlightBorder": "#00000000",
      "editorLineNumber.foreground": "#475569",
      "editorLineNumber.activeForeground": "#cbd5e1",
      "editor.selectionBackground": "#334155",
      "editor.inactiveSelectionBackground": "#33415580",
      "editorWidget.background": "#1e293b",
      "editorWidget.border": "#334155",
      "editorIndentGuide.background1": "#1e293b",
      "scrollbarSlider.background": "#47556966",
      "scrollbarSlider.hoverBackground": "#475569aa",
    },
  });
}

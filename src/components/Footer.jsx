import React from "react";
import { useLocation } from "react-router-dom";
import { version } from "../../package.json";

// Edit these to change what the footer shows.
const AUTHOR = "Yesh Rajawat";
const REPO_URL = "https://github.com/yeshrajawat/jsonport";

/** GitHub mark (lucide no longer ships brand icons). */
function GitHubMark({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

// Pages whose footer shows the author and version; elsewhere only the GitHub icon.
const FULL_FOOTER_PATHS = new Set(["/docs", "/changelog"]);

/**
 * Footer across the bottom of the app. On Docs and Changelog: author,
 * source link and version. On the tools: just a GitHub icon link.
 */
export default function Footer() {
  const { pathname } = useLocation();
  const full = FULL_FOOTER_PATHS.has(pathname);

  return (
    <footer className="h-8 flex-shrink-0 flex items-center justify-between gap-4 px-4 border-t border-[var(--border-color)] bg-[var(--bg-secondary)] text-[11px] text-[var(--text-muted)]">
      {full ? (
        <span>
          Made by <span className="font-semibold text-[var(--text-main)]">{AUTHOR}</span>
        </span>
      ) : (
        <span />
      )}
      <div className="flex items-center gap-4">
        <a
          href={REPO_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 hover:text-[var(--text-main)] transition-colors"
          title="JSONPort on GitHub"
          aria-label="JSONPort on GitHub"
        >
          <GitHubMark size={full ? 14 : 15} />
          {full && "Source on GitHub"}
        </a>
        {full && <span className="font-mono opacity-70">v{version}</span>}
      </div>
    </footer>
  );
}

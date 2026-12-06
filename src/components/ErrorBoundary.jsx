import React from "react";
import { useLocation } from "react-router-dom";
import { AlertTriangle } from "lucide-react";

/**
 * Catches render errors in one tool so they don't blank the whole app.
 * Shows the message and a "Try again" button that re-mounts the tool.
 */
export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("Tool crashed:", error, info?.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="h-full w-full flex items-center justify-center p-8">
        <div className="max-w-md rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)] p-5">
          <div className="flex items-center gap-2 font-semibold mb-2">
            <AlertTriangle size={16} /> Something went wrong in this tool
          </div>
          <p className="text-xs font-mono break-words opacity-80 mb-4">
            {String(this.state.error?.message || this.state.error)}
          </p>
          <button
            onClick={() => this.setState({ error: null })}
            className="px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--bg-primary)] border border-[var(--danger-border)] hover:bg-[var(--danger-muted)] cursor-pointer"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }
}

/** ErrorBoundary that resets when the user switches to another tool. */
export default function RouteErrorBoundary({ children }) {
  const { pathname } = useLocation();
  return <ErrorBoundary key={pathname}>{children}</ErrorBoundary>;
}

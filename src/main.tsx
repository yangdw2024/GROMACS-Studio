import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="min-h-screen p-6 font-mono text-xs space-y-3"
          style={{ backgroundColor: "var(--bg-canvas)", color: "var(--danger)" }}
        >
          <h1 className="text-base font-bold">
            GROMACS Studio 界面渲染异常
          </h1>
          <pre
            className="p-4 rounded-lg overflow-auto whitespace-pre-wrap"
            style={{
              backgroundColor: "var(--bg-panel)",
              border: "1px solid var(--danger)",
              color: "var(--text-primary)",
            }}
          >
            {this.state.error?.stack || String(this.state.error)}
          </pre>
        </div>
      );
    }
    return this.props.children;
  }
}

const rootEl = document.getElementById("root") as HTMLElement;

import("./App")
  .then(({ App }) => {
    ReactDOM.createRoot(rootEl).render(
      <React.StrictMode>
        <RootErrorBoundary>
          <App />
        </RootErrorBoundary>
      </React.StrictMode>
    );
  })
  .catch((err) => {
    rootEl.innerHTML = `<pre style="color:#fda4af;background:#020617;padding:24px;font-family:monospace;white-space:pre-wrap">Module Load Error:\n${err?.stack || String(err)}</pre>`;
  });

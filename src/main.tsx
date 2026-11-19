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
        <div className="min-h-screen bg-slate-950 text-rose-200 p-6 font-mono text-xs space-y-3">
          <h1 className="text-base font-bold text-rose-400">
            GROMACS Studio 界面渲染异常
          </h1>
          <pre className="p-4 rounded-lg bg-slate-900 border border-rose-500/40 overflow-auto whitespace-pre-wrap">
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

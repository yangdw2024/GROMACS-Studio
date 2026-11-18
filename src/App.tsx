import React, { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Activity,
  Bot,
  Boxes,
  Calculator,
  Command,
  FileTerminal,
  Film,
  FolderOpen,
  Languages,
  LineChart,
  Moon,
  RefreshCw,
  Server,
  ShieldCheck,
  Sliders,
  Sun,
  Terminal,
  Trash2,
} from "lucide-react";
import type {
  CommandSpec,
  ExecutionTarget,
  GroPreview,
  Language,
  LogEntry,
  TabId,
  ThemeMode,
  WorkspaceOverview,
} from "./types/gromacs";
import { TAB_META, UI_TEXT } from "./i18n/translations";
import {
  inspectWorkspace,
  isTauriRuntime,
  parseGroPreview,
  recordMaxwarnOverride,
  runCommandTarget,
} from "./services/tauriBridge";
import { MoleculeViewport } from "./components/MoleculeViewport";
import { ServerChannelModal } from "./components/ServerChannelModal";
import { MaxwarnAuditModal } from "./components/MaxwarnAuditModal";
import { CommandPalette } from "./components/CommandPalette";
import { MdPipelineTab } from "./tabs/MdPipelineTab";
import { StructureTab } from "./tabs/StructureTab";
import { AdvancedSamplingTab } from "./tabs/AdvancedSamplingTab";
import { TrajectoryTab } from "./tabs/TrajectoryTab";
import { AnalysisPlottingTab } from "./tabs/AnalysisPlottingTab";
import { MmpbsaTab } from "./tabs/MmpbsaTab";
import { ScriptTab } from "./tabs/ScriptTab";
import { McpStudioTab } from "./tabs/McpStudioTab";

const TAB_ICONS: Record<TabId, React.ComponentType<{ className?: string }>> = {
  md: Activity,
  structure: Boxes,
  sampling: Sliders,
  trajectory: Film,
  analysis: LineChart,
  mmpbsa: Calculator,
  script: FileTerminal,
  mcp: Bot,
};

export const App: React.FC = () => {
  const [lang, setLang] = useState<Language>("zh");
  const [theme, setTheme] = useState<ThemeMode>("dark");
  const [activeTab, setActiveTab] = useState<TabId>("md");
  const [workDir, setWorkDir] = useState("D:/YDW/GROMACS-Studio/demo_run");
  const [overview, setOverview] = useState<WorkspaceOverview | null>(null);
  const [groPreview, setGroPreview] = useState<GroPreview | null>(null);
  const [zSliceRatio, setZSliceRatio] = useState(0.65);
  const [target, setTarget] = useState<ExecutionTarget>({ type: "Local" });
  const [dryRunCommands, setDryRunCommands] = useState<CommandSpec[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([
    {
      id: "init-1",
      timestamp: new Date().toLocaleTimeString(),
      stream: "system",
      text: "GROMACS Studio initialized. -maxwarn 0 scientific safety guard active.",
    },
  ]);

  const [serverModalOpen, setServerModalOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [auditModal, setAuditModal] = useState<{
    open: boolean;
    maxwarn: number;
    onApproved: (() => void) | null;
  }>({ open: false, maxwarn: 0, onApproved: null });

  const t = UI_TEXT[lang];

  const appendLog = useCallback((stream: "stdout" | "stderr" | "system", text: string) => {
    setLogs((prev) => [
      ...prev.slice(-240),
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toLocaleTimeString(),
        stream,
        text,
      },
    ]);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    try {
      const ov = await inspectWorkspace(workDir);
      setOverview(ov);
      if (ov.gro_files.length > 0) {
        const gp = await parseGroPreview(`${workDir}/${ov.gro_files[0]}`);
        setGroPreview(gp);
      } else if (!isTauriRuntime()) {
        const gp = await parseGroPreview("demo.gro");
        setGroPreview(gp);
      }
    } catch (err) {
      appendLog("stderr", `Workspace scan error: ${err}`);
    }
  }, [workDir, appendLog]);

  useEffect(() => {
    refreshWorkspace();
  }, [refreshWorkspace]);

  // Listen for Ctrl+K Command Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === "Escape") {
        setPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Listen to Tauri job events
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const unlistenLog = listen<{ job_id: string; stream: string; line: string }>(
      "job:log",
      (event) => {
        appendLog(
          event.payload.stream === "stderr" ? "stderr" : "stdout",
          `[${event.payload.job_id}] ${event.payload.line}`
        );
      }
    );
    const unlistenStatus = listen<{
      job_id: string;
      status: string;
      exit_code: number | null;
    }>("job:status", (event) => {
      appendLog(
        "system",
        `Job ${event.payload.job_id} -> ${event.payload.status} (exit=${event.payload.exit_code ?? "-"})`
      );
    });
    return () => {
      unlistenLog.then((fn) => fn());
      unlistenStatus.then((fn) => fn());
    };
  }, [appendLog]);

  const executeCommands = async (cmds: CommandSpec[]) => {
    setDryRunCommands(cmds);
    for (let i = 0; i < cmds.length; i++) {
      const cmd = cmds[i];
      appendLog("system", `▶ [${i + 1}/${cmds.length}] ${cmd.description}: ${cmd.program} ${cmd.args.join(" ")}`);
      try {
        const code = await runCommandTarget({
          jobId: `step-${i + 1}`,
          target,
          workDir,
          spec: cmd,
        });
        if (code !== 0) {
          appendLog("stderr", `Command exited with code ${code}; halting downstream pipeline.`);
          break;
        }
      } catch (err) {
        appendLog("stderr", `Execution error: ${err}`);
        break;
      }
    }
  };

  const loadSpecificGro = async (path: string) => {
    try {
      const gp = await parseGroPreview(path);
      setGroPreview(gp);
      appendLog("system", `Loaded 3D preview: ${path} (${gp.total_atoms} atoms)`);
    } catch (err) {
      appendLog("stderr", `Failed to load 3D preview: ${err}`);
    }
  };

  const targetBadge =
    target.type === "Local"
      ? "Local"
      : target.type === "Wsl2"
      ? `WSL2 · ${target.distro}`
      : `SSH · ${target.username}@${target.host}`;

  return (
    <div
      className={`h-screen w-screen flex flex-col overflow-hidden ${
        theme === "dark"
          ? "bg-slate-950 text-slate-100"
          : "theme-light bg-slate-100 text-slate-900"
      }`}
    >
      {/* Top Header Bar */}
      <header className="h-13 shrink-0 border-b border-slate-800 bg-slate-900/95 px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-400 to-indigo-600 flex items-center justify-center font-bold text-slate-950 text-sm shadow">
            G5
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-slate-100 flex items-center gap-2">
              {t.appTitle}
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-300 flex items-center gap-1">
                <ShieldCheck className="w-3 h-3" />
                {t.safetyBadge}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 hidden sm:block">{t.subtitle}</div>
          </div>
        </div>

        {/* Workspace Path + Controls */}
        <div className="flex items-center gap-2">
          <div className="hidden lg:flex items-center gap-1.5 rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1 text-xs">
            <FolderOpen className="w-3.5 h-3.5 text-sky-400" />
            <input
              value={workDir}
              onChange={(e) => setWorkDir(e.target.value)}
              className="w-60 bg-transparent font-mono text-[11px] text-slate-200 focus:outline-none"
            />
            <button
              onClick={refreshWorkspace}
              className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-sky-300"
              title={t.refresh}
            >
              <RefreshCw className="w-3 h-3" />
            </button>
          </div>

          <button
            onClick={() => setServerModalOpen(true)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-xs text-sky-300 flex items-center gap-1.5"
          >
            <Server className="w-3.5 h-3.5" />
            <span className="font-mono text-[11px]">{targetBadge}</span>
          </button>

          <button
            onClick={() => setPaletteOpen(true)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800/60 hover:bg-slate-800 text-xs text-slate-300 flex items-center gap-1"
            title={t.commandPalette}
          >
            <Command className="w-3.5 h-3.5" />
            <span className="hidden md:inline font-mono text-[10px]">Ctrl+K</span>
          </button>

          <button
            onClick={() => setLang((l) => (l === "zh" ? "en" : "zh"))}
            className="px-2 py-1.5 rounded-lg border border-slate-700 bg-slate-800/60 hover:bg-slate-800 text-xs text-slate-300 flex items-center gap-1"
          >
            <Languages className="w-3.5 h-3.5" />
            <span>{t.langToggle}</span>
          </button>

          <button
            onClick={() => setTheme((m) => (m === "dark" ? "light" : "dark"))}
            className="p-1.5 rounded-lg border border-slate-700 bg-slate-800/60 hover:bg-slate-800 text-slate-300"
            title={t.themeToggle}
          >
            {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
        </div>
      </header>

      {/* 3-Pane Workbench Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Navigation Sidebar */}
        <aside className="w-56 shrink-0 border-r border-slate-800 bg-slate-900/50 flex flex-col justify-between p-2.5 overflow-y-auto">
          <nav className="space-y-1">
            {(Object.keys(TAB_META) as TabId[]).map((id) => {
              const Icon = TAB_ICONS[id];
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  onClick={() => setActiveTab(id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition ${
                    active
                      ? "bg-sky-500/15 text-sky-300 border border-sky-500/40"
                      : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    {lang === "zh" ? TAB_META[id].shortZh : TAB_META[id].shortEn}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Workspace File Summary */}
          {overview && (
            <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-[11px] space-y-1.5">
              <div className="font-semibold text-slate-300">
                {lang === "zh" ? "工作区文件索引" : "Workspace Index"}
              </div>
              <div className="grid grid-cols-2 gap-1 font-mono text-slate-400">
                <span>.gro: {overview.gro_files.length}</span>
                <span>.top: {overview.top_files.length}</span>
                <span>.mdp: {overview.mdp_files.length}</span>
                <span>.xvg: {overview.xvg_files.length}</span>
              </div>
              <div className="text-[10px] text-sky-400 font-mono pt-1 border-t border-slate-800">
                SA Next Loop: #{overview.next_sa_loop}
              </div>
            </div>
          )}
        </aside>

        {/* Center Main Workspace + Bottom Terminal */}
        <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-5">
            <div className="mb-4 flex items-center justify-between">
              <h1 className="text-base font-semibold text-slate-100">
                {lang === "zh" ? TAB_META[activeTab].zh : TAB_META[activeTab].en}
              </h1>
            </div>

            {activeTab === "md" && (
              <MdPipelineTab
                lang={lang}
                workDir={workDir}
                overview={overview}
                onDryRunResult={(cmds) => {
                  setDryRunCommands(cmds);
                  setActiveTab("script");
                }}
                onExecuteCommands={executeCommands}
                onRequestMaxwarnAudit={(mw, onApproved) =>
                  setAuditModal({ open: true, maxwarn: mw, onApproved })
                }
                onLog={appendLog}
                onRefreshPreview={refreshWorkspace}
              />
            )}
            {activeTab === "structure" && (
              <StructureTab
                lang={lang}
                workDir={workDir}
                onExecuteCommands={executeCommands}
                onLoadGroPreview={loadSpecificGro}
                onLog={appendLog}
              />
            )}
            {activeTab === "sampling" && (
              <AdvancedSamplingTab lang={lang} onLog={appendLog} />
            )}
            {activeTab === "trajectory" && (
              <TrajectoryTab lang={lang} onExecuteCommands={executeCommands} />
            )}
            {activeTab === "analysis" && (
              <AnalysisPlottingTab
                lang={lang}
                workDir={workDir}
                onExecuteCommands={executeCommands}
                onLog={appendLog}
              />
            )}
            {activeTab === "mmpbsa" && <MmpbsaTab lang={lang} onLog={appendLog} />}
            {activeTab === "script" && (
              <ScriptTab lang={lang} dryRunCommands={dryRunCommands} target={target} />
            )}
            {activeTab === "mcp" && <McpStudioTab lang={lang} />}
          </div>

          {/* Bottom Live Terminal Drawer */}
          <div className="h-44 shrink-0 border-t border-slate-800 bg-slate-950/90 flex flex-col">
            <div className="px-4 py-1.5 border-b border-slate-800/80 flex items-center justify-between text-[11px]">
              <div className="flex items-center gap-2 font-medium text-slate-300">
                <Terminal className="w-3.5 h-3.5 text-sky-400" />
                <span>{t.terminalTitle}</span>
              </div>
              <button
                onClick={() => setLogs([])}
                className="text-slate-400 hover:text-slate-200 flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" />
                {t.clearLogs}
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-2 font-mono text-[11px] space-y-1">
              {logs.map((l) => (
                <div
                  key={l.id}
                  className={
                    l.stream === "stderr"
                      ? "text-rose-300"
                      : l.stream === "system"
                      ? "text-sky-300"
                      : "text-slate-300"
                  }
                >
                  <span className="text-slate-500 mr-2">[{l.timestamp}]</span>
                  {l.text}
                </div>
              ))}
            </div>
          </div>
        </main>

        {/* Right Inspector: WebGPU 3D Viewport */}
        <aside className="w-80 xl:w-96 shrink-0 border-l border-slate-800 bg-slate-900/40 p-3 overflow-y-auto hidden lg:flex flex-col gap-3">
          <MoleculeViewport
            preview={groPreview}
            lang={lang}
            zSliceRatio={zSliceRatio}
            onZSliceChange={setZSliceRatio}
          />
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-[11px] space-y-1.5">
            <div className="font-semibold text-slate-200">
              {lang === "zh" ? "快速切换预览结构 (.gro)" : "Quick Preview (.gro)"}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(overview?.gro_files ?? ["demo.gro"]).slice(0, 8).map((f) => (
                <button
                  key={f}
                  onClick={() => loadSpecificGro(`${workDir}/${f}`)}
                  className="px-2 py-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-800 font-mono text-[10px] text-slate-300"
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {/* Modals */}
      <ServerChannelModal
        open={serverModalOpen}
        lang={lang}
        target={target}
        onChangeTarget={(newT) => {
          setTarget(newT);
          appendLog("system", `计算通道已切换至: ${newT.type}`);
        }}
        onClose={() => setServerModalOpen(false)}
      />

      <MaxwarnAuditModal
        open={auditModal.open}
        lang={lang}
        requestedMaxwarn={auditModal.maxwarn}
        rawWarnings=""
        onClose={() => setAuditModal({ open: false, maxwarn: 0, onApproved: null })}
        onConfirm={async (reason) => {
          try {
            const manifestPath = await recordMaxwarnOverride({
              workDir,
              stepName: "md_pipeline",
              maxwarn: auditModal.maxwarn,
              reason,
              gromppOutput: "",
              command: "gmx grompp",
            });
            appendLog("system", `已记录 -maxwarn ${auditModal.maxwarn} 放行理由至 ${manifestPath}`);
            const cb = auditModal.onApproved;
            setAuditModal({ open: false, maxwarn: 0, onApproved: null });
            cb?.();
          } catch (err) {
            appendLog("stderr", `Manifest 写入失败: ${err}`);
          }
        }}
      />

      <CommandPalette
        open={paletteOpen}
        lang={lang}
        onClose={() => setPaletteOpen(false)}
        onSelectTab={setActiveTab}
        onOpenServerModal={() => setServerModalOpen(true)}
        onToggleTheme={() => setTheme((m) => (m === "dark" ? "light" : "dark"))}
      />
    </div>
  );
};

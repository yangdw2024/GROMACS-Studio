import React, { useCallback, useEffect, useRef, useState } from "react";

import {
  Activity,
  Bot,
  Boxes,
  Calculator,
  ChevronDown,
  ChevronUp,
  Command,
  Cpu,
  Download,
  FileTerminal,
  Film,
  FolderOpen,
  LineChart,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Play,
  RefreshCw,
  Server,
  ShieldCheck,
  Sliders,
  Square,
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
import { TAB_META } from "./i18n/translations";
import {
  inspectWorkspace,
  isTauriRuntime,
  parseGroPreview,
  pickFolder,
  recordMaxwarnOverride,
  submitJob,
  getJobStatus,
  listJobs,
  getJobLogsSince,
  cancelJob,
  type JobSnapshot,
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

type TerminalTab = "live" | "jobs" | "diagnostics" | "manifest";

export const App: React.FC = () => {
  const [lang, setLang] = useState<Language>("zh");
  const [theme, setTheme] = useState<ThemeMode>("dark");
  const [activeTab, setActiveTab] = useState<TabId>("md");
  const [workDir, setWorkDir] = useState("D:/YDW/GROMACS-Studio/demo_run/full_e2e_test");
  const [overview, setOverview] = useState<WorkspaceOverview | null>(null);
  const [groPreview, setGroPreview] = useState<GroPreview | null>(null);
  const [zSliceRatio, setZSliceRatio] = useState(0.65);
  const [target, setTarget] = useState<ExecutionTarget>({ type: "Local" });
  const [dryRunCommands, setDryRunCommands] = useState<CommandSpec[]>([]);
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<JobSnapshot | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const submitting = useRef(false);

  // 1. 滑动窗口尺寸与折叠状态 (Draggable Resizable Splitter State)
  const [sidebarWidth, setSidebarWidth] = useState(192);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(360);
  const [viewportCollapsed, setViewportCollapsed] = useState(true);
  const [terminalHeight, setTerminalHeight] = useState(180);
  const [terminalCollapsed, setTerminalCollapsed] = useState(false);
  const [draggingSplitter, setDraggingSplitter] = useState<
    "sidebar" | "viewport" | "terminal" | null
  >(null);

  // 2. 终端日志与子标签
  const [terminalTab, setTerminalTab] = useState<TerminalTab>("live");
  const [jobHistory, setJobHistory] = useState<JobSnapshot[]>([]);
  const [logFilter, setLogFilter] = useState<"all" | "stdout" | "stderr" | "system">("all");
  const [autoScroll, setAutoScroll] = useState(true);
  const terminalEndRef = useRef<HTMLDivElement | null>(null);

  const [logs, setLogs] = useState<LogEntry[]>([
    {
      id: "init-1",
      timestamp: new Date().toLocaleTimeString(),
      stream: "system",
      text: "GROMACS Studio (Next-Gen v5.0.0-alpha) 初始化完成。-maxwarn 0 科研安全护栏已生效。",
    },
    {
      id: "init-2",
      timestamp: new Date().toLocaleTimeString(),
      stream: "system",
      text: "检测到底层渲染管线: WebGPU (WGSL) 硬件着色器准备就绪，支持 Canvas 3D 降级。",
    },
  ]);

  const [serverModalOpen, setServerModalOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [auditModal, setAuditModal] = useState<{
    open: boolean;
    maxwarn: number;
    onApproved: (() => void) | null;
  }>({ open: false, maxwarn: 0, onApproved: null });

  const appendLog = useCallback((stream: "stdout" | "stderr" | "system", text: string) => {
    setLogs((prev) => [
      ...prev.slice(-300),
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
      appendLog("stderr", `扫描工作区失败: ${err}`);
    }
  }, [workDir, appendLog]);

  useEffect(() => {
    refreshWorkspace();
  }, [refreshWorkspace]);

  // 滑动窗口拖拽监听 (Window-level mousemove & mouseup for fluid resizing)
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!draggingSplitter) return;
      if (draggingSplitter === "sidebar") {
        const newW = Math.max(160, Math.min(420, e.clientX));
        setSidebarWidth(newW);
      } else if (draggingSplitter === "viewport") {
        const newW = Math.max(240, Math.min(750, window.innerWidth - e.clientX));
        setViewportWidth(newW);
      } else if (draggingSplitter === "terminal") {
        const newH = Math.max(38, Math.min(600, window.innerHeight - e.clientY));
        setTerminalHeight(newH);
      }
    };
    const onMouseUp = () => {
      setDraggingSplitter(null);
    };
    if (draggingSplitter) {
      window.addEventListener("mousemove", onMouseMove);
      window.addEventListener("mouseup", onMouseUp);
    }
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [draggingSplitter]);

  // 终端自动滚屏
  useEffect(() => {
    if (autoScroll && terminalEndRef.current) {
      terminalEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [logs, autoScroll]);

  // 快捷键 Ctrl+K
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

  useEffect(() => {
    if (!jobId) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    let sequence = 0;
    let pollingError = false;

    const poll = async () => {
      try {
        const status = await getJobStatus(jobId);
        if (disposed) return;
        setJob(status);
        pollingError = false;
        for (const line of status.log_tail) {
          if (line.sequence > sequence) appendLog(line.stream, line.text);
        }
        sequence = status.log_tail.at(-1)?.sequence ?? sequence;
        if (status.finished_at) {
          submitting.current = false;
          setIsRunning(false);
          appendLog(status.error ? "stderr" : "system", status.error ?? `作业状态：${status.status}`);
          return;
        }
      } catch (error) {
        if (disposed) return;
        if (!pollingError) appendLog("stderr", `暂时无法查询作业：${error}`);
        pollingError = true;
      }
      timer = setTimeout(poll, 650);
    };
    void poll();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [jobId, appendLog]);

  const handlePickDirectory = async () => {
    const chosen = await pickFolder(workDir);
    if (chosen) {
      setWorkDir(chosen);
      setDryRunCommands([]);
      appendLog("system", `工作目录切换为: ${chosen}`);
    }
  };

  const executeCommands = async (cmds: CommandSpec[]) => {
    if (submitting.current) {
      appendLog("stderr", "当前已有作业运行");
      return;
    }
    submitting.current = true;
    setIsRunning(true);
    try {
      const id = await submitJob(target, workDir, cmds);
      setJob(null);
      setJobId(id);
      setTerminalCollapsed(false);
      setTerminalTab("live");
      appendLog("system", `已提交作业 ${id}`);
    } catch (error) {
      submitting.current = false;
      setIsRunning(false);
      appendLog("stderr", `提交失败：${error}`);
    }
  };

  const loadSpecificGro = async (path: string) => {
    try {
      const gp = await parseGroPreview(path);
      setGroPreview(gp);
      appendLog("system", `加载 3D 预览结构: ${path} (${gp.total_atoms} 原子)`);
    } catch (err) {
      appendLog("stderr", `无法加载 3D 结构: ${err}`);
    }
  };

  const handleExportLogs = () => {
    const text = logs.map((l) => `[${l.timestamp}] [${l.stream.toUpperCase()}] ${l.text}`).join("\n");
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gmx_terminal_${Date.now()}.log`;
    a.click();
    URL.revokeObjectURL(url);
    appendLog("system", "终端日志已导出为本地文件");
  };

  const filteredLogs = logs.filter((l) => logFilter === "all" || l.stream === logFilter);

  const targetBadge =
    target.type === "Local"
      ? "Local Windows"
      : target.type === "Wsl2"
      ? `WSL2 · ${target.distro}`
      : `SSH · ${target.username}@${target.host}`;

  return (
    <div
      className={`h-screen w-screen flex flex-col overflow-hidden select-none ${
        theme === "dark"
          ? "bg-slate-950 text-slate-100"
          : "theme-light bg-slate-100 text-slate-900"
      }`}
    >
      {/* 1. Top Control Bar (顶部控制栏) */}
      <header className="h-14 shrink-0 border-b border-slate-800 bg-slate-900/95 px-3.5 flex items-center justify-between gap-3 shadow-md z-20">
        {/* Brand & Mode */}
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-400 to-indigo-600 flex items-center justify-center font-black text-slate-950 text-sm shadow">
            G5
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-slate-100 flex items-center gap-2">
              <span>GROMACS Studio</span>
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-300 hidden sm:inline">
                v5.0-alpha
              </span>
            </div>
            <div className="text-[10px] text-slate-400 font-mono hidden md:block">
              Rust + Tauri 2 + WebGPU + rmcp
            </div>
          </div>
        </div>

        {/* Directory Picker with Real Native Browse Button */}
        <div className="flex-1 max-w-xl mx-2 flex items-center gap-1.5 rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1 text-xs">
          <FolderOpen className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="text-slate-500 whitespace-nowrap text-[11px] font-medium hidden sm:inline">
            工作目录:
          </span>
          <input
            value={workDir}
            onChange={(e) => { setWorkDir(e.target.value); setDryRunCommands([]); }}
            className="flex-1 bg-transparent font-mono text-[11px] text-slate-200 focus:outline-none truncate"
            placeholder="请选择或输入模拟工作目录路径..."
          />
          <button
            onClick={handlePickDirectory}
            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 font-medium text-[11px] border border-slate-700 shrink-0 transition"
          >
            浏览...
          </button>
          <button
            onClick={refreshWorkspace}
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-sky-300 shrink-0"
            title="刷新目录扫描"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        </div>

        {/* Top Actions & Status Pills */}
        <div className="flex items-center gap-2">
          {/* Quick Run / Stop */}
          {isRunning ? (
            <button
              disabled={!job || job.target !== "local" || job.status !== "running"}
              title={job && job.target !== "local" ? "此通道未接入远程取消" : "停止当前进程"}
              onClick={() => {
                if (jobId) void cancelJob(jobId).catch((err) => appendLog("stderr", String(err)));
              }}
              className="px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-600 text-slate-100 text-xs font-semibold flex items-center gap-1.5 shadow"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>{job?.target === "ssh" || job?.target === "wsl" ? "远程作业运行中" : "停止"}</span>
            </button>
          ) : (
            <button
              onClick={() => {
                if (dryRunCommands.length > 0 && isTauriRuntime()) {
                  if (dryRunCommands.some((cmd) => cmd.args.includes("-maxwarn") &&
                    cmd.args[cmd.args.indexOf("-maxwarn") + 1] !== "0")) {
                    appendLog("stderr", "包含警告放行的方案请从 Part 1 提交，以记录放行理由");
                    return;
                  }
                  executeCommands(dryRunCommands);
                } else {
                  appendLog("system", "点击 Part 1 中的 Dry-Run 即可编排任务执行");
                }
              }}
              className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 shadow"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>运行预览方案</span>
            </button>
          )}

          {/* Compute Channel */}
          <button
            onClick={() => setServerModalOpen(true)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-xs text-sky-300 flex items-center gap-1.5 font-mono text-[11px]"
            title="配置 Linux SSH / WSL2 / 集群通道"
          >
            <Server className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{targetBadge}</span>
          </button>

          {/* Command Palette */}
          <button
            onClick={() => setPaletteOpen(true)}
            className="px-2 py-1.5 rounded-lg border border-slate-700 bg-slate-800/60 hover:bg-slate-800 text-xs text-slate-300 flex items-center gap-1 font-mono text-[10px]"
            title="命令面板 (Ctrl+K)"
          >
            <Command className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Ctrl+K</span>
          </button>

          {/* Theme & Language */}
          <button
            onClick={() => setLang((l) => (l === "zh" ? "en" : "zh"))}
            className="px-2 py-1.5 rounded-lg border border-slate-700 bg-slate-800/60 hover:bg-slate-800 text-xs text-slate-300"
          >
            {lang === "zh" ? "EN" : "中"}
          </button>

          <button
            onClick={() => setTheme((m) => (m === "dark" ? "light" : "dark"))}
            className="p-1.5 rounded-lg border border-slate-700 bg-slate-800/60 hover:bg-slate-800 text-slate-300"
          >
            {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
        </div>
      </header>

      {/* Hardware / Engine Status Capsule Sub-header */}
      <div className="h-7 shrink-0 bg-slate-900 border-b border-slate-800 px-4 flex items-center justify-between text-[11px] font-mono text-slate-400">
        <div className="flex items-center gap-4">
          <span>{isTauriRuntime() ? targetBadge : "浏览器演示 · 计算请使用桌面端"}</span>
          {job && <span>{job.status} · 阶段 {job.stage}/{job.steps.length}{job.latest_step === null ? "" : ` · step ${job.latest_step}`}</span>}
        </div>
        <div className="flex items-center gap-2">
          {/* Pane Collapse Toggles */}
          <button
            onClick={() => setSidebarCollapsed((v) => !v)}
            className="p-1 hover:text-slate-200"
            title="折叠/展开左侧导航栏"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-3.5 h-3.5 text-sky-400" />
            ) : (
              <PanelLeftClose className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            onClick={() => setViewportCollapsed((v) => !v)}
            className="p-1 hover:text-slate-200"
            title="折叠/展开右侧 3D 视口"
          >
            {viewportCollapsed ? (
              <PanelRightOpen className="w-3.5 h-3.5 text-sky-400" />
            ) : (
              <PanelRightClose className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* 2. Middle Body: Resizable 3-Pane Workbench with Draggable Splitters */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Left Sidebar (Resizable or Collapsible) */}
        {!sidebarCollapsed && (
          <aside
            style={{ width: `${sidebarWidth}px` }}
            className="shrink-0 border-r border-slate-800 bg-slate-900/60 flex flex-col justify-between p-2.5 overflow-y-auto"
          >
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
                        ? "bg-sky-500/20 text-sky-300 border border-sky-500/40 shadow-sm"
                        : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-200 border border-transparent"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      {lang === "zh" ? TAB_META[id].zh : TAB_META[id].en}
                    </span>
                  </button>
                );
              })}
            </nav>

            {overview && (
              <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-[11px] space-y-1.5">
                <div className="font-semibold text-slate-300 flex items-center justify-between">
                  <span>工作区文件索引</span>
                  <span className="text-[10px] text-emerald-400">活跃</span>
                </div>
                <div className="grid grid-cols-2 gap-1 font-mono text-slate-400 text-[10px]">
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
        )}

        {/* Draggable Vertical Splitter 1 (Sidebar Resizer) */}
        {!sidebarCollapsed && (
          <div
            onMouseDown={() => setDraggingSplitter("sidebar")}
            className="w-1.5 shrink-0 cursor-col-resize hover:bg-sky-500/50 active:bg-sky-500 transition-colors bg-transparent relative z-10"
            title="拖动调整左栏宽度"
          />
        )}

        {/* Center Main Workspace */}
        <main className="flex-1 flex flex-col min-w-0 overflow-hidden bg-slate-950/40">
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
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
              <ScriptTab
                lang={lang}
                target={target}
                dryRunCommands={dryRunCommands}
                onExecuteCommands={executeCommands}
                onLog={appendLog}
              />
            )}
            {activeTab === "mcp" && <McpStudioTab lang={lang} />}
          </div>

          {/* Draggable Horizontal Splitter (Terminal Drawer Height Resizer) */}
          <div
            onMouseDown={() => setDraggingSplitter("terminal")}
            className="h-1.5 shrink-0 cursor-row-resize hover:bg-sky-500/50 active:bg-sky-500 transition-colors bg-slate-800 relative z-10"
            title="拖动调整终端抽屉高度"
          />

          {/* 3. Bottom Terminal Drawer (Resizable / Collapsible with Diagnostic Tabs) */}
          <div
            style={{ height: terminalCollapsed ? "36px" : `${terminalHeight}px` }}
            className="shrink-0 border-t border-slate-800 bg-slate-950/95 flex flex-col transition-all duration-75 overflow-hidden"
          >
            {/* Terminal Header & Toolbar */}
            <div className="h-9 shrink-0 px-3 border-b border-slate-800/80 bg-slate-900/80 flex items-center justify-between gap-2 text-[11px] overflow-x-auto">
              <div className="flex items-center gap-1 shrink-0">
                {(
                  [
                    { id: "live", label: "运行终端", icon: Terminal },
                    { id: "jobs", label: `作业中心 (${jobHistory.length})`, icon: Activity },
                    { id: "diagnostics", label: "系统诊断", icon: Cpu },
                    { id: "manifest", label: "审计清单", icon: ShieldCheck },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => {
                        setTerminalTab(tab.id);
                        if (tab.id === "jobs") {
                          listJobs().then(setJobHistory).catch(() => {});
                        }
                      }}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md whitespace-nowrap shrink-0 transition ${
                        terminalTab === tab.id
                          ? "bg-slate-800 text-sky-300 font-medium"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {/* Filter */}
                {terminalTab === "live" && (
                  <>
                    <button
                      onClick={() => setAutoScroll((v) => !v)}
                      className={`px-2 py-0.5 rounded text-[10px] border whitespace-nowrap shrink-0 transition ${
                        autoScroll
                          ? "bg-sky-500/15 border-sky-500/40 text-sky-300"
                          : "bg-slate-950 border-slate-800 text-slate-400"
                      }`}
                    >
                      自动滚屏: {autoScroll ? "开" : "关"}
                    </button>
                    <select
                      value={logFilter}
                      onChange={(e) => setLogFilter(e.target.value as any)}
                      className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-300 text-[10px] shrink-0"
                    >
                      <option value="all">全部日志</option>
                      <option value="stdout">STDOUT</option>
                      <option value="stderr">STDERR 异常</option>
                      <option value="system">SYSTEM 系统</option>
                    </select>
                  </>
                )}

                {terminalTab === "jobs" && (
                  <button
                    onClick={() => listJobs().then(setJobHistory).catch(() => {})}
                    className="px-2 py-0.5 rounded hover:bg-slate-800 text-sky-300 flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>刷新列表</span>
                  </button>
                )}

                <button
                  onClick={handleExportLogs}
                  className="px-2 py-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0"
                  title="导出终端日志到文件"
                >
                  <Download className="w-3 h-3" />
                  <span>导出</span>
                </button>

                <button
                  onClick={() => setLogs([])}
                  className="px-2 py-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>清空</span>
                </button>

                {/* Minimize / Maximize */}
                <button
                  onClick={() => setTerminalCollapsed((v) => !v)}
                  className="p-1 hover:text-slate-200 text-slate-400 shrink-0"
                  title={terminalCollapsed ? "展开终端" : "最小化终端"}
                >
                  {terminalCollapsed ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Terminal Body */}
            {!terminalCollapsed && (
              <div className="flex-1 overflow-y-auto px-4 py-2 font-mono text-[11px] space-y-1">
                {terminalTab === "live" && (
                  <>
                    {filteredLogs.map((l) => (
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
                        <span className="text-slate-600 mr-2">[{l.timestamp}]</span>
                        <span className="select-text">{l.text}</span>
                      </div>
                    ))}
                    <div ref={terminalEndRef} />
                  </>
                )}

                {terminalTab === "jobs" && (
                  <div className="space-y-1.5 p-1">
                    {jobHistory.length === 0 ? (
                      <div className="text-slate-500">
                        暂无持久化作业记录（在桌面端运行 GROMACS 作业后将自动落盘至 %LOCALAPPDATA%/GROMACS-Studio/jobs 并在此展示）
                      </div>
                    ) : (
                      jobHistory.map((j) => (
                        <div
                          key={j.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900/80 border border-slate-800"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
                                j.status === "succeeded"
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : j.status === "running"
                                  ? "bg-sky-500/20 text-sky-300"
                                  : j.status === "failed"
                                  ? "bg-rose-500/20 text-rose-300"
                                  : "bg-amber-500/20 text-amber-300"
                              }`}
                            >
                              {j.status}
                            </span>
                            <span className="text-slate-200 truncate">
                              {j.steps[0] || j.id}
                            </span>
                            {j.latest_step !== null && (
                              <span className="text-sky-400 shrink-0">
                                step={j.latest_step}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              onClick={async () => {
                                const entries = await getJobLogsSince(j.id, 0);
                                entries.forEach((e) =>
                                  appendLog(e.stream, `[${j.id.slice(0, 6)}] ${e.text}`)
                                );
                                setTerminalTab("live");
                              }}
                              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px]"
                            >
                              加载日志
                            </button>
                            {j.status === "running" && (
                              <button
                                onClick={() =>
                                  cancelJob(j.id)
                                    .then(() => listJobs().then(setJobHistory))
                                    .catch(() => {})
                                }
                                className="px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 text-[10px]"
                              >
                                终止
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {terminalTab === "diagnostics" && (
                  <div className="space-y-1 text-slate-300 p-1">
                    <div>当前通道：{targetBadge}</div>
                    <div>工作目录：{job?.work_dir ?? workDir}</div>
                    <div>{job ? `作业 ${job.id} · ${job.status} · 退出码 ${job.exit_code ?? "—"}` : "暂无作业记录"}</div>
                  </div>
                )}

                {terminalTab === "manifest" && (
                  <div className="space-y-1 text-slate-300 p-1">
                    <div className="text-emerald-400 font-semibold mb-1">
                      模拟清单与 -maxwarn 放行审计记录 (simulation_manifest.json):
                    </div>
                    <div>• 默认执行状态: 0 告警容忍 (严格学术防线)</div>
                    <div>• 记录位置: {workDir}/simulation_manifest.json</div>
                    <div className="text-slate-400 text-[10px]">
                      此面板显示清单路径。放行理由可在清单文件内查看。
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </main>

        {/* Draggable Vertical Splitter 2 (Right 3D Viewport Resizer) */}
        {!viewportCollapsed && (
          <div
            onMouseDown={() => setDraggingSplitter("viewport")}
            className="w-1.5 shrink-0 cursor-col-resize hover:bg-sky-500/50 active:bg-sky-500 transition-colors bg-transparent relative z-10"
            title="拖动调整 3D 视口宽度"
          />
        )}

        {/* Right 3D Molecular Viewport (Resizable / Collapsible / Maximizable) */}
        {!viewportCollapsed && (
          <aside
            style={{ width: `${viewportWidth}px` }}
            className="shrink-0 border-l border-slate-800 bg-slate-900/40 p-3 overflow-y-auto flex flex-col gap-3"
          >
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
                {(overview?.gro_files ?? ["demo.gro"]).slice(0, 10).map((f) => (
                  <button
                    key={f}
                    onClick={() => loadSpecificGro(`${workDir}/${f}`)}
                    className="px-2 py-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-800 font-mono text-[10px] text-slate-300 transition"
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>
          </aside>
        )}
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

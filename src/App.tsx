import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  DockviewReact,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewHeaderActionsProps,
  type IDockviewPanelProps,
} from "dockview-react";
import {
  Activity,
  Box,
  Columns,
  ExternalLink,
  FileCode2,
  FolderOpen,
  LayoutGrid,
  LineChart,
  Maximize2,
  Minimize2,
  Palette,
  Plus,
  RefreshCw,
  Server,
  Terminal,
} from "lucide-react";
import type {
  CommandSpec,
  ExecutionTarget,
  Language,
  LogEntry,
  TabId,
  ThemeMode,
  WorkspaceOverview,
} from "./types/gromacs";
import {
  cancelJob,
  getJobStatus,
  inspectWorkspace,
  isTauriRuntime,
  recordMaxwarnOverride,
  submitJob,
  type JobSnapshot,
} from "./services/tauriBridge";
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
import { FileExplorerPanel } from "./panels/FileExplorerPanel";
import { MoleculeViewport3D } from "./panels/MoleculeViewport3D";
import { XvgAnalyzerPanel } from "./panels/XvgAnalyzerPanel";
import { CodeEditorPanel } from "./panels/CodeEditorPanel";
import { TerminalJobsPanel } from "./panels/TerminalJobsPanel";
import { GmxOmniCommandPanel } from "./panels/GmxOmniCommandPanel";
import { WorkspaceFolderModal } from "./components/WorkspaceFolderModal";
import {
  DEFAULT_FONT_SIZE,
  FONT_PRESETS,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  THEME_OPTIONS,
  applyAppearanceSettings,
  clampFontSize,
  loadAppearanceSettings,
} from "./utils/appearance";

type PresetId = "simulation" | "viewer3d" | "analysis" | "split";

type PanelId =
  | "explorer"
  | "md"
  | "viewer3d"
  | "xvg"
  | "editor"
  | "omni"
  | "structure"
  | "trajectory"
  | "analysis"
  | "sampling"
  | "mmpbsa"
  | "script"
  | "mcp"
  | "terminal";

const PANEL_CATALOG: Record<PanelId, { title: string; component: PanelId }> = {
  explorer: { title: "工作区文件", component: "explorer" },
  md: { title: "MD 12 步流程", component: "md" },
  viewer3d: { title: "3D 分子视口", component: "viewer3d" },
  xvg: { title: "XVG 绘图分析", component: "xvg" },
  editor: { title: "MDP / 代码编辑器", component: "editor" },
  omni: { title: "GROMACS 全命令库 (90+)", component: "omni" },
  structure: { title: "结构与拓扑工具", component: "structure" },
  trajectory: { title: "轨迹 PBC 预处理", component: "trajectory" },
  analysis: { title: "轨迹分析计算", component: "analysis" },
  sampling: { title: "增强采样 / PLUMED", component: "sampling" },
  mmpbsa: { title: "MMPBSA 自由能", component: "mmpbsa" },
  script: { title: "脚本与 SLURM", component: "script" },
  mcp: { title: "AI 智能体 · MCP", component: "mcp" },
  terminal: { title: "运行终端 & 作业中心", component: "terminal" },
};

interface StudioContextValue {
  lang: Language;
  theme: ThemeMode;
  workDir: string;
  overview: WorkspaceOverview | null;
  target: ExecutionTarget;
  targetBadge: string;
  logs: LogEntry[];
  activeJob: JobSnapshot | null;
  isRunning: boolean;
  activeStructureFile: string;
  activeEditorFile: string;
  activeXvgRequest: { file: string; nonce: number } | null;
  setActiveStructureFile: (f: string) => void;
  setActiveEditorFile: (f: string) => void;
  appendLog: (stream: "stdout" | "stderr" | "system", text: string) => void;
  clearLogs: () => void;
  refreshWorkspace: () => Promise<void>;
  handlePickFolder: () => Promise<void>;
  handleDryRun: (cmds: CommandSpec[]) => void;
  handleExecuteCommands: (cmds: CommandSpec[]) => Promise<void>;
  handleStopActiveJob: () => Promise<void>;
  requestMaxwarnAudit: (maxwarn: number, onApproved: () => void) => void;
  openOrFocusPanel: (id: PanelId, opts?: { floating?: boolean }) => void;
  openStructureIn3D: (file: string) => void;
  openXvgInCanvas: (file: string) => void;
  openFileInEditor: (file: string) => void;
}

const StudioContext = createContext<StudioContextValue | null>(null);

function useStudio(): StudioContextValue {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error("StudioContext missing");
  return ctx;
}

// ── Dockview Custom Header Actions (Maximize + Pop-out Floating on EVERY group) ─
const GroupHeaderActions: React.FC<IDockviewHeaderActionsProps> = (props) => {
  const [maximized, setMaximized] = useState(props.group.api.isMaximized());

  useEffect(() => {
    const d = props.containerApi.onDidMaximizedGroupChange(() => {
      setMaximized(props.group.api.isMaximized());
    });
    return () => d.dispose();
  }, [props.containerApi, props.group]);

  const handlePopoutFloating = () => {
    const activePanel = props.group.activePanel;
    if (!activePanel) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    props.containerApi.addFloatingGroup(activePanel, {
      width: Math.min(920, Math.round(vw * 0.65)),
      height: Math.min(640, Math.round(vh * 0.7)),
      x: Math.round(vw * 0.17),
      y: Math.round(vh * 0.12),
    });
  };

  const handleToggleMaximize = () => {
    // 浮窗模式下点击全屏
    if (props.group.api.location.type === "floating") {
      const g = props.group;
      const isCustomMax = (g as any)._customMaximized;
      if (isCustomMax) {
        g.api.setSize({ width: 780, height: 540 });
        (g as any)._customMaximized = false;
        setMaximized(false);
      } else {
        g.api.setSize({
          width: Math.round(window.innerWidth * 0.94),
          height: Math.round(window.innerHeight * 0.86),
        });
        (g as any)._customMaximized = true;
        setMaximized(true);
      }
      return;
    }

    // 普通网格分屏模式下切换最大化/还原
    if (props.containerApi.hasMaximizedGroup?.() || props.group.api.isMaximized()) {
      try {
        props.containerApi.exitMaximizedGroup?.();
      } catch {
        props.group.api.exitMaximized();
      }
    } else {
      props.group.api.maximize();
    }
  };

  return (
    <div className="flex items-center gap-0.5 px-1.5">
      <button
        type="button"
        onClick={handlePopoutFloating}
        title="弹出为独立自由浮窗"
        className="p-1 rounded hover:bg-[var(--bg-hover)] transition"
        style={{ color: "var(--text-secondary)" }}
      >
        <ExternalLink className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={handleToggleMaximize}
        title={maximized ? "还原面板尺寸" : "一键全屏最大化"}
        className="p-1 rounded hover:bg-[var(--bg-hover)] transition"
        style={{ color: "var(--text-secondary)" }}
      >
        {maximized ? (
          <Minimize2 className="w-3.5 h-3.5" />
        ) : (
          <Maximize2 className="w-3.5 h-3.5" />
        )}
      </button>
    </div>
  );
};

// ── Dockview Registered Panel Components ──────────────────────────────────
const PANEL_COMPONENTS: Record<PanelId, React.FC<IDockviewPanelProps>> = {
  explorer: () => {
    const s = useStudio();
    return (
      <FileExplorerPanel
        workDir={s.workDir}
        overview={s.overview}
        onPickFolder={s.handlePickFolder}
        onRefresh={s.refreshWorkspace}
        onOpenStructure3D={s.openStructureIn3D}
        onOpenXvg={s.openXvgInCanvas}
        onOpenTextFile={s.openFileInEditor}
      />
    );
  },
  md: () => {
    const s = useStudio();
    return (
      <MdPipelineTab
        lang={s.lang}
        workDir={s.workDir}
        overview={s.overview}
        onDryRunResult={s.handleDryRun}
        onExecuteCommands={s.handleExecuteCommands}
        onRequestMaxwarnAudit={s.requestMaxwarnAudit}
        onLog={s.appendLog}
        onRefreshPreview={s.refreshWorkspace}
        onOpenEditorFile={s.openFileInEditor}
      />
    );
  },
  viewer3d: () => {
    const s = useStudio();
    return (
      <MoleculeViewport3D
        workDir={s.workDir}
        overview={s.overview}
        activeStructureFile={s.activeStructureFile}
        theme={s.theme}
        onChangeFile={s.setActiveStructureFile}
        onLog={s.appendLog}
      />
    );
  },
  xvg: () => {
    const s = useStudio();
    return (
      <XvgAnalyzerPanel
        workDir={s.workDir}
        overview={s.overview}
        activeXvgRequest={s.activeXvgRequest}
        theme={s.theme}
        onLog={s.appendLog}
      />
    );
  },
  editor: () => {
    const s = useStudio();
    return (
      <CodeEditorPanel
        workDir={s.workDir}
        activeFile={s.activeEditorFile}
        onChangeFile={s.setActiveEditorFile}
        onLog={s.appendLog}
        onRefreshWorkspace={s.refreshWorkspace}
      />
    );
  },
  omni: () => {
    const s = useStudio();
    return (
      <GmxOmniCommandPanel
        workDir={s.workDir}
        gmxBin="gmx"
        onExecuteCommands={s.handleExecuteCommands}
        onLog={s.appendLog}
        onRequestMaxwarnAudit={s.requestMaxwarnAudit}
      />
    );
  },
  structure: () => {
    const s = useStudio();
    return (
      <StructureTab
        lang={s.lang}
        workDir={s.workDir}
        onExecuteCommands={s.handleExecuteCommands}
        onLoadGroPreview={s.openStructureIn3D}
        onLog={s.appendLog}
      />
    );
  },
  trajectory: () => {
    const s = useStudio();
    return (
      <TrajectoryTab
        lang={s.lang}
        workDir={s.workDir}
        onExecuteCommands={s.handleExecuteCommands}
      />
    );
  },
  analysis: () => {
    const s = useStudio();
    return (
      <AnalysisPlottingTab
        lang={s.lang}
        workDir={s.workDir}
        onExecuteCommands={s.handleExecuteCommands}
        onLog={s.appendLog}
        onOpenXvgCanvas={s.openXvgInCanvas}
      />
    );
  },
  sampling: () => {
    const s = useStudio();
    return (
      <div className="gmx-panel p-4">
        <AdvancedSamplingTab lang={s.lang} onLog={s.appendLog} />
      </div>
    );
  },
  mmpbsa: () => {
    const s = useStudio();
    return (
      <div className="gmx-panel p-4">
        <MmpbsaTab lang={s.lang} onLog={s.appendLog} />
      </div>
    );
  },
  script: () => {
    const s = useStudio();
    return (
      <div className="gmx-panel p-4">
        <ScriptTab
          lang={s.lang}
          target={s.target}
          dryRunCommands={[]}
          onLog={s.appendLog}
          onExecuteCommands={s.handleExecuteCommands}
        />
      </div>
    );
  },
  mcp: () => {
    const s = useStudio();
    return (
      <div className="gmx-panel p-4">
        <McpStudioTab
          lang={s.lang}
          workDir={s.workDir}
          overview={s.overview}
          targetBadge={s.targetBadge}
          onExecuteCommands={s.handleExecuteCommands}
          onAppendLog={s.appendLog}
        />
      </div>
    );
  },
  terminal: () => {
    const s = useStudio();
    return (
      <TerminalJobsPanel
        workDir={s.workDir}
        overview={s.overview}
        target={s.target}
        theme={s.theme}
        targetBadge={s.targetBadge}
        logs={s.logs}
        activeJob={s.activeJob}
        isRunning={s.isRunning}
        onAppendLog={s.appendLog}
        onExecuteCommands={s.handleExecuteCommands}
        onClearLogs={s.clearLogs}
        onStopActiveJob={s.handleStopActiveJob}
      />
    );
  },
};

function applyPresetLayout(api: DockviewApi, preset: PresetId) {
  api.clear();

  const add = (id: PanelId, pos?: any) =>
    api.addPanel({
      id,
      component: id,
      title: PANEL_CATALOG[id].title,
      position: pos,
    });

  if (preset === "simulation") {
    const main = add("md");
    add("omni", { referencePanel: main });
    add("structure", { referencePanel: main });
    add("trajectory", { referencePanel: main });
    add("analysis", { referencePanel: main });
    add("editor", { referencePanel: main });
    add("viewer3d", { referencePanel: main });
    add("xvg", { referencePanel: main });
    main.api.setActive();

    const explorer = add("explorer", { referencePanel: main, direction: "left" });
    explorer.group.api.setSize({ width: 235 });

    const term = add("terminal", { referencePanel: main, direction: "below" });
    term.group.api.setSize({ height: 250 });
  } else if (preset === "viewer3d") {
    const v3d = add("viewer3d");
    const explorer = add("explorer", { referencePanel: v3d, direction: "left" });
    explorer.group.api.setSize({ width: 235 });
    v3d.api.setActive();
  } else if (preset === "analysis") {
    const xvg = add("xvg");
    const analysis = add("analysis", { referencePanel: xvg, direction: "left" });
    add("trajectory", { referencePanel: analysis });
    add("explorer", { referencePanel: analysis });
    analysis.api.setActive();
    analysis.group.api.setSize({ width: 420 });
    const term = add("terminal", { referencePanel: xvg, direction: "below" });
    term.group.api.setSize({ height: 170 });
  } else {
    // split: left workflow/editor + right 3D/XVG
    const left = add("md");
    add("editor", { referencePanel: left });
    add("explorer", { referencePanel: left });
    left.api.setActive();

    const right = add("viewer3d", { referencePanel: left, direction: "right" });
    add("xvg", { referencePanel: right });
    right.api.setActive();

    const term = add("terminal", { referencePanel: left, direction: "below" });
    term.group.api.setSize({ height: 175 });
  }
}

export const App: React.FC = () => {
  const [lang] = useState<Language>("zh");
  const [appearance, setAppearance] = useState(() => loadAppearanceSettings());
  const theme = appearance.theme;
  const setTheme = (next: ThemeMode) =>
    setAppearance((prev) => ({ ...prev, theme: next }));
  const [activePreset, setActivePreset] = useState<PresetId>("simulation");
  const [noticeExpanded, setNoticeExpanded] = useState(false);
  const [workDir, setWorkDir] = useState("./demo_run/full_e2e_test");
  const [overview, setOverview] = useState<WorkspaceOverview | null>(null);
  const [target, setTarget] = useState<ExecutionTarget>({ type: "Local" });
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<JobSnapshot | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const submitting = useRef(false);

  const [activeStructureFile, setActiveStructureFile] = useState("md.gro");
  const [activeEditorFile, setActiveEditorFile] = useState("em.mdp");
  const [activeXvgRequest, setActiveXvgRequest] = useState<{
    file: string;
    nonce: number;
  } | null>(null);

  const [panelMenuOpen, setPanelMenuOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [serverModalOpen, setServerModalOpen] = useState(false);
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [auditModal, setAuditModal] = useState<{
    open: boolean;
    maxwarn: number;
    onApproved: (() => void) | null;
  }>({ open: false, maxwarn: 0, onApproved: null });

  const dockApiRef = useRef<DockviewApi | null>(null);

  const [logs, setLogs] = useState<LogEntry[]>([
    {
      id: "init-1",
      timestamp: new Date().toLocaleTimeString(),
      stream: "system",
      text: "GROMACS Studio 自由停靠工作台已就绪：支持任意拖拽分屏、双击全屏、独立浮窗与真 WebGL 3D / ECharts 分析。",
    },
  ]);

  useEffect(() => {
    applyAppearanceSettings(appearance);
  }, [appearance]);

  const appendLog = useCallback((stream: "stdout" | "stderr" | "system", text: string) => {
    setLogs((prev) => [
      ...prev.slice(-400),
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
    } catch (err) {
      appendLog("stderr", `扫描工作区失败: ${err}`);
    }
  }, [workDir, appendLog]);

  useEffect(() => {
    refreshWorkspace();
  }, [refreshWorkspace]);

  // Keyboard Ctrl+K
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Poll active Tauri job
  useEffect(() => {
    if (!jobId || !isTauriRuntime()) return;
    let alive = true;
    let seenSeq = 0;

    const poll = async () => {
      try {
        const snap = await getJobStatus(jobId);
        if (!alive) return;
        setJob(snap);
        for (const entry of snap.log_tail) {
          if (entry.sequence > seenSeq) {
            seenSeq = entry.sequence;
            appendLog(entry.stream, entry.text);
          }
        }
        const finished = ["succeeded", "failed", "cancelled", "connection_lost"].includes(
          snap.status
        );
        if (finished) {
          setIsRunning(false);
          appendLog(
            snap.status === "succeeded" ? "system" : "stderr",
            `作业 ${snap.id.slice(0, 8)} 结束 [${snap.status}] exit=${snap.exit_code ?? "—"}`
          );
          refreshWorkspace();
          return;
        }
      } catch (err) {
        if (alive) {
          appendLog("stderr", `查询作业状态失败: ${err}`);
          setIsRunning(false);
        }
        return;
      }
      if (alive) setTimeout(poll, 450);
    };

    poll();
    return () => {
      alive = false;
    };
  }, [jobId, appendLog, refreshWorkspace]);

  const openOrFocusPanel = useCallback(
    (id: PanelId, opts?: { floating?: boolean }) => {
      const api = dockApiRef.current;
      if (!api) return;

      // 1. 若当前有任何分组处于全屏最大化，先退出最大化以确保目标面板在屏幕上可见
      if (api.hasMaximizedGroup?.()) {
        try {
          api.exitMaximizedGroup?.();
        } catch {}
      }

      const existing = api.getPanel(id);
      if (existing) {
        try {
          existing.group?.api.setActive();
          existing.api.setActive();
        } catch {}

        if (opts?.floating && existing.group?.api.location.type !== "floating") {
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          api.addFloatingGroup(existing, {
            width: Math.min(940, Math.round(vw * 0.7)),
            height: Math.min(680, Math.round(vh * 0.75)),
            x: Math.round(vw * 0.15),
            y: Math.round(vh * 0.12),
          });
        }
        return;
      }

      // 2. 若面板尚不存在，附着在主工作区参考面板后挂载
      const refPanel =
        api.getPanel("md") ||
        api.getPanel("omni") ||
        api.getPanel("viewer3d") ||
        api.getPanel("editor") ||
        api.panels[0];

      const panel = api.addPanel({
        id,
        component: id,
        title: PANEL_CATALOG[id].title,
        position: refPanel ? { referencePanel: refPanel } : undefined,
      });

      if (opts?.floating) {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        api.addFloatingGroup(panel, {
          width: Math.min(940, Math.round(vw * 0.7)),
          height: Math.min(680, Math.round(vh * 0.75)),
          x: Math.round(vw * 0.15),
          y: Math.round(vh * 0.12),
        });
      } else {
        try {
          panel.group?.api.setActive();
          panel.api.setActive();
        } catch {}
      }
    },
    []
  );

  const openStructureIn3D = useCallback(
    (file: string) => {
      setActiveStructureFile(file);
      openOrFocusPanel("viewer3d");
    },
    [openOrFocusPanel]
  );

  const openXvgInCanvas = useCallback(
    (file: string) => {
      setActiveXvgRequest({ file, nonce: Date.now() });
      openOrFocusPanel("xvg");
    },
    [openOrFocusPanel]
  );

  const openFileInEditor = useCallback(
    (file: string) => {
      setActiveEditorFile(file);
      openOrFocusPanel("editor");
    },
    [openOrFocusPanel]
  );

  const handlePickFolder = useCallback(async () => {
    setFolderModalOpen(true);
  }, []);

  const handleDryRun = useCallback(
    (cmds: CommandSpec[]) => {
      openOrFocusPanel("terminal");
      appendLog("system", `=== Dry-Run 预览 (${cmds.length} 步) ===`);
      cmds.forEach((c, idx) => {
        appendLog(
          "stdout",
          `[${idx + 1}] ${c.stdin ? `echo "${c.stdin.trim()}" | ` : ""}${c.program} ${c.args.join(" ")}`
        );
      });
    },
    [appendLog, openOrFocusPanel]
  );

  const handleExecuteCommands = useCallback(
    async (cmds: CommandSpec[]) => {
      if (cmds.length === 0) return;
      openOrFocusPanel("terminal");
      if (!isTauriRuntime()) {
        appendLog("stderr", "当前为浏览器预览模式，无法直接拉起本机进程；请在 Tauri 桌面端执行计算。");
        handleDryRun(cmds);
        return;
      }
      if (submitting.current || isRunning) {
        appendLog("stderr", "当前已有作业正在运行，请先等待完成或点击停止。");
        return;
      }
      submitting.current = true;
      try {
        setIsRunning(true);
        const id = await submitJob(target, workDir, cmds);
        setJobId(id);
        appendLog("system", `已提交后台作业 ${id.slice(0, 8)} (${cmds.length} 步)`);
      } catch (err) {
        setIsRunning(false);
        appendLog("stderr", `提交作业失败: ${err}`);
      } finally {
        submitting.current = false;
      }
    },
    [isRunning, target, workDir, appendLog, handleDryRun, openOrFocusPanel]
  );

  const handleStopActiveJob = useCallback(async () => {
    if (!jobId) return;
    try {
      await cancelJob(jobId);
      if (target.type === "LinuxSsh" && (!target.scheduler || target.scheduler === "direct")) {
        appendLog("system", `已终止本地 SSH 代理 (${jobId.slice(0, 8)})；请登录远端主机确认脱离会话子进程是否仍在运行。`);
      } else if (target.type === "Wsl2") {
        appendLog("system", `已终止本地 WSL 代理 (${jobId.slice(0, 8)})；请核查 WSL 会话内子进程状态。`);
      } else {
        appendLog("system", `已发送终止信号至作业 ${jobId.slice(0, 8)}`);
      }
    } catch (err) {
      appendLog("stderr", `终止失败: ${err}`);
    }
  }, [jobId, target, appendLog]);

  const requestMaxwarnAudit = useCallback((maxwarn: number, onApproved: () => void) => {
    setAuditModal({ open: true, maxwarn, onApproved });
  }, []);

  const targetBadge =
    target.type === "Local"
      ? "Local Windows"
      : target.type === "Wsl2"
      ? `WSL2 · ${target.distro}`
      : `SSH · ${target.username}@${target.host}${target.scheduler && target.scheduler !== "direct" ? ` (${target.scheduler})` : ""}`;

  const handleReady = (e: DockviewReadyEvent) => {
    dockApiRef.current = e.api;
    applyPresetLayout(e.api, "simulation");
  };

  const switchPreset = (preset: PresetId) => {
    setActivePreset(preset);
    if (dockApiRef.current) {
      applyPresetLayout(dockApiRef.current, preset);
    }
  };

  const currentThemeMeta =
    THEME_OPTIONS.find((item) => item.id === theme) ?? THEME_OPTIONS[0];

  const cycleTheme = () => {
    const idx = THEME_OPTIONS.findIndex((item) => item.id === theme);
    const next = THEME_OPTIONS[(idx + 1) % THEME_OPTIONS.length];
    setTheme(next.id);
  };

  const ctxValue: StudioContextValue = {
    lang,
    theme,
    workDir,
    overview,
    target,
    targetBadge,
    logs,
    activeJob: job,
    isRunning,
    activeStructureFile,
    activeEditorFile,
    activeXvgRequest,
    setActiveStructureFile,
    setActiveEditorFile,
    appendLog,
    clearLogs: () => setLogs([]),
    refreshWorkspace,
    handlePickFolder,
    handleDryRun,
    handleExecuteCommands,
    handleStopActiveJob,
    requestMaxwarnAudit,
    openOrFocusPanel,
    openStructureIn3D,
    openXvgInCanvas,
    openFileInEditor,
  };

  return (
    <StudioContext.Provider value={ctxValue}>
      <div
        className="h-screen w-screen flex flex-col overflow-hidden"
        style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-primary)" }}
      >
        {/* ── 极简专业顶栏 (44px，零冗余占位) ───────────────────────────── */}
        <header
          className="h-11 shrink-0 px-3 flex items-center justify-between gap-2 select-none"
          style={{
            backgroundColor: "var(--bg-panel)",
            borderBottom: "1px solid var(--border-subtle)",
          }}
        >
          {/* Brand + Workspace Picker */}
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex items-center gap-2 shrink-0">
              <div
                className="w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs tracking-tight"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--text-inverse)",
                }}
              >
                GS
              </div>
              <span className="font-semibold text-[13px] tracking-tight hidden sm:inline">
                GROMACS Studio
              </span>
            </div>

            <div
              className="h-4 w-px mx-1 hidden sm:block"
              style={{ backgroundColor: "var(--border-strong)" }}
            />

            <button
              type="button"
              onClick={handlePickFolder}
              title={`切换工作目录: ${workDir}`}
              className="gmx-btn gmx-btn-sm max-w-[260px] min-w-0 justify-start"
            >
              <FolderOpen className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--accent)" }} />
              <span className="truncate font-mono text-[11px]">{workDir}</span>
            </button>
            <button
              type="button"
              onClick={refreshWorkspace}
              title="刷新工作区"
              className="gmx-btn gmx-btn-sm px-2 shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Center: 4 One-Click Workspace Layout Presets */}
          <div
            className="hidden lg:flex items-center gap-1 p-0.5 rounded-lg shrink-0"
            style={{
              backgroundColor: "var(--bg-subtle)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            {(
              [
                { id: "simulation", label: "模拟工作流", icon: Activity },
                { id: "viewer3d", label: "3D 结构检视", icon: Box },
                { id: "analysis", label: "数据分析出图", icon: LineChart },
                { id: "split", label: "自由双屏", icon: Columns },
              ] as const
            ).map((p) => {
              const Icon = p.icon;
              const active = activePreset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => switchPreset(p.id)}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11.5px] font-medium transition"
                  style={{
                    backgroundColor: active ? "var(--bg-panel)" : "transparent",
                    color: active ? "var(--accent)" : "var(--text-secondary)",
                    boxShadow: active ? "var(--shadow-sm)" : "none",
                  }}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{p.label}</span>
                </button>
              );
            })}
          </div>

          {/* Right: Add Panel Menu, Pop-out 3D, Channel, 3-Theme Switcher */}
          <div className="flex items-center gap-1.5 shrink-0 relative">
            <button
              type="button"
              onClick={() => openOrFocusPanel("omni")}
              title="打开 GROMACS 90+ 官方全命令库与自定义命令行控制台"
              className="gmx-btn gmx-btn-sm inline-flex"
            >
              <Terminal className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
              全命令库 (90+)
            </button>

            <button
              type="button"
              onClick={() => openOrFocusPanel("viewer3d", { floating: true })}
              title="将 3D 分子视口弹出为独立自由浮窗"
              className="gmx-btn gmx-btn-sm hidden md:inline-flex"
            >
              <Box className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
              浮窗 3D
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setPanelMenuOpen((v) => !v)}
                className="gmx-btn gmx-btn-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                打开面板
              </button>

              {panelMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setPanelMenuOpen(false)}
                  />
                  <div
                    className="absolute right-0 mt-1.5 w-60 rounded-xl p-1.5 z-50 space-y-0.5"
                    style={{
                      backgroundColor: "var(--bg-panel)",
                      border: "1px solid var(--border-strong)",
                      boxShadow: "var(--shadow-md)",
                    }}
                  >
                    <div
                      className="px-2 py-1 text-[10.5px] font-semibold"
                      style={{ color: "var(--text-muted)" }}
                    >
                      打开或聚焦任意自由面板
                    </div>
                    {(Object.keys(PANEL_CATALOG) as PanelId[]).map((pid) => (
                      <div
                        key={pid}
                        className="flex items-center justify-between rounded-md hover:bg-[var(--bg-hover)] px-2 py-1 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            openOrFocusPanel(pid);
                            setPanelMenuOpen(false);
                          }}
                          className="flex-1 text-left"
                        >
                          {PANEL_CATALOG[pid].title}
                        </button>
                        <button
                          type="button"
                          title="以独立浮窗打开"
                          onClick={() => {
                            openOrFocusPanel(pid, { floating: true });
                            setPanelMenuOpen(false);
                          }}
                          className="p-1 rounded hover:bg-[var(--bg-active)]"
                          style={{ color: "var(--text-muted)" }}
                        >
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setServerModalOpen(true)}
              className="gmx-btn gmx-btn-sm"
              title="切换本地 / WSL2 / Linux SSH 计算通道"
            >
              <Server className="w-3.5 h-3.5" style={{ color: "var(--ok)" }} />
              <span className="hidden xl:inline">{targetBadge}</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setThemeMenuOpen((v) => !v)}
                title="切换 9 套科研主题、字体预设与全站字号 (12–26px)"
                className="gmx-btn gmx-btn-sm"
              >
                <Palette className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
                <span>{currentThemeMeta.label} ▾</span>
              </button>

              {themeMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setThemeMenuOpen(false)}
                  />
                  <div
                    className="absolute right-0 mt-1.5 w-72 rounded-xl p-2 z-50 space-y-2 max-h-[78vh] overflow-y-auto"
                    style={{
                      backgroundColor: "var(--bg-panel)",
                      border: "1px solid var(--border-strong)",
                      boxShadow: "var(--shadow-md)",
                    }}
                  >
                    <div
                      className="px-1.5 text-[11px] font-semibold"
                      style={{ color: "var(--text-muted)" }}
                    >
                      界面配色方案 (9 套：3 浅 / 6 暗)
                    </div>
                    <div className="grid grid-cols-1 gap-0.5">
                      {THEME_OPTIONS.map((opt) => {
                        const active = theme === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setTheme(opt.id)}
                            className="w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition hover:bg-[var(--bg-hover)]"
                            style={
                              active
                                ? {
                                    backgroundColor: "var(--accent-soft)",
                                    color: "var(--accent)",
                                  }
                                : undefined
                            }
                          >
                            <span
                              className="w-3 h-3 rounded-full shrink-0 border"
                              style={{
                                backgroundColor: opt.swatch,
                                borderColor: "var(--border-strong)",
                              }}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold leading-tight flex items-center justify-between gap-1">
                                <span>{opt.label}</span>
                                <span
                                  className="text-[10px] font-normal"
                                  style={{ color: "var(--text-muted)" }}
                                >
                                  {opt.polarity === "light" ? "浅" : "暗"}
                                </span>
                              </div>
                              <div
                                className="text-[10.5px] truncate"
                                style={{ color: "var(--text-muted)" }}
                              >
                                {opt.desc}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div
                      className="pt-2 space-y-2"
                      style={{ borderTop: "1px solid var(--border-subtle)" }}
                    >
                      <div>
                        <label className="gmx-label">字体预设 (Windows ClearType 原生渲染)</label>
                        <select
                          value={appearance.fontPreset}
                          onChange={(e) =>
                            setAppearance((prev) => ({ ...prev, fontPreset: e.target.value }))
                          }
                          className="gmx-select"
                        >
                          {FONT_PRESETS.map((fp) => (
                            <option key={fp.id} value={fp.id}>
                              {fp.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <div className="flex items-center justify-between text-[11px] mb-1">
                          <span style={{ color: "var(--text-secondary)" }}>全站字号缩放</span>
                          <button
                            type="button"
                            onClick={() =>
                              setAppearance((prev) => ({ ...prev, fontSize: DEFAULT_FONT_SIZE }))
                            }
                            className="font-mono hover:underline"
                            style={{ color: "var(--accent)" }}
                          >
                            {appearance.fontSize}px (复位)
                          </button>
                        </div>
                        <input
                          type="range"
                          min={MIN_FONT_SIZE}
                          max={MAX_FONT_SIZE}
                          step={1}
                          value={appearance.fontSize}
                          onChange={(e) =>
                            setAppearance((prev) => ({
                              ...prev,
                              fontSize: clampFontSize(Number(e.target.value)),
                            }))
                          }
                          className="w-full"
                        />
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* ── 100% 自由停靠 / 分屏 / 最大化 / 浮窗工作台（彻底告别死面板） ─── */}
        <main className="flex-1 min-h-0 w-full relative isolate z-0">
          <DockviewReact
            className="gmx-dockview w-full h-full"
            components={PANEL_COMPONENTS}
            rightHeaderActionsComponent={GroupHeaderActions}
            onReady={handleReady}
          />
        </main>

        {/* Default-collapsed single-line notice drawer (CapabilityNotice pattern) */}
        {noticeExpanded && (
          <div
            className="shrink-0 px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2"
            style={{
              backgroundColor: "var(--bg-panel)",
              borderTop: "1px solid var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            <span>
              <strong>能力边界提示：</strong>
              {isTauriRuntime()
                ? "当前为桌面端运行时，退出码 0 仅表示进程成功结束，不代表力场/系综/收敛科学校验已通过；请结合 .gro/.log 与平衡判据核查。"
                : "当前为浏览器预览模式（使用示例数据展示 UI），真实 GROMACS 计算请在 Tauri 桌面端执行。"}
              {" · "}默认 <code>-maxwarn 0</code>{" · "}区分「回滚（恢复 .bak）」与「复用（载入已有 .xvg/.gro）」。
            </span>
            <button
              type="button"
              onClick={() => setNoticeExpanded(false)}
              className="hover:underline shrink-0"
              style={{ color: "var(--accent)" }}
            >
              收起
            </button>
          </div>
        )}

        {/* ── 极简状态底栏 (24px) ─────────────────────────────────────────── */}
        <footer
          className="h-6 shrink-0 px-3 flex items-center justify-between text-[11px] font-mono"
          style={{
            backgroundColor: "var(--bg-subtle)",
            borderTop: "1px solid var(--border-subtle)",
            color: "var(--text-muted)",
          }}
        >
          <div className="flex items-center gap-3 truncate">
            <span>
              状态:{" "}
              <strong style={{ color: isRunning ? "var(--accent)" : "var(--ok)" }}>
                {isRunning
                  ? `运行中 (step=${job?.latest_step ?? "…"})`
                  : isTauriRuntime()
                  ? "桌面引擎就绪"
                  : "浏览器预览"}
              </strong>
            </span>
            <span>
              文件: .gro({overview?.gro_files?.length ?? 0}) · .xvg(
              {overview?.xvg_files?.length ?? 0}) · .mdp({overview?.mdp_files?.length ?? 0})
            </span>
            <button
              type="button"
              onClick={() => setNoticeExpanded((v) => !v)}
              className="hover:underline shrink-0"
              style={{ color: "var(--text-secondary)" }}
            >
              {noticeExpanded ? "隐藏边界提示" : "科学边界提示 ▾"}
            </button>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => openOrFocusPanel("terminal")}
              className="hover:underline flex items-center gap-1"
            >
              <Terminal className="w-3 h-3" />
              终端
            </button>
            <button
              type="button"
              onClick={() => openOrFocusPanel("omni")}
              className="hover:underline flex items-center gap-1"
            >
              <Terminal className="w-3 h-3" />
              全命令库
            </button>
            <button
              type="button"
              onClick={() => openOrFocusPanel("editor")}
              className="hover:underline flex items-center gap-1"
            >
              <FileCode2 className="w-3 h-3" />
              编辑器
            </button>
            <button
              type="button"
              onClick={() => switchPreset(activePreset)}
              className="hover:underline flex items-center gap-1"
              title="重置当前布局预设"
            >
              <LayoutGrid className="w-3 h-3" />
              重置布局
            </button>
          </div>
        </footer>

        {/* Modals */}
        <ServerChannelModal
          open={serverModalOpen}
          lang={lang}
          workDir={workDir}
          target={target}
          onChangeTarget={(newT) => {
            setTarget(newT);
            appendLog("system", `计算通道已切换至: ${newT.type}`);
          }}
          onOpenStructure3D={openStructureIn3D}
          onOpenXvg={openXvgInCanvas}
          onRefreshWorkspace={refreshWorkspace}
          onLog={appendLog}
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
              appendLog(
                "system",
                `已记录 -maxwarn ${auditModal.maxwarn} 放行理由至 ${manifestPath}`
              );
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
          onSelectTab={(tab: TabId) => {
            openOrFocusPanel(tab as PanelId);
          }}
          onOpenServerModal={() => setServerModalOpen(true)}
          onToggleTheme={cycleTheme}
        />

        <WorkspaceFolderModal
          open={folderModalOpen}
          currentWorkDir={workDir}
          onSelectWorkDir={(newDir) => {
            setWorkDir(newDir);
            appendLog("system", `已切换工作目录: ${newDir}`);
          }}
          onClose={() => setFolderModalOpen(false)}
        />
      </div>
    </StudioContext.Provider>
  );
};

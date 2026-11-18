import type { Language, TabId } from "../types/gromacs";

export const TAB_META: Record<
  TabId,
  { zh: string; en: string; shortZh: string; shortEn: string }
> = {
  md: {
    zh: "Part 1 · MD 全流程工作流",
    en: "Part 1 · MD Pipeline DAG",
    shortZh: "MD 流程",
    shortEn: "MD DAG",
  },
  structure: {
    zh: "Part 2 · 结构与拓扑工具 (13)",
    en: "Part 2 · Structure & Topology (13)",
    shortZh: "结构拓扑",
    shortEn: "Structure",
  },
  sampling: {
    zh: "Part 3 · MDP 与增强采样",
    en: "Part 3 · MDP & Enhanced Sampling",
    shortZh: "MDP/采样",
    shortEn: "Sampling",
  },
  trajectory: {
    zh: "Part 4 · 轨迹预处理与格式 (7)",
    en: "Part 4 · Trajectory & Formats (7)",
    shortZh: "轨迹处理",
    shortEn: "Trajectory",
  },
  analysis: {
    zh: "Part 5 · 轨迹分析与 XVG (19)",
    en: "Part 5 · Analysis & XVG Plotter (19)",
    shortZh: "分析绘图",
    shortEn: "Analysis",
  },
  mmpbsa: {
    zh: "Part 6 · MMPBSA 自由能",
    en: "Part 6 · MMPBSA Free Energy",
    shortZh: "MMPBSA",
    shortEn: "MMPBSA",
  },
  script: {
    zh: "Part 7 · 脚本与 SLURM 提交",
    en: "Part 7 · Scripts & SLURM",
    shortZh: "脚本/HPC",
    shortEn: "Scripts",
  },
  mcp: {
    zh: "AI Agent · MCP 工作室",
    en: "AI Agent · MCP Studio",
    shortZh: "MCP 接口",
    shortEn: "MCP AI",
  },
};

export const UI_TEXT: Record<Language, Record<string, string>> = {
  zh: {
    appTitle: "GROMACS Studio",
    subtitle: "Rust + Tauri 2 + WebGPU 分子动力学科研工作台",
    workspaceDir: "工作目录",
    refresh: "刷新扫描",
    serverChannel: "Linux / WSL2 通道",
    commandPalette: "命令面板 (Ctrl+K)",
    themeToggle: "切换主题",
    langToggle: "EN",
    dryRun: "Dry-Run 预览",
    runPipeline: "执行流程",
    viewportTitle: "3D 分子与 Z-切片视口",
    terminalTitle: "实时计算终端 & 审计日志",
    safetyBadge: "-maxwarn 0 科研安全护栏已启用",
    clearLogs: "清空日志",
    close: "关闭",
    confirm: "确认",
    cancel: "取消",
  },
  en: {
    appTitle: "GROMACS Studio",
    subtitle: "Rust + Tauri 2 + WebGPU Molecular Dynamics Workbench",
    workspaceDir: "Workspace",
    refresh: "Scan",
    serverChannel: "Linux / WSL2 Channel",
    commandPalette: "Command Palette (Ctrl+K)",
    themeToggle: "Theme",
    langToggle: "中文",
    dryRun: "Dry-Run CLI",
    runPipeline: "Run Pipeline",
    viewportTitle: "3D Molecule & Z-Slice Viewport",
    terminalTitle: "Live Compute Terminal & Audit Log",
    safetyBadge: "-maxwarn 0 Safety Guard Active",
    clearLogs: "Clear",
    close: "Close",
    confirm: "Confirm",
    cancel: "Cancel",
  },
};

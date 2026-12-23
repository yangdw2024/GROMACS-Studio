import React, { useMemo, useState } from "react";
import {
  Box,
  FileCode2,
  FileText,
  FolderOpen,
  LineChart,
  RefreshCw,
  Search,
  ChevronDown,
  ChevronRight,
  Database,
  ScrollText,
} from "lucide-react";
import type { WorkspaceOverview } from "../types/gromacs";

interface FileExplorerPanelProps {
  workDir: string;
  overview: WorkspaceOverview | null;
  onPickFolder: () => void;
  onRefresh: () => void;
  onOpenStructure3D: (fileName: string) => void;
  onOpenXvg: (fileName: string) => void;
  onOpenTextFile: (fileName: string) => void;
}

interface FileGroup {
  id: string;
  title: string;
  files: string[];
  kind: "3d" | "xvg" | "text" | "binary";
  icon: React.ComponentType<{ className?: string }>;
  badgeColor: string;
}

export const FileExplorerPanel: React.FC<FileExplorerPanelProps> = ({
  workDir,
  overview,
  onPickFolder,
  onRefresh,
  onOpenStructure3D,
  onOpenXvg,
  onOpenTextFile,
}) => {
  const [filter, setFilter] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const groups: FileGroup[] = useMemo(() => {
    if (!overview) return [];
    const q = filter.trim().toLowerCase();
    const match = (arr: string[]) =>
      q ? arr.filter((f) => f.toLowerCase().includes(q)) : arr;

    return [
      {
        id: "struct",
        title: "分子结构 (.pdb / .gro)",
        files: match([...(overview.pdb_files ?? []), ...(overview.gro_files ?? [])]),
        kind: "3d",
        icon: Box,
        badgeColor: "var(--accent)",
      },
      {
        id: "xvg",
        title: "分析曲线 (.xvg)",
        files: match(overview.xvg_files ?? []),
        kind: "xvg",
        icon: LineChart,
        badgeColor: "var(--ok)",
      },
      {
        id: "mdp",
        title: "模拟参数 (.mdp)",
        files: match(overview.mdp_files ?? []),
        kind: "text",
        icon: FileCode2,
        badgeColor: "var(--warn)",
      },
      {
        id: "top",
        title: "拓扑与索引 (.top / .itp / .ndx)",
        files: match([
          ...(overview.top_files ?? []),
          ...(overview.itp_files ?? []),
          ...(overview.ndx_files ?? []),
        ]),
        kind: "text",
        icon: FileText,
        badgeColor: "var(--text-secondary)",
      },
      {
        id: "log",
        title: "运行日志 (.log)",
        files: match(overview.log_files ?? []),
        kind: "text",
        icon: ScrollText,
        badgeColor: "var(--text-secondary)",
      },
      {
        id: "bin",
        title: "轨迹与二进制 (.tpr / .xtc / .edr)",
        files: match([
          ...(overview.tpr_files ?? []),
          ...(overview.xtc_files ?? []),
          ...(overview.edr_files ?? []),
        ]),
        kind: "binary",
        icon: Database,
        badgeColor: "var(--text-muted)",
      },
    ];
  }, [overview, filter]);

  const handleOpen = (group: FileGroup, fileName: string) => {
    if (group.kind === "3d") onOpenStructure3D(fileName);
    else if (group.kind === "xvg") onOpenXvg(fileName);
    else if (group.kind === "text") onOpenTextFile(fileName);
  };

  return (
    <div className="gmx-panel flex flex-col">
      {/* Header controls */}
      <div
        className="p-2.5 space-y-2 shrink-0"
        style={{ borderBottom: "1px solid var(--border-subtle)" }}
      >
        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={onPickFolder}
            title={workDir}
            className="gmx-btn gmx-btn-sm flex-1 min-w-0 justify-start"
          >
            <FolderOpen className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--accent)" }} />
            <span className="truncate font-mono text-[11px]">
              {workDir.split(/[/\\]/).filter(Boolean).pop() || workDir}
            </span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            title="刷新工作目录"
            className="gmx-btn gmx-btn-sm px-2 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="relative">
          <Search
            className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: "var(--text-muted)" }}
          />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="过滤文件..."
            className="gmx-input h-7 text-[11.5px]"
            style={{ paddingLeft: 30 }}
          />
        </div>
      </div>

      {/* File groups */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {groups.map((g) => {
          const Icon = g.icon;
          const isCollapsed = collapsed[g.id];
          return (
            <div key={g.id}>
              <button
                type="button"
                onClick={() =>
                  setCollapsed((prev) => ({ ...prev, [g.id]: !prev[g.id] }))
                }
                className="w-full flex items-center justify-between px-1.5 py-1 rounded text-[11px] font-semibold hover:bg-[var(--bg-hover)] transition"
                style={{ color: "var(--text-secondary)" }}
              >
                <span className="flex items-center gap-1.5 truncate">
                  {isCollapsed ? (
                    <ChevronRight className="w-3 h-3 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3 h-3 shrink-0" />
                  )}
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{g.title}</span>
                </span>
                <span
                  className="font-mono text-[10px] px-1.5 rounded-full"
                  style={{
                    backgroundColor: "var(--bg-subtle)",
                    color: "var(--text-muted)",
                  }}
                >
                  {g.files.length}
                </span>
              </button>

              {!isCollapsed && (
                <div className="mt-0.5 space-y-0.5 pl-3">
                  {g.files.length === 0 ? (
                    <div
                      className="px-2 py-1 text-[11px] italic"
                      style={{ color: "var(--text-muted)" }}
                    >
                      暂无文件
                    </div>
                  ) : (
                    g.files.map((file) => (
                      <button
                        key={file}
                        type="button"
                        onClick={() => handleOpen(g, file)}
                        title={
                          g.kind === "3d"
                            ? "点击在 3D 分子视口打开"
                            : g.kind === "xvg"
                            ? "点击在 XVG 分析画布绘制"
                            : g.kind === "text"
                            ? "点击在编辑器中查看/编辑"
                            : "二进制模拟产物"
                        }
                        className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded text-left font-mono text-[11.5px] hover:bg-[var(--bg-hover)] transition group"
                        style={{ color: "var(--text-primary)" }}
                      >
                        <span className="truncate">{file}</span>
                        {g.kind !== "binary" && (
                          <span
                            className="text-[10px] opacity-0 group-hover:opacity-100 shrink-0 transition"
                            style={{ color: g.badgeColor }}
                          >
                            {g.kind === "3d"
                              ? "3D"
                              : g.kind === "xvg"
                              ? "绘图"
                              : "编辑"}
                          </span>
                        )}
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div
        className="px-3 py-1.5 text-[10.5px] shrink-0"
        style={{
          borderTop: "1px solid var(--border-subtle)",
          color: "var(--text-muted)",
          backgroundColor: "var(--bg-subtle)",
        }}
      >
        点击 .gro/.pdb 看 3D · 点击 .xvg 画曲线 · 点击 .mdp/.log 编辑
      </div>
    </div>
  );
};

import React, { useEffect, useState } from "react";
import {
  Check,
  Folder,
  FolderOpen,
  FolderSearch,
  History,
  Layers,
  Sparkles,
  X,
} from "lucide-react";
import { inspectWorkspace, isTauriRuntime, pickFolder } from "../services/tauriBridge";
import type { WorkspaceOverview } from "../types/gromacs";

interface WorkspaceFolderModalProps {
  open: boolean;
  currentWorkDir: string;
  onSelectWorkDir: (dir: string) => void;
  onClose: () => void;
}

const PRESET_WORKSPACES = [
  {
    name: "完整二肽 MD 仿真测试区 (真实 ALA-ALA)",
    path: "D:/YDW/GROMACS-Studio/demo_run/full_e2e_test",
    desc: "含已生成的 processed.gro, newbox.gro, solv.gro, ions.gro, em.gro, nvt.gro, npt.gro, md.gro 与 .top, .mdp",
  },
  {
    name: "标准演示主工作区",
    path: "D:/YDW/GROMACS-Studio/demo_run",
    desc: "GROMACS Studio 默认演示工作目录",
  },
  {
    name: "项目根目录",
    path: "D:/YDW/GROMACS-Studio",
    desc: "包含 gromacs-2025.1 引擎与源码",
  },
];

const STORAGE_KEY = "gmx_studio_recent_workdirs";

export const WorkspaceFolderModal: React.FC<WorkspaceFolderModalProps> = ({
  open,
  currentWorkDir,
  onSelectWorkDir,
  onClose,
}) => {
  const [inputPath, setInputPath] = useState(currentWorkDir);
  const [previewOverview, setPreviewOverview] = useState<WorkspaceOverview | null>(null);
  const [recentDirs, setRecentDirs] = useState<string[]>([]);

  useEffect(() => {
    if (open) {
      setInputPath(currentWorkDir);
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) setRecentDirs(JSON.parse(raw));
      } catch {}
    }
  }, [open, currentWorkDir]);

  // Inspect path whenever input changes (debounced)
  useEffect(() => {
    if (!open || !inputPath.trim()) {
      setPreviewOverview(null);
      return;
    }
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        const ov = await inspectWorkspace(inputPath.trim());
        if (alive) setPreviewOverview(ov);
      } catch {
        if (alive) setPreviewOverview(null);
      }
    }, 250);

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [inputPath, open]);

  if (!open) return null;

  const handleConfirm = (targetPath: string) => {
    const clean = targetPath.trim().replace(/\\/g, "/").replace(/\/+$/, "");
    if (!clean) return;

    // Save to recents
    const updated = [clean, ...recentDirs.filter((d) => d !== clean)].slice(0, 8);
    setRecentDirs(updated);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {}

    onSelectWorkDir(clean);
    onClose();
  };

  const handleNativeBrowse = async () => {
    try {
      // 1. Try Tauri native picker if available
      if (isTauriRuntime()) {
        const picked = await pickFolder(inputPath || currentWorkDir);
        if (picked) {
          setInputPath(picked);
          handleConfirm(picked);
          return;
        }
      }

      // 2. Try modern Chromium File System Access API
      if ("showDirectoryPicker" in window) {
        try {
          const handle = await (window as any).showDirectoryPicker();
          if (handle?.name) {
            // Note: browser sandbox cannot always read full C:/ path from handle alone,
            // but we can prompt or append to current base
            const candidate = inputPath.includes("/")
              ? `${inputPath.slice(0, inputPath.lastIndexOf("/"))}/${handle.name}`
              : `D:/YDW/GROMACS-Studio/${handle.name}`;
            setInputPath(candidate);
          }
        } catch (e: any) {
          if (e.name !== "AbortError") {
            console.warn("DirectoryPicker error:", e);
          }
        }
      }
    } catch (e) {
      console.warn("Folder picker error:", e);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        className="relative w-full max-w-2xl rounded-2xl p-5 shadow-2xl flex flex-col gap-4 overflow-hidden"
        style={{
          backgroundColor: "var(--bg-panel)",
          border: "1px solid var(--border-strong)",
          color: "var(--text-primary)",
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center"
              style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
            >
              <FolderOpen className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold">工作目录切换与资源管理器</h2>
              <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                选择或输入本地模拟工作区目录，系统将自动索引所有结构、轨迹与能量文件
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Action Button Row */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleNativeBrowse}
            className="gmx-btn gmx-btn-primary"
            title="调用系统原生资源管理器文件夹选择框"
          >
            <FolderSearch className="w-4 h-4" />
            <span>打开系统文件选择器</span>
          </button>

          <button
            type="button"
            onClick={() => handleConfirm("D:/YDW/GROMACS-Studio/demo_run/full_e2e_test")}
            className="gmx-btn"
            title="一键切到完整测试通过的 ALA-ALA 二肽体系目录"
          >
            <Sparkles className="w-3.5 h-3.5" style={{ color: "var(--warn)" }} />
            <span>快速载入真实二肽测试体系</span>
          </button>
        </div>

        {/* Manual Input Box */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
            工作目录绝对路径 (支持 Windows 反斜杠 \ 或正斜杠 /)
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={inputPath}
              onChange={(e) => setInputPath(e.target.value)}
              placeholder="例如: D:/YDW/GROMACS-Studio/demo_run/full_e2e_test"
              className="gmx-input font-mono text-xs flex-1"
            />
            <button
              type="button"
              onClick={() => handleConfirm(inputPath)}
              className="gmx-btn gmx-btn-primary shrink-0 px-4"
            >
              <Check className="w-3.5 h-3.5" />
              确认切换
            </button>
          </div>
        </div>

        {/* Real-time Workspace Inspection Badge */}
        {previewOverview && (
          <div
            className="p-3 rounded-xl text-xs font-mono flex flex-wrap items-center gap-3"
            style={{
              backgroundColor: "var(--bg-subtle)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <span className="font-semibold text-[var(--ok)] flex items-center gap-1">
              <Check className="w-3.5 h-3.5" /> 已检测到有效文件:
            </span>
            <span>.gro ({previewOverview.gro_files?.length ?? 0})</span>
            <span>.pdb ({previewOverview.pdb_files?.length ?? 0})</span>
            <span>.top ({previewOverview.top_files?.length ?? 0})</span>
            <span>.mdp ({previewOverview.mdp_files?.length ?? 0})</span>
            <span>.tpr ({previewOverview.tpr_files?.length ?? 0})</span>
            <span>.xtc ({previewOverview.xtc_files?.length ?? 0})</span>
            <span>.xvg ({previewOverview.xvg_files?.length ?? 0})</span>
          </div>
        )}

        {/* Presets List */}
        <div className="space-y-2">
          <div className="text-xs font-semibold flex items-center gap-1.5" style={{ color: "var(--text-secondary)" }}>
            <Layers className="w-3.5 h-3.5" />
            <span>预设工作区 (点击直接切换)</span>
          </div>
          <div className="space-y-1.5 max-h-44 overflow-y-auto">
            {PRESET_WORKSPACES.map((p) => {
              const active = currentWorkDir.replace(/\\/g, "/") === p.path.replace(/\\/g, "/");
              return (
                <button
                  key={p.path}
                  type="button"
                  onClick={() => handleConfirm(p.path)}
                  className="w-full text-left p-2.5 rounded-xl border transition flex items-center justify-between gap-3"
                  style={{
                    backgroundColor: active ? "var(--bg-active)" : "var(--bg-subtle)",
                    borderColor: active ? "var(--accent)" : "var(--border-subtle)",
                  }}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-xs flex items-center gap-1.5">
                      <Folder className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
                      <span>{p.name}</span>
                      {active && (
                        <span
                          className="text-[10px] px-1.5 py-0.2 rounded font-mono font-medium"
                          style={{ backgroundColor: "var(--ok-soft)", color: "var(--ok)" }}
                        >
                          当前工作区
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[11px] truncate mt-0.5" style={{ color: "var(--text-secondary)" }}>
                      {p.path}
                    </div>
                  </div>
                  <span className="text-xs font-medium text-[var(--accent)] shrink-0">载入 →</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Recent History */}
        {recentDirs.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-semibold flex items-center gap-1.5" style={{ color: "var(--text-secondary)" }}>
              <History className="w-3.5 h-3.5" />
              <span>最近使用过的路径</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {recentDirs.map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => handleConfirm(dir)}
                  className="px-2 py-1 rounded-md text-[11px] font-mono border hover:border-[var(--accent)] transition"
                  style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)" }}
                >
                  {dir}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

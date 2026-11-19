import React from "react";
import { FolderOpen, CheckCircle2 } from "lucide-react";
import { pickFile } from "../services/tauriBridge";

export interface FilePathInputProps {
  label: string;
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  filterName?: string;
  extensions?: string[];
  workDir?: string;
  /** Optional list of known filenames in workspace to show an "exists" indicator */
  existingFiles?: string[];
  /** Optional extra action button(s) on the right */
  extraAction?: React.ReactNode;
  /** Optional flag prefix hint e.g. "-f", "-o", "-p" */
  flagHint?: string;
  disabled?: boolean;
}

export const FilePathInput: React.FC<FilePathInputProps> = ({
  label,
  value,
  onChange,
  placeholder,
  filterName = "All Files",
  extensions,
  workDir,
  existingFiles,
  extraAction,
  flagHint,
  disabled = false,
}) => {
  const baseName = value.split(/[/\\]/).pop() || value;
  const existsInWorkspace = Boolean(
    value && existingFiles && existingFiles.includes(baseName)
  );

  const handleBrowse = async () => {
    if (disabled) return;
    const picked = await pickFile({
      initialPath: workDir || undefined,
      filterName,
      extensions,
    });
    if (!picked) return;
    // If file is inside workDir, convert to clean relative filename for readability
    if (workDir) {
      const normWork = workDir.replace(/\\/g, "/").replace(/\/+$/, "");
      const normPicked = picked.replace(/\\/g, "/");
      if (normPicked.toLowerCase().startsWith(normWork.toLowerCase() + "/")) {
        onChange(normPicked.slice(normWork.length + 1));
        return;
      }
    }
    onChange(picked);
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-400 flex items-center gap-1.5 truncate">
          {flagHint && (
            <code className="px-1 py-0.2 rounded bg-slate-800/90 text-sky-300 text-[10px] font-mono">
              {flagHint}
            </code>
          )}
          <span className="truncate">{label}</span>
        </span>
        {existsInWorkspace && (
          <span
            title="工作目录中已检测到该文件"
            className="flex items-center gap-0.5 text-[10px] text-emerald-400 shrink-0"
          >
            <CheckCircle2 className="w-3 h-3" />
            已就绪
          </span>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="flex-1 min-w-0 rounded-lg bg-slate-950 border border-slate-700/90 focus:border-sky-500 focus:outline-none px-2.5 py-1.5 font-mono text-[11px] text-slate-100 placeholder:text-slate-600 disabled:opacity-50"
        />
        <button
          type="button"
          disabled={disabled}
          onClick={handleBrowse}
          title="浏览选择文件"
          className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] flex items-center gap-1 shrink-0 transition disabled:opacity-40"
        >
          <FolderOpen className="w-3.5 h-3.5 text-sky-400" />
          <span>浏览</span>
        </button>
        {extraAction}
      </div>
    </div>
  );
};

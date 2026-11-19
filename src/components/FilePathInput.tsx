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
  existingFiles?: string[];
  extraAction?: React.ReactNode;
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
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2 mb-1">
        <span
          className="text-[11.5px] font-medium flex items-center gap-1.5 min-w-0"
          style={{ color: "var(--text-secondary)" }}
        >
          {flagHint && (
            <code
              className="px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0"
              style={{
                backgroundColor: "var(--accent-soft)",
                color: "var(--accent)",
              }}
            >
              {flagHint}
            </code>
          )}
          <span className="truncate">{label}</span>
        </span>
        {existsInWorkspace && (
          <span
            title="工作目录中已检测到该文件"
            className="flex items-center gap-0.5 text-[10.5px] font-medium shrink-0"
            style={{ color: "var(--ok)" }}
          >
            <CheckCircle2 className="w-3 h-3" />
            已就绪
          </span>
        )}
      </div>
      <div className="flex items-center gap-1.5 min-w-0">
        <input
          type="text"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="gmx-input font-mono flex-1"
        />
        <button
          type="button"
          disabled={disabled}
          onClick={handleBrowse}
          title="浏览选择文件"
          className="gmx-btn shrink-0 px-2.5"
        >
          <FolderOpen className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
          <span>浏览</span>
        </button>
        {extraAction}
      </div>
    </div>
  );
};

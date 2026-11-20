import React, { useRef, useState } from "react";
import { FolderOpen, CheckCircle2, ChevronDown } from "lucide-react";
import { isTauriRuntime, pickFile } from "../services/tauriBridge";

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
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const baseName = value.split(/[/\\]/).pop() || value;
  const existsInWorkspace = Boolean(
    value && existingFiles && existingFiles.includes(baseName)
  );

  const handleBrowse = async () => {
    if (disabled) return;
    if (isTauriRuntime()) {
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
    } else {
      // In web browser: trigger native HTML file dialog
      fileInputRef.current?.click();
    }
  };

  const handleHtmlFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onChange(file.name);
    }
    // reset input so same file can be re-selected
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const acceptAttr = extensions ? extensions.map((ext) => `.${ext}`).join(",") : undefined;

  return (
    <div className="min-w-0 relative">
      <input
        ref={fileInputRef}
        type="file"
        accept={acceptAttr}
        className="hidden"
        onChange={handleHtmlFileChange}
      />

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

        {/* 快速选择工作区已检测文件下拉 */}
        {existingFiles && existingFiles.length > 0 && (
          <div className="relative">
            <button
              type="button"
              disabled={disabled}
              onClick={() => setDropdownOpen((v) => !v)}
              title="从工作区已检测文件中一键点选"
              className="gmx-btn shrink-0 px-2 text-xs"
            >
              <span className="hidden sm:inline">工作区文件</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>

            {dropdownOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setDropdownOpen(false)}
                />
                <div
                  className="absolute right-0 mt-1 w-56 max-h-52 overflow-y-auto rounded-xl p-1 z-50 shadow-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] space-y-0.5"
                >
                  <div className="px-2 py-1 text-[10.5px] font-semibold text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                    已检测到的体系文件 ({existingFiles.length})
                  </div>
                  {existingFiles.map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => {
                        onChange(f);
                        setDropdownOpen(false);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-[var(--bg-hover)] text-xs font-mono truncate transition"
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        <button
          type="button"
          disabled={disabled}
          onClick={handleBrowse}
          title="打开系统资源管理器选择本地文件"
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

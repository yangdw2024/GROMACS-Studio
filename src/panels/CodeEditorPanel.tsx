import React, { useEffect, useState } from "react";
import { FileCode2, RefreshCw, Save, Sparkles } from "lucide-react";
import { buildMdpFile, readFile, writeFile } from "../services/tauriBridge";

interface CodeEditorPanelProps {
  workDir: string;
  activeFile: string;
  onChangeFile: (file: string) => void;
  onLog: (stream: "stdout" | "stderr" | "system", text: string) => void;
  onRefreshWorkspace: () => void;
}

function joinPath(dir: string, file: string): string {
  if (!file) return dir;
  if (/^[a-zA-Z]:[\\/]/.test(file) || file.startsWith("/")) return file;
  return `${dir.replace(/[\\/]+$/, "")}/${file}`;
}

export const CodeEditorPanel: React.FC<CodeEditorPanelProps> = ({
  workDir,
  activeFile,
  onChangeFile,
  onLog,
  onRefreshWorkspace,
}) => {
  const [content, setContent] = useState("");
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(false);

  const loadCurrent = async (fileName: string) => {
    if (!fileName) return;
    setLoading(true);
    try {
      const txt = await readFile(joinPath(workDir, fileName));
      setContent(txt || `; 文件 ${fileName} 当前为空或处于浏览器预览模式\n`);
      setDirty(false);
    } catch (err) {
      setContent(`; 读取文件失败: ${err}\n`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeFile) {
      loadCurrent(activeFile);
    }
  }, [workDir, activeFile]);

  const handleSave = async () => {
    if (!activeFile) return;
    try {
      const fullPath = joinPath(workDir, activeFile);
      await writeFile(fullPath, content);
      setDirty(false);
      onLog("stdout", `已保存文件: ${fullPath}`);
      onRefreshWorkspace();
    } catch (err) {
      onLog("stderr", `保存失败 (${activeFile}): ${err}`);
    }
  };

  const handleInsertTemplate = async (kind: "em" | "nvt" | "npt" | "md") => {
    const txt = await buildMdpFile({
      kind,
      tempK: 300,
      nsteps: kind === "md" ? 500000 : 50000,
      dt: 0.002,
      tauT: 0.1,
    });
    setContent(txt);
    setDirty(true);
    onLog("system", `已加载标准 ${kind}.mdp 参数模板（点击保存写入磁盘）`);
  };

  return (
    <div className="gmx-panel flex flex-col">
      {/* Toolbar */}
      <div
        className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0"
        style={{
          borderBottom: "1px solid var(--border-subtle)",
          backgroundColor: "var(--bg-subtle)",
        }}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <FileCode2 className="w-4 h-4 shrink-0" style={{ color: "var(--accent)" }} />
          <input
            type="text"
            value={activeFile}
            onChange={(e) => onChangeFile(e.target.value)}
            placeholder="em.mdp / topol.top / md.log"
            className="gmx-input font-mono h-7 max-w-[240px]"
          />
          {dirty && (
            <span
              className="text-[11px] font-medium shrink-0"
              style={{ color: "var(--warn)" }}
            >
              ● 未保存
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {(["em", "nvt", "npt", "md"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                onChangeFile(`${k}.mdp`);
                handleInsertTemplate(k);
              }}
              className="gmx-btn gmx-btn-sm"
              title={`生成标准 ${k}.mdp 模板`}
            >
              <Sparkles className="w-3 h-3" style={{ color: "var(--warn)" }} />
              {k.toUpperCase()} 模板
            </button>
          ))}
          <button
            type="button"
            onClick={() => loadCurrent(activeFile)}
            className="gmx-btn gmx-btn-sm"
            title="从磁盘重新加载"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
            重载
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="gmx-btn gmx-btn-sm gmx-btn-primary"
          >
            <Save className="w-3.5 h-3.5" />
            保存
          </button>
        </div>
      </div>

      {/* Code Area */}
      <textarea
        value={content}
        onChange={(e) => {
          setContent(e.target.value);
          setDirty(true);
        }}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
            e.preventDefault();
            handleSave();
          }
        }}
        spellCheck={false}
        className="flex-1 w-full p-4 font-mono text-[12.5px] leading-relaxed resize-none focus:outline-none"
        style={{
          backgroundColor: "var(--bg-code)",
          color: "var(--text-primary)",
        }}
      />

      <div
        className="px-3 py-1 text-[11px] font-mono flex items-center justify-between shrink-0"
        style={{
          borderTop: "1px solid var(--border-subtle)",
          backgroundColor: "var(--bg-subtle)",
          color: "var(--text-muted)",
        }}
      >
        <span className="truncate">{joinPath(workDir, activeFile)}</span>
        <span className="shrink-0">
          {content.split("\n").length} 行 · Ctrl+S 快速保存
        </span>
      </div>
    </div>
  );
};

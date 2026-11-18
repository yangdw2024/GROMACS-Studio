import React, { useEffect, useState } from "react";
import {
  Copy,
  Download,
  FileCode2,
  FolderOpen,
  Play,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import type { CommandSpec, ExecutionTarget, Language } from "../types/gromacs";
import {
  getScriptTemplate,
  ScriptType,
  TEMPLATE_LIST,
} from "../services/scriptTemplates";
import { pickFile } from "../services/tauriBridge";

interface ScriptTabProps {
  lang: Language;
  target: ExecutionTarget;
  dryRunCommands: CommandSpec[];
  onExecuteCommands: (cmds: CommandSpec[]) => void;
  onLog: (stream: "stdout" | "stderr" | "system", text: string) => void;
}

export const ScriptTab: React.FC<ScriptTabProps> = ({
  lang,
  target,
  dryRunCommands,
  onExecuteCommands,
  onLog,
}) => {
  const [scriptType, setScriptType] = useState<ScriptType>("Shell 命令");
  const [scriptText, setScriptText] = useState<string>(() =>
    getScriptTemplate("Shell 命令", "full_md", "gmx")
  );
  const [activeTemplate, setActiveTemplate] = useState<string>("full_md");

  useEffect(() => {
    if (dryRunCommands.length > 0) {
      const isPs = scriptType.includes("PowerShell");
      const lines = dryRunCommands.map(
        (c) =>
          `# ${c.description}\n` +
          (isPs ? `& $GMX ${c.args.join(" ")}` : `\${GMX} ${c.args.join(" ")}`)
      );
      setScriptText(
        `# 从工作流导出的 Dry-Run 批处理脚本 (${dryRunCommands.length} 步)\n\n` +
          lines.join("\n\n")
      );
    }
  }, [dryRunCommands, scriptType]);

  const loadTemplate = (key: string) => {
    setActiveTemplate(key);
    const content = getScriptTemplate(scriptType, key, "gmx");
    setScriptText(content);
    onLog("system", `已载入流程模板: ${key} (${scriptType})`);
  };

  const handleTypeChange = (newType: ScriptType) => {
    setScriptType(newType);
    if (activeTemplate) {
      setScriptText(getScriptTemplate(newType, activeTemplate, "gmx"));
    }
  };

  const handleLoadFile = async () => {
    const path = await pickFile({
      filterName: "脚本文件",
      extensions: ["sh", "ps1", "bat", "txt"],
    });
    if (path) {
      onLog("system", `从本地加载脚本: ${path}`);
    }
  };

  const handleSaveFile = () => {
    const ext = scriptType.includes("PowerShell")
      ? "ps1"
      : scriptType.includes("Batch")
      ? "bat"
      : "sh";
    const blob = new Blob([scriptText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gmx_workflow.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
    onLog("system", `脚本已保存为 gmx_workflow.${ext}`);
  };

  const handleRunScript = () => {
    const isPs = scriptType.includes("PowerShell");
    const isBat = scriptType.includes("Batch");
    const program = isPs ? "powershell" : isBat ? "cmd" : "bash";
    const args = isPs
      ? ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", scriptText]
      : isBat
      ? ["/C", scriptText]
      : ["-c", scriptText];

    onExecuteCommands([
      {
        program,
        args,
        stdin: null,
        description: `自定义脚本执行 (${scriptType})`,
      },
    ]);
  };

  return (
    <div className="space-y-3.5 text-xs">
      {/* Top Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl border border-slate-800 bg-slate-900/80">
        <div className="flex items-center gap-2">
          <span className="text-slate-400 font-medium">
            {lang === "zh" ? "脚本类型:" : "Script Type:"}
          </span>
          <select
            value={scriptType}
            onChange={(e) => handleTypeChange(e.target.value as ScriptType)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 font-mono text-xs focus:border-sky-500 focus:outline-none"
          >
            <option value="Shell 命令">Shell 命令 (Linux / WSL2)</option>
            <option value="PowerShell (.ps1)">PowerShell (.ps1)</option>
            <option value="Batch (.bat)">Batch (.bat)</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleLoadFile}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center gap-1.5 transition"
          >
            <FolderOpen className="w-3.5 h-3.5 text-sky-400" />
            <span>{lang === "zh" ? "加载脚本" : "Load"}</span>
          </button>

          <button
            onClick={handleSaveFile}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center gap-1.5 transition"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span>{lang === "zh" ? "保存脚本" : "Save"}</span>
          </button>

          <button
            onClick={() => setScriptText("")}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 flex items-center gap-1.5 transition"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
            <span>{lang === "zh" ? "清空" : "Clear"}</span>
          </button>

          <button
            onClick={handleRunScript}
            className="px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold flex items-center gap-1.5 transition shadow-sm"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{lang === "zh" ? "运行脚本" : "Run Script"}</span>
          </button>
        </div>
      </div>

      {/* 14 Built-in Scientific Workflow Templates (3 Rows matching PyQt5) */}
      <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-900/60 space-y-2.5">
        <div className="flex items-center justify-between text-slate-300 text-[11px] font-medium">
          <span className="flex items-center gap-1.5 text-sky-300">
            <Sparkles className="w-3.5 h-3.5" />
            {lang === "zh"
              ? "内置 14 套标准与科研流程模板 (点击即时载入编辑器)"
              : "14 Standard & Scientific Workflow Templates"}
          </span>
          <span className="text-slate-500 font-mono">
            {target.type === "Local" ? "Local Windows" : target.type}
          </span>
        </div>

        {/* Row 1: Basic */}
        <div className="flex flex-wrap items-center gap-1.5">
          {TEMPLATE_LIST.slice(0, 5).map((t) => (
            <button
              key={t.key}
              onClick={() => loadTemplate(t.key)}
              className={`px-3 py-1.5 rounded-lg border text-[11px] font-medium transition ${
                activeTemplate === t.key
                  ? "bg-sky-500/20 border-sky-500 text-sky-200"
                  : "bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700 hover:text-slate-100"
              }`}
            >
              {lang === "zh" ? t.nameZh : t.nameEn}
            </button>
          ))}
        </div>

        {/* Row 2: Analysis */}
        <div className="flex flex-wrap items-center gap-1.5">
          {TEMPLATE_LIST.slice(5, 10).map((t) => (
            <button
              key={t.key}
              onClick={() => loadTemplate(t.key)}
              className={`px-3 py-1.5 rounded-lg border text-[11px] font-medium transition ${
                activeTemplate === t.key
                  ? "bg-amber-500/20 border-amber-500 text-amber-200"
                  : "bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700 hover:text-slate-100"
              }`}
            >
              {lang === "zh" ? t.nameZh : t.nameEn}
            </button>
          ))}
        </div>

        {/* Row 3: Deep Research ClFFCl Series */}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {TEMPLATE_LIST.slice(10).map((t) => (
            <button
              key={t.key}
              onClick={() => loadTemplate(t.key)}
              className={`px-3 py-1.5 rounded-lg border text-[11px] font-medium transition ${
                activeTemplate === t.key
                  ? "bg-purple-500/20 border-purple-500 text-purple-200"
                  : "bg-slate-950/70 border-slate-800 text-purple-300/90 hover:border-purple-600/50"
              }`}
            >
              {lang === "zh" ? t.nameZh : t.nameEn}
            </button>
          ))}

          <button
            onClick={() => onLog("system", "自定义模板管理：支持用户持久化保存任意自定义批处理流程")}
            className="px-3 py-1.5 rounded-lg bg-indigo-600/20 border border-indigo-500/40 text-indigo-300 hover:bg-indigo-600/30 text-[11px] font-medium ml-auto"
          >
            {lang === "zh" ? "管理自定义模板" : "Manage Templates"}
          </button>
        </div>
      </div>

      {/* Script Editor Area */}
      <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden flex flex-col">
        <div className="px-3.5 py-2 border-b border-slate-800/80 bg-slate-900/70 flex items-center justify-between text-[11px] text-slate-400">
          <div className="flex items-center gap-2">
            <FileCode2 className="w-3.5 h-3.5 text-sky-400" />
            <span className="font-semibold text-slate-200">
              {lang === "zh" ? "脚本代码编辑与命令编排" : "Script Code & Pipeline Editor"}
            </span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
              {scriptType}
            </span>
          </div>
          <button
            onClick={() => {
              navigator.clipboard.writeText(scriptText);
              onLog("system", "脚本已复制到剪贴板");
            }}
            className="flex items-center gap-1 hover:text-slate-200 transition"
          >
            <Copy className="w-3 h-3" />
            <span>{lang === "zh" ? "复制脚本" : "Copy"}</span>
          </button>
        </div>

        <textarea
          rows={16}
          value={scriptText}
          onChange={(e) => setScriptText(e.target.value)}
          spellCheck={false}
          className="w-full bg-slate-950 p-4 font-mono text-[12px] leading-relaxed text-sky-100 selection:bg-sky-500/30 focus:outline-none resize-y"
          placeholder="# 在上方点击模板快速填入，或直接编写自定义命令..."
        />
      </div>
    </div>
  );
};

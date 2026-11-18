import React, { useEffect, useState } from "react";
import { Bot, Check, Copy, Cpu } from "lucide-react";
import type { Language } from "../types/gromacs";
import { getMcpClientConfig } from "../services/tauriBridge";

interface McpStudioTabProps {
  lang: Language;
}

const MCP_TOOLS = [
  { name: "inspect_workspace", desc: "扫描 .gro/.top/.mdp/.ndx/.log 文件并检测 SA 断点循环" },
  { name: "validate_structure_and_log", desc: "物理校验 .gro 盒子与 md.log (含 NPT 压强波动豁免)" },
  { name: "build_md_pipeline_dry_run", desc: "生成全流程 Dry-Run 命令并强制 -maxwarn 校验" },
  { name: "check_grompp_safety", desc: "执行 -maxwarn 0 安全策略并记录至 simulation_manifest.json" },
  { name: "parse_ndx_and_convert_mmpbsa", desc: "解析 .ndx 索引分组并换算 ps -> 1-based MMPBSA 帧" },
  { name: "preview_gro_structure", desc: "提取原子坐标与盒子矢量供 AI 或 WebGPU 视口检查" },
  { name: "build_remote_ssh_command", desc: "生成 POSIX 安全转义的 Linux HPC SSH 远程执行命令" },
  { name: "build_analysis_tool_command", desc: "构建 19 项 GROMACS 轨迹分析工具命令行" },
];

export const McpStudioTab: React.FC<McpStudioTabProps> = ({ lang }) => {
  const [configJson, setConfigJson] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    getMcpClientConfig().then(setConfigJson);
  }, []);

  const copyConfig = () => {
    navigator.clipboard.writeText(configJson);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="font-semibold text-slate-200 flex items-center gap-2">
            <Bot className="w-4 h-4 text-sky-400" />
            <span>
              {lang === "zh"
                ? "AI Agent MCP 服务器工作室 (基于官方 Rust rmcp SDK · stdio)"
                : "AI Agent MCP Studio (Rust rmcp SDK · stdio transport)"}
            </span>
          </div>
          <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono text-[10px]">
            8 Tools Ready
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {MCP_TOOLS.map((t) => (
            <div
              key={t.name}
              className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 flex items-start gap-2"
            >
              <Cpu className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-mono font-semibold text-slate-100">{t.name}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">{t.desc}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="pt-2 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-slate-300 font-medium">
              {lang === "zh"
                ? "Antigravity / Claude Desktop / Cursor MCP 接入配置 (mcpServers JSON)"
                : "Antigravity / Claude Desktop / Cursor MCP Config JSON"}
            </span>
            <button
              onClick={copyConfig}
              className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 flex items-center gap-1"
            >
              {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              {copied ? "Copied" : "Copy JSON"}
            </button>
          </div>
          <pre className="rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-sky-200 overflow-x-auto">
            {configJson}
          </pre>
        </div>
      </div>
    </div>
  );
};

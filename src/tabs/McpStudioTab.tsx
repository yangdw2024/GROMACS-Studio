import React, { useEffect, useState } from "react";
import { Bot, Check, Copy, Cpu } from "lucide-react";
import type { Language } from "../types/gromacs";
import { getMcpClientConfig } from "../services/tauriBridge";

interface McpStudioTabProps {
  lang: Language;
}

const MCP_TOOLS = [
  { name: "submit_mdrun", desc: "在已配置的本地或 Linux SSH 工作目录启动 GROMACS" },
  { name: "gromacs_job_status", desc: "查询阶段、最新进度步和日志" },
  { name: "cancel_gromacs_job", desc: "停止当前 MCP 会话提交的本地/通道进程" },
  { name: "gromacs_job_report", desc: "读取结束时间、退出码和日志证据" },
  { name: "inspect_workspace", desc: "扫描 .gro/.top/.mdp/.ndx/.log 文件并检测 SA 断点循环" },
  { name: "validate_structure_and_log", desc: "物理校验 .gro 盒子与 md.log (含 NPT 压强波动豁免)" },
  { name: "build_md_pipeline_dry_run", desc: "生成全流程 Dry-Run 命令并强制 -maxwarn 校验" },
  { name: "check_grompp_safety", desc: "执行 -maxwarn 0 安全策略并记录至 simulation_manifest.json" },
  { name: "parse_ndx_and_convert_mmpbsa", desc: "解析 .ndx 索引分组并换算 ps -> 1-based MMPBSA 帧" },
  { name: "preview_gro_structure", desc: "提取原子坐标与盒子矢量供 AI 或 WebGPU 视口检查" },
  { name: "build_remote_ssh_command", desc: "生成 POSIX 安全转义的 Linux HPC SSH 远程执行命令" },
  { name: "build_analysis_tool_command", desc: "为支持的 GROMACS 分析工具生成命令" },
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
      <div className="gmx-section space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div
            className="font-semibold flex items-center gap-2"
            style={{ color: "var(--text-primary)" }}
          >
            <Bot className="w-4 h-4 shrink-0" style={{ color: "var(--accent)" }} />
            <span>
              {lang === "zh"
                ? "AI Agent MCP 服务器工作室 (基于官方 Rust rmcp SDK · stdio)"
                : "AI Agent MCP Studio (Rust rmcp SDK · stdio transport)"}
            </span>
          </div>
        </div>
        <p style={{ color: "var(--text-secondary)" }}>
          {lang === "zh"
            ? "提交计算前，请在 MCP 客户端设置 GMX_STUDIO_JOB_PROFILE。作业由启动该服务的 MCP 会话管理。"
            : "Set GMX_STUDIO_JOB_PROFILE in the MCP client before submitting. The MCP session manages its own jobs."}
        </p>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-2">
          {MCP_TOOLS.map((t) => (
            <div
              key={t.name}
              className="rounded-lg p-2.5 flex items-start gap-2"
              style={{
                backgroundColor: "var(--bg-panel)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <Cpu className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: "var(--accent)" }} />
              <div className="min-w-0">
                <div
                  className="font-mono font-semibold truncate"
                  style={{ color: "var(--text-primary)" }}
                >
                  {t.name}
                </div>
                <div className="text-[11px] mt-0.5" style={{ color: "var(--text-secondary)" }}>
                  {t.desc}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="pt-2 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium" style={{ color: "var(--text-secondary)" }}>
              {lang === "zh"
                ? "Antigravity / Claude Desktop / Cursor MCP 接入配置 (mcpServers JSON)"
                : "Antigravity / Claude Desktop / Cursor MCP Config JSON"}
            </span>
            <button type="button" onClick={copyConfig} className="gmx-btn gmx-btn-sm">
              {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              {copied ? "Copied" : "Copy JSON"}
            </button>
          </div>
          <pre
            className="rounded-xl p-3 font-mono text-[11px] overflow-x-auto"
            style={{
              backgroundColor: "var(--bg-code)",
              border: "1px solid var(--border-subtle)",
              color: "var(--text-primary)",
            }}
          >
            {configJson}
          </pre>
        </div>
      </div>
    </div>
  );
};

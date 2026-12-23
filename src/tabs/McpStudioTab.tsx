import React, { useEffect, useState } from "react";
import {
  Bot,
  Check,
  Copy,
  Cpu,
  Download,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wrench,
} from "lucide-react";
import type {
  AiCliBridgeInfo,
  CommandSpec,
  Language,
  WorkspaceOverview,
} from "../types/gromacs";
import {
  buildDiagnosticPrompt,
  buildResumeMdrun,
  detectAiCliBridges,
  getMcpClientConfig,
  isTauriRuntime,
  probeEnvironment,
  readManifest,
  readMdTelemetry,
  runAiCliBridge,
  runOpenAiCompatibleChat,
  validateAiEndpoint,
} from "../services/tauriBridge";
import { triggerTextDownload } from "../utils/chartTheme";

interface McpStudioTabProps {
  lang: Language;
  workDir?: string;
  overview?: WorkspaceOverview | null;
  targetBadge?: string;
  onExecuteCommands?: (cmds: CommandSpec[]) => void;
  onAppendLog?: (stream: "stdout" | "stderr" | "system", text: string) => void;
}

type AiWorkspaceMode = "prompt_handoff" | "cli_bridge" | "mcp_tools";

// Exact 1:1 parity with all 14 tools exposed by `crates/gmx-mcp/src/lib.rs`
const MCP_TOOLS = [
  { name: "submit_mdrun", desc: "在已配置的本地或 Linux SSH 工作目录启动 GROMACS" },
  { name: "gromacs_job_status", desc: "查询阶段、最新进度步和日志" },
  { name: "list_gromacs_jobs", desc: "列出全部活动与历史持久化的 GROMACS 作业" },
  { name: "cancel_gromacs_job", desc: "停止当前 MCP 会话提交的本地/通道进程" },
  { name: "gromacs_job_report", desc: "读取结束时间、退出码和日志证据" },
  { name: "generate_scientific_report", desc: "联合执行证据与 .gro/md.log 校验生成可溯源科研报告" },
  { name: "inspect_workspace", desc: "扫描 .gro/.top/.mdp/.ndx/.log 文件并检测 SA 断点循环" },
  { name: "validate_structure_and_log", desc: "物理校验 .gro 盒子与 md.log (含 NPT 压强波动豁免)" },
  { name: "build_md_pipeline_dry_run", desc: "生成全流程 Dry-Run 命令并强制 -maxwarn 校验" },
  { name: "check_grompp_safety", desc: "执行 -maxwarn 0 安全策略并记录至 simulation_manifest.json" },
  { name: "parse_ndx_and_convert_mmpbsa", desc: "解析 .ndx 索引分组并换算 ps -> 1-based MMPBSA 帧" },
  { name: "preview_gro_structure", desc: "提取原子坐标与盒子矢量供 AI 或 WebGPU 视口检查" },
  { name: "build_remote_ssh_command", desc: "生成 POSIX 安全转义的 Linux HPC SSH 远程执行命令" },
  { name: "build_analysis_tool_command", desc: "为支持的 GROMACS 分析工具生成命令" },
];

export const McpStudioTab: React.FC<McpStudioTabProps> = ({
  lang,
  workDir = ".",
  overview = null,
  targetBadge = "Local",
  onExecuteCommands,
  onAppendLog,
}) => {
  const [mode, setMode] = useState<AiWorkspaceMode>("prompt_handoff");
  const [configJson, setConfigJson] = useState("");
  const [copied, setCopied] = useState(false);

  // Prompt Handoff & AI Diagnostics state
  const [userQuestion, setUserQuestion] = useState("");
  const [xvgStatsInput, setXvgStatsInput] = useState("");
  const [readyPrompt, setReadyPrompt] = useState("");
  const [promptCopied, setPromptCopied] = useState(false);
  const [pastedReply, setPastedReply] = useState("");
  const [aiResponse, setAiResponse] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Local AI CLI bridges (strictly read-only PATH detection)
  const [bridges, setBridges] = useState<AiCliBridgeInfo[]>([]);
  const [selectedCli, setSelectedCli] = useState<"codex" | "claude" | "gemini">("codex");

  // Optional OpenAI-compatible HTTPS endpoint (key kept in RAM only, NEVER persisted)
  const [showApiConfig, setShowApiConfig] = useState(false);
  const [endpointUrl, setEndpointUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [modelName, setModelName] = useState("");
  const [endpointStatus, setEndpointStatus] = useState<string | null>(null);

  // Action Preview (explicit human confirmation before executing any suggested action)
  const [pendingAction, setPendingAction] = useState<CommandSpec | null>(null);

  useEffect(() => {
    getMcpClientConfig().then(setConfigJson);
    detectAiCliBridges().then(setBridges).catch(() => setBridges([]));
  }, []);

  const copyConfig = () => {
    navigator.clipboard.writeText(configJson);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const assembleContextPrompt = async (taskKind: "diagnose" | "lincs_nan" | "optimize") => {
    setStatusError(null);
    setBusy(true);
    try {
      const env = await probeEnvironment();
      const envSummary = `Target=${targetBadge}; OS=${env.os}/${env.arch}; Threads=${env.cpu_threads}; PATH gmx=${env.detected_gmx ?? "not_detected"}`;
      let manifestJson: string | null = null;
      try {
        manifestJson = await readManifest(workDir);
      } catch {
        manifestJson = null;
      }
      const logFile = overview?.log_files?.includes("md.log")
        ? "md.log"
        : overview?.log_files?.[0] || "md.log";
      let telemetrySummary = "未找到可读 md.log，请结合手动粘贴的日志片段诊断。";
      try {
        const sep = workDir.includes("\\") ? "\\" : "/";
        const snap = await readMdTelemetry(
          `${workDir.replace(/[/\\]+$/, "")}${sep}${logFile}`,
          0,
          300
        );
        telemetrySummary = [
          `Log=${snap.file_path} mode=${snap.mode} step=${snap.latest_step ?? "—"} time_ps=${snap.latest_time_ps ?? "—"}`,
          `Temp_K=${snap.temperature ?? "—"} Press_bar=${snap.pressure ?? "—"} Density=${snap.density ?? "—"} Volume=${snap.volume ?? "—"}`,
          `Perf_ns_day=${snap.performance_ns_per_day ?? "—"} ETA=${snap.eta_text ?? "—"} LINCS=${snap.lincs_warning_count}`,
          `NonFinite=${snap.has_non_finite} Fatal=${snap.has_fatal_error} Finished=${snap.finished}`,
          snap.alerts.length > 0
            ? `Alerts:\n${snap.alerts.map((a) => `- [${a.severity}] ${a.code}: ${a.message}`).join("\n")}`
            : "Alerts: none",
        ].join("\n");
      } catch {
        /* keep fallback note */
      }

      const built = await buildDiagnosticPrompt({
        taskKind,
        envSummary,
        manifestJson,
        telemetrySummary,
        xvgStats: xvgStatsInput.trim() || null,
        userQuestion: userQuestion.trim() || null,
      });
      setReadyPrompt(built);
      return built;
    } catch (err) {
      setStatusError(String(err));
      return "";
    } finally {
      setBusy(false);
    }
  };

  const handleRunCli = async () => {
    setStatusError(null);
    const prompt = readyPrompt.trim() || (await assembleContextPrompt("diagnose"));
    if (!prompt) return;
    setBusy(true);
    try {
      const reply = await runAiCliBridge(selectedCli, prompt, 120);
      setAiResponse(reply);
      onAppendLog?.("system", `AI CLI (${selectedCli}) 已返回诊断结果`);
    } catch (err) {
      setStatusError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRunEndpoint = async () => {
    setStatusError(null);
    const prompt = readyPrompt.trim() || (await assembleContextPrompt("diagnose"));
    if (!prompt) return;
    setBusy(true);
    try {
      const reply = await runOpenAiCompatibleChat({
        endpointUrl: endpointUrl.trim(),
        apiKey: apiKey.trim(),
        model: modelName.trim(),
        prompt,
        timeoutSecs: 90,
      });
      setAiResponse(reply);
    } catch (err) {
      setStatusError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExportReport = () => {
    const content = [
      "# GROMACS-Studio AI 诊断报告",
      "",
      `- 时间：${new Date().toISOString()}`,
      `- 计算通道：${targetBadge}`,
      `- 运行模式：${isTauriRuntime() ? "Desktop Runtime" : "Browser Preview"}`,
      "",
      "## 诊断提示词上下文",
      "",
      readyPrompt || "（未生成）",
      "",
      "## AI 诊断回复（纯文本安全存档，不代表自动执行）",
      "",
      aiResponse || pastedReply || "（暂无）",
      "",
    ].join("\n");
    triggerTextDownload(`gmx_ai_diagnosis_${Date.now()}.md`, content, "text/markdown;charset=utf-8");
  };

  const prepareResumeSuggestion = async () => {
    try {
      const cmd = await buildResumeMdrun("md", "gmx");
      setPendingAction(cmd);
    } catch (err) {
      setStatusError(String(err));
    }
  };

  const activeBridge = bridges.find((b) => b.id === selectedCli);

  return (
    <div className="space-y-3.5 text-xs">
      {/* Mode Switcher Bar (aligned with WaveCraft AiAgentWorkspace) */}
      <div className="gmx-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
            <Bot className="w-4 h-4 shrink-0" style={{ color: "var(--accent)" }} />
            <span>
              {lang === "zh"
                ? "AI 智能体与诊断闭环工作台"
                : "AI Agent & Diagnostics Workspace"}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: "prompt_handoff", label: "Prompt 接力 (零 Key)", icon: Sparkles },
                { id: "cli_bridge", label: "本机 CLI 桥接", icon: Terminal },
                { id: "mcp_tools", label: "外部 MCP (14 工具)", icon: Cpu },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMode(tab.id)}
                  className="gmx-btn gmx-btn-sm"
                  style={
                    active
                      ? {
                          backgroundColor: "var(--accent-soft)",
                          borderColor: "var(--accent)",
                          color: "var(--accent)",
                        }
                      : undefined
                  }
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Quick Diagnostic Triggers (available in Prompt & CLI modes) */}
        {mode !== "mcp_tools" && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => assembleContextPrompt("diagnose")}
              className="gmx-btn gmx-btn-sm gmx-btn-primary"
            >
              诊断当前模拟
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => assembleContextPrompt("lincs_nan")}
              className="gmx-btn gmx-btn-sm"
            >
              解释 LINCS / NaN 崩溃
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => assembleContextPrompt("optimize")}
              className="gmx-btn gmx-btn-sm"
            >
              生成下一阶段优化建议
            </button>
            <button
              type="button"
              onClick={prepareResumeSuggestion}
              className="gmx-btn gmx-btn-sm"
            >
              <Wrench className="w-3 h-3" />
              预览续跑建议
            </button>
            <button
              type="button"
              onClick={handleExportReport}
              className="gmx-btn gmx-btn-sm"
            >
              <Download className="w-3 h-3" />
              导出 Markdown 报告
            </button>
          </div>
        )}
      </div>

      {statusError && (
        <div
          className="rounded-lg px-3 py-2 text-[11.5px]"
          style={{
            backgroundColor: "var(--danger-soft)",
            border: "1px solid var(--danger)",
            color: "var(--danger)",
          }}
        >
          {statusError}
        </div>
      )}

      {/* Pending Action Preview — MUST be explicitly confirmed by human */}
      {pendingAction && (
        <div
          className="rounded-xl p-3 space-y-2"
          style={{
            backgroundColor: "var(--bg-subtle)",
            border: "1px solid var(--accent-border)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold flex items-center gap-1.5" style={{ color: "var(--accent)" }}>
              <ShieldCheck className="w-4 h-4" />
              AI 建议操作预览（须人工显式确认，绝不静默执行）
            </span>
            <div className="flex items-center gap-1.5">
              {onExecuteCommands && (
                <button
                  type="button"
                  onClick={() => {
                    onExecuteCommands([pendingAction]);
                    setPendingAction(null);
                  }}
                  className="gmx-btn gmx-btn-sm gmx-btn-primary"
                >
                  <Play className="w-3 h-3" />
                  确认执行
                </button>
              )}
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="gmx-btn gmx-btn-sm"
              >
                忽略
              </button>
            </div>
          </div>
          <pre
            className="font-mono text-[11px] px-3 py-2 rounded-lg overflow-x-auto"
            style={{ backgroundColor: "var(--bg-code)", color: "var(--text-primary)" }}
          >
            {pendingAction.program} {pendingAction.args.join(" ")}
          </pre>
        </div>
      )}

      {/* ── Mode 1: Prompt Handoff (Zero-Key Default) ───────────────────── */}
      {mode === "prompt_handoff" && (
        <div className="space-y-3">
          <div className="gmx-section space-y-2.5">
            <div className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
              零 Key 默认模式：自动脱敏打包 <code>simulation_manifest.json</code>、<code>md.log</code> 遥测摘要、XVG 统计区间与运行环境版本（严禁包含宿主用户名或密钥）。复制到任意大模型对话后，可将回复粘贴回下方存档导出。
            </div>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-2.5">
              <label className="space-y-1">
                <span className="gmx-label">补充 XVG 统计 (Mean / SD / Min / Max，可选)</span>
                <textarea
                  rows={2}
                  value={xvgStatsInput}
                  onChange={(e) => setXvgStatsInput(e.target.value)}
                  placeholder="例如 Backbone RMSD: Mean=0.24 nm, SD=0.03, Min=0.11, Max=0.31"
                  className="w-full rounded-lg p-2 font-mono text-[11px]"
                  style={{
                    backgroundColor: "var(--bg-input)",
                    border: "1px solid var(--border-strong)",
                    color: "var(--text-primary)",
                  }}
                />
              </label>
              <label className="space-y-1">
                <span className="gmx-label">补充问题 (可选)</span>
                <textarea
                  rows={2}
                  value={userQuestion}
                  onChange={(e) => setUserQuestion(e.target.value)}
                  placeholder="例如 NPT 阶段密度偏低，是否需要延长平衡时间？"
                  className="w-full rounded-lg p-2 text-[11px]"
                  style={{
                    backgroundColor: "var(--bg-input)",
                    border: "1px solid var(--border-strong)",
                    color: "var(--text-primary)",
                  }}
                />
              </label>
            </div>

            {readyPrompt && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[11px]" style={{ color: "var(--text-secondary)" }}>
                    已生成脱敏诊断提示词 (Markdown)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(readyPrompt);
                      setPromptCopied(true);
                      setTimeout(() => setPromptCopied(false), 1800);
                    }}
                    className="gmx-btn gmx-btn-sm"
                  >
                    {promptCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {promptCopied ? "已复制" : "复制 Prompt"}
                  </button>
                </div>
                <pre
                  className="rounded-lg p-3 font-mono text-[11px] max-h-56 overflow-auto whitespace-pre-wrap break-words"
                  style={{
                    backgroundColor: "var(--bg-code)",
                    border: "1px solid var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                >
                  {readyPrompt}
                </pre>
              </div>
            )}

            <label className="block space-y-1">
              <span className="gmx-label">粘贴外部 AI 回复（纯文本安全展示与报告导出，不执行 HTML/脚本）</span>
              <textarea
                rows={4}
                value={pastedReply}
                onChange={(e) => setPastedReply(e.target.value)}
                placeholder="将外部大模型返回的诊断建议粘贴至此，然后点击「导出 Markdown 报告」。"
                className="w-full rounded-lg p-2.5 text-[11.5px]"
                style={{
                  backgroundColor: "var(--bg-input)",
                  border: "1px solid var(--border-strong)",
                  color: "var(--text-primary)",
                }}
              />
            </label>
          </div>
        </div>
      )}

      {/* ── Mode 2: Local CLI Bridge + Optional SSRF-Guarded HTTPS API ─── */}
      {mode === "cli_bridge" && (
        <div className="space-y-3">
          <div className="gmx-section space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">只读探测本机 AI CLI（直接参数数组 spawn，不经 cmd.exe /C）</span>
              <button
                type="button"
                onClick={() => detectAiCliBridges().then(setBridges)}
                className="gmx-btn gmx-btn-sm"
              >
                <RefreshCw className="w-3 h-3" />
                重新探测 PATH
              </button>
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2">
              {bridges.map((b) => {
                const active = selectedCli === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setSelectedCli(b.id as "codex" | "claude" | "gemini")}
                    className="rounded-lg p-2.5 text-left border transition"
                    style={{
                      backgroundColor: active ? "var(--accent-soft)" : "var(--bg-panel)",
                      borderColor: active ? "var(--accent)" : "var(--border-subtle)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-1 font-semibold">
                      <span style={{ color: "var(--text-primary)" }}>{b.name}</span>
                      <span
                        className="text-[10px] font-mono"
                        style={{ color: b.available ? "var(--ok)" : "var(--text-muted)" }}
                      >
                        {b.available ? "已就绪" : "未检测"}
                      </span>
                    </div>
                    <div className="text-[10.5px] font-mono truncate mt-0.5" style={{ color: "var(--text-secondary)" }}>
                      {b.bin_path ?? b.setup_commands[0]}
                    </div>
                  </button>
                );
              })}
            </div>

            {activeBridge && (
              <div
                className="rounded-lg p-3 space-y-1.5 text-[11px]"
                style={{
                  backgroundColor: "var(--bg-panel)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div className="font-semibold">配置与运行说明：{activeBridge.name}</div>
                <pre
                  className="font-mono text-[10.5px] p-2 rounded overflow-x-auto"
                  style={{ backgroundColor: "var(--bg-code)" }}
                >
                  {activeBridge.setup_commands.join("\n")}
                </pre>
                {activeBridge.notes.map((n, i) => (
                  <div key={i} style={{ color: "var(--text-secondary)" }}>• {n}</div>
                ))}
                {activeBridge.warning && (
                  <div style={{ color: "var(--warn)" }}>⚠ {activeBridge.warning}</div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleRunCli}
                className="gmx-btn gmx-btn-sm gmx-btn-primary"
              >
                <Play className="w-3 h-3" />
                {busy ? "正在调用..." : `通过 ${selectedCli} 执行诊断`}
              </button>
              <button
                type="button"
                onClick={() => setShowApiConfig((v) => !v)}
                className="gmx-btn gmx-btn-sm"
              >
                {showApiConfig ? "隐藏可选 HTTPS API" : "展开可选 OpenAI 兼容 HTTPS 端点"}
              </button>
            </div>

            {showApiConfig && (
              <div
                className="rounded-lg p-3 space-y-2.5"
                style={{
                  backgroundColor: "var(--bg-panel)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
                  强制 <code>https://</code> + SSRF 内网/元数据（<code>169.254.169.254</code>）阻断 + 禁用 <code>30x</code> 重定向 + IP 钉死防 DNS 重绑定。API Key 仅通过 <code>curl -K -</code> stdin 临时转发，<strong>绝不落盘或记录日志</strong>。
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-2">
                  <label className="space-y-1">
                    <span className="gmx-label">HTTPS Endpoint URL</span>
                    <input
                      value={endpointUrl}
                      onChange={(e) => setEndpointUrl(e.target.value)}
                      placeholder="https://example.org/v1/chat/completions"
                      className="gmx-input font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="gmx-label">模型名称（手动填写）</span>
                    <input
                      value={modelName}
                      onChange={(e) => setModelName(e.target.value)}
                      placeholder="不预设假默认模型"
                      className="gmx-input font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="gmx-label">API Key（仅内存转发）</span>
                    <input
                      type="password"
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      placeholder="不保存至磁盘或浏览器存储"
                      className="gmx-input font-mono"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!endpointUrl.trim()}
                    onClick={async () => {
                      try {
                        const msg = await validateAiEndpoint(endpointUrl.trim());
                        setEndpointStatus(msg);
                      } catch (err) {
                        setEndpointStatus(String(err));
                      }
                    }}
                    className="gmx-btn gmx-btn-sm"
                  >
                    校验 SSRF 安全性
                  </button>
                  <button
                    type="button"
                    disabled={busy || !endpointUrl.trim() || !modelName.trim()}
                    onClick={handleRunEndpoint}
                    className="gmx-btn gmx-btn-sm gmx-btn-primary"
                  >
                    发送 HTTPS 诊断请求
                  </button>
                  {endpointStatus && (
                    <span className="text-[11px] font-mono" style={{ color: "var(--text-secondary)" }}>
                      {endpointStatus}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {aiResponse && (
            <div className="gmx-section space-y-1.5">
              <div className="font-semibold text-[11px]" style={{ color: "var(--ok)" }}>
                AI 诊断输出（纯文本安全渲染）
              </div>
              <pre
                className="rounded-lg p-3 font-mono text-[11px] max-h-72 overflow-auto whitespace-pre-wrap break-words"
                style={{
                  backgroundColor: "var(--bg-code)",
                  border: "1px solid var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                {aiResponse}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* ── Mode 3: External MCP Server (Exact 14 Tools) ────────────────── */}
      {mode === "mcp_tools" && (
        <div className="gmx-section space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
              <Cpu className="w-4 h-4 shrink-0" style={{ color: "var(--accent)" }} />
              <span>
                {lang === "zh"
                  ? "AI Agent MCP 服务器工作室 (Rust rmcp SDK · stdio · 14 工具)"
                  : "AI Agent MCP Studio (Rust rmcp SDK · stdio · 14 tools)"}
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
      )}
    </div>
  );
};

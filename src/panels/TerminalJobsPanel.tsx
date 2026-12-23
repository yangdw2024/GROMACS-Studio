import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  Cpu,
  Download,
  LineChart,
  RefreshCw,
  ShieldCheck,
  Square,
  Terminal,
  Trash2,
} from "lucide-react";
import type {
  CommandSpec,
  ExecutionTarget,
  LogEntry,
  ThemeMode,
  WorkspaceOverview,
} from "../types/gromacs";
import { LiveMonitorPanel } from "./LiveMonitorPanel";
import {
  cancelJob,
  getJobLogsSince,
  listJobs,
  readManifest,
  type JobSnapshot,
} from "../services/tauriBridge";

interface TerminalJobsPanelProps {
  workDir: string;
  overview?: WorkspaceOverview | null;
  target?: ExecutionTarget;
  theme?: ThemeMode;
  targetBadge: string;
  logs: LogEntry[];
  activeJob: JobSnapshot | null;
  isRunning: boolean;
  onAppendLog: (stream: "stdout" | "stderr" | "system", text: string) => void;
  onExecuteCommands?: (cmds: CommandSpec[]) => void;
  onClearLogs: () => void;
  onStopActiveJob: () => void;
}

type SubView = "live" | "monitor" | "jobs" | "diagnostics" | "manifest";

export const TerminalJobsPanel: React.FC<TerminalJobsPanelProps> = ({
  workDir,
  overview = null,
  target = { type: "Local" },
  theme = "light",
  targetBadge,
  logs,
  activeJob,
  isRunning,
  onAppendLog,
  onExecuteCommands,
  onClearLogs,
  onStopActiveJob,
}) => {
  const [subView, setSubView] = useState<SubView>("live");
  const [logFilter, setLogFilter] = useState<"all" | "stdout" | "stderr" | "system">("all");
  const [autoScroll, setAutoScroll] = useState(true);
  const [jobHistory, setJobHistory] = useState<JobSnapshot[]>([]);
  const [manifestText, setManifestText] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isRunning || !activeJob?.started_at) {
      setElapsedSec(0);
      return;
    }
    const startMs = Date.parse(activeJob.started_at);
    const update = () => {
      if (Number.isFinite(startMs)) {
        setElapsedSec(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
      }
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [isRunning, activeJob?.started_at]);

  useEffect(() => {
    if (subView === "manifest") {
      readManifest(workDir)
        .then((txt) => setManifestText(txt))
        .catch(() => setManifestText(null));
    }
  }, [subView, workDir]);

  useEffect(() => {
    if (autoScroll && subView === "live") {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [logs, autoScroll, subView]);

  const refreshJobs = async () => {
    try {
      const list = await listJobs();
      setJobHistory(list);
    } catch {
      /* ignore in browser mode */
    }
  };

  useEffect(() => {
    if (subView === "jobs") {
      refreshJobs();
    }
  }, [subView, activeJob?.status]);

  const filteredLogs = logs.filter((l) =>
    logFilter === "all" ? true : l.stream === logFilter
  );

  const handleExportLogs = () => {
    const text = logs
      .map((l) => `[${l.timestamp}] [${l.stream.toUpperCase()}] ${l.text}`)
      .join("\n");
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gromacs_studio_${Date.now()}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="h-full w-full flex flex-col overflow-hidden"
      style={{
        backgroundColor: "var(--bg-panel)",
        color: "var(--text-primary)",
        containerType: "inline-size",
      }}
    >
      {/* Toolbar */}
      <div
        className="px-3 py-1.5 flex items-center justify-between gap-2 overflow-x-auto shrink-0"
        style={{
          borderBottom: "1px solid var(--border-subtle)",
          backgroundColor: "var(--bg-subtle)",
        }}
      >
        <div className="flex items-center gap-1 shrink-0">
          {(
            [
              { id: "live", label: "实时终端", icon: Terminal },
              { id: "monitor", label: "实时监控", icon: LineChart },
              { id: "jobs", label: `作业中心 (${jobHistory.length})`, icon: Activity },
              { id: "diagnostics", label: "系统诊断", icon: Cpu },
              { id: "manifest", label: "审计清单", icon: ShieldCheck },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subView === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubView(t.id)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11.5px] font-medium whitespace-nowrap transition"
                style={{
                  backgroundColor: active ? "var(--bg-active)" : "transparent",
                  color: active ? "var(--accent)" : "var(--text-secondary)",
                }}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isRunning && (
            <>
              <span
                className="text-[11px] font-mono px-2 py-0.5 rounded whitespace-nowrap"
                style={{
                  backgroundColor: "var(--accent-soft)",
                  color: "var(--accent)",
                }}
              >
                阶段 {activeJob?.stage ?? 1}/{activeJob?.steps.length ?? 1} · {elapsedSec}s
                {activeJob?.latest_step != null ? ` · step=${activeJob.latest_step}` : ""}
              </span>
              <button
                type="button"
                onClick={onStopActiveJob}
                className="gmx-btn gmx-btn-sm"
                style={{
                  backgroundColor: "var(--danger-soft)",
                  borderColor: "var(--danger)",
                  color: "var(--danger)",
                }}
                title={
                  target.type === "LinuxSsh" && target.scheduler && target.scheduler !== "direct"
                    ? `调用远端 ${target.scheduler} 取消命令 (scancel/qdel)`
                    : target.type !== "Local"
                    ? "终止本地 WSL/SSH 代理进程后仍需核查远端脱离会话子进程"
                    : "终止当前本地作业"
                }
              >
                <Square className="w-3 h-3 fill-current" />
                {target.type === "LinuxSsh" && target.scheduler && target.scheduler !== "direct"
                  ? "取消队列作业"
                  : "停止运行"}
              </button>
            </>
          )}
          {subView === "live" && (
            <>
              <button
                type="button"
                onClick={() => setAutoScroll((v) => !v)}
                className="gmx-btn gmx-btn-sm"
                style={
                  autoScroll
                    ? {
                        borderColor: "var(--accent-border)",
                        color: "var(--accent)",
                      }
                    : undefined
                }
              >
                滚屏: {autoScroll ? "开" : "关"}
              </button>
              <select
                value={logFilter}
                onChange={(e) => setLogFilter(e.target.value as any)}
                className="gmx-select h-[27px] w-auto text-[11px] py-0"
              >
                <option value="all">全部日志</option>
                <option value="stdout">STDOUT</option>
                <option value="stderr">STDERR</option>
                <option value="system">SYSTEM</option>
              </select>
            </>
          )}
          {subView === "jobs" && (
            <button
              type="button"
              onClick={refreshJobs}
              className="gmx-btn gmx-btn-sm"
            >
              <RefreshCw className="w-3 h-3" />
              刷新
            </button>
          )}
          <button
            type="button"
            onClick={handleExportLogs}
            className="gmx-btn gmx-btn-sm"
          >
            <Download className="w-3 h-3" />
            导出
          </button>
          <button
            type="button"
            onClick={onClearLogs}
            className="gmx-btn gmx-btn-sm"
          >
            <Trash2 className="w-3 h-3" />
            清空
          </button>
        </div>
      </div>

      {/* Body */}
      <div
        className="flex-1 overflow-y-auto px-3.5 py-2 font-mono text-[11.5px] leading-relaxed"
        style={{ backgroundColor: "var(--bg-code)" }}
      >
        {subView === "live" && (
          <div className="space-y-0.5">
            {filteredLogs.map((l) => (
              <div
                key={l.id}
                style={{
                  color:
                    l.stream === "stderr"
                      ? "var(--danger)"
                      : l.stream === "system"
                      ? "var(--accent)"
                      : "var(--text-primary)",
                }}
              >
                <span
                  className="mr-2 select-none"
                  style={{ color: "var(--text-muted)" }}
                >
                  [{l.timestamp}]
                </span>
                <span className="select-text break-all">{l.text}</span>
              </div>
            ))}
            <div ref={endRef} />
          </div>
        )}

        {subView === "monitor" && (
          <LiveMonitorPanel
            workDir={workDir}
            overview={overview}
            target={target}
            theme={theme}
            onExecuteCommands={onExecuteCommands}
            onAppendLog={onAppendLog}
          />
        )}

        {subView === "monitor" && (
          <LiveMonitorPanel
            workDir={workDir}
            overview={overview}
            target={target}
            theme={theme}
            onExecuteCommands={onExecuteCommands}
            onAppendLog={onAppendLog}
          />
        )}

        {subView === "jobs" && (
          <div className="space-y-2 py-1">
            {jobHistory.length === 0 ? (
              <div style={{ color: "var(--text-muted)" }}>
                暂无持久化作业记录（在桌面端运行 GROMACS 作业后将自动落盘并在此展示）
              </div>
            ) : (
              jobHistory.map((j) => (
                <div
                  key={j.id}
                  className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg"
                  style={{
                    backgroundColor: "var(--bg-panel)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="px-2 py-0.5 rounded text-[10px] font-semibold shrink-0"
                      style={{
                        backgroundColor:
                          j.status === "succeeded"
                            ? "var(--ok-soft)"
                            : j.status === "running"
                            ? "var(--accent-soft)"
                            : "var(--danger-soft)",
                        color:
                          j.status === "succeeded"
                            ? "var(--ok)"
                            : j.status === "running"
                            ? "var(--accent)"
                            : "var(--danger)",
                      }}
                    >
                      {j.status}
                    </span>
                    <span
                      className="truncate font-medium"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {j.steps.join(" → ") || j.id}
                    </span>
                    {j.latest_step !== null && (
                      <span style={{ color: "var(--accent)" }} className="shrink-0">
                        step={j.latest_step}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        const entries = await getJobLogsSince(j.id, 0);
                        entries.forEach((e) =>
                          onAppendLog(e.stream, `[${j.id.slice(0, 6)}] ${e.text}`)
                        );
                        setSubView("live");
                      }}
                      className="gmx-btn gmx-btn-sm"
                    >
                      加载日志
                    </button>
                    {j.status === "running" && (
                      <button
                        type="button"
                        onClick={() => cancelJob(j.id).then(refreshJobs).catch(() => {})}
                        className="gmx-btn gmx-btn-sm"
                        style={{ color: "var(--danger)" }}
                      >
                        终止
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {subView === "diagnostics" && (
          <div className="space-y-1.5 py-1" style={{ color: "var(--text-primary)" }}>
            <div>计算通道：{targetBadge}</div>
            <div>当前工作目录：{activeJob?.work_dir ?? workDir}</div>
            <div>
              当前作业：
              {activeJob
                ? `${activeJob.id} · ${activeJob.status} · step=${activeJob.latest_step ?? "—"} · exit=${activeJob.exit_code ?? "—"}`
                : "空闲"}
            </div>
          </div>
        )}

        {subView === "manifest" && (
          <div className="space-y-2 py-1" style={{ color: "var(--text-primary)" }}>
            <div className="font-semibold" style={{ color: "var(--ok)" }}>
              科研安全防线与 -maxwarn 审计记录 (simulation_manifest.json)
            </div>
            <div>• 默认规则：-maxwarn 0（零告警容忍）</div>
            <div>• 审计文件路径：{workDir}/simulation_manifest.json</div>
            <div style={{ color: "var(--text-muted)" }}>
              概念区分：<strong>回滚（Rollback）</strong>恢复覆盖前自动保存的 <code>.bak</code> 备份；<strong>复用（Reuse）</strong>直接加载目录内已有 <code>.xvg / .gro</code> 产物避免重复计算。
            </div>
            {manifestText ? (
              <pre
                className="p-2.5 rounded-lg overflow-auto max-h-40 text-[11px] whitespace-pre-wrap"
                style={{
                  backgroundColor: "var(--bg-panel)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                {manifestText}
              </pre>
            ) : (
              <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                当前工作目录暂无 <code>simulation_manifest.json</code> 放行记录（默认严格遵循 -maxwarn 0）。
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

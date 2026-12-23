import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as echarts from "echarts";
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Thermometer,
  Gauge,
  Zap,
} from "lucide-react";
import type {
  CommandSpec,
  ExecutionTarget,
  MdTelemetrySnapshot,
  TelemetryPoint,
  ThemeMode,
  WorkspaceOverview,
} from "../types/gromacs";
import {
  buildResumeMdrun,
  isTauriRuntime,
  readMdTelemetry,
  tailRemoteLog,
} from "../services/tauriBridge";
import { PUBLICATION_FONT } from "../utils/chartTheme";

interface LiveMonitorPanelProps {
  workDir: string;
  overview: WorkspaceOverview | null;
  target: ExecutionTarget;
  theme: ThemeMode;
  onExecuteCommands?: (cmds: CommandSpec[]) => void;
  onAppendLog: (stream: "stdout" | "stderr" | "system", text: string) => void;
}

type MetricKey = "temperature" | "potential" | "pressure" | "density" | "volume";

const METRIC_META: Record<MetricKey, { label: string; unit: string; color: string }> = {
  temperature: { label: "Temperature", unit: "K", color: "#D95F43" },
  potential: { label: "Potential", unit: "kJ/mol", color: "#17304C" },
  pressure: { label: "Pressure", unit: "bar", color: "#1F6F78" },
  density: { label: "Density", unit: "kg/m³", color: "#059669" },
  volume: { label: "Volume", unit: "nm³", color: "#7A5195" },
};

const MAX_WINDOW_POINTS = 240;

function fmtVal(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  return Math.abs(val) >= 1e5 ? val.toExponential(2) : val.toFixed(digits);
}

export const LiveMonitorPanel: React.FC<LiveMonitorPanelProps> = ({
  workDir,
  overview,
  target,
  theme,
  onExecuteCommands,
  onAppendLog,
}) => {
  const defaultLog = useMemo(() => {
    const logs = overview?.log_files ?? [];
    return logs.includes("md.log") ? "md.log" : logs[0] || "md.log";
  }, [overview?.log_files]);

  const [selectedLog, setSelectedLog] = useState(defaultLog);
  const [targetTempK, setTargetTempK] = useState("300");
  const [polling, setPolling] = useState(false);
  const [metric, setMetric] = useState<MetricKey>("temperature");
  const [chartWhiteBg, setChartWhiteBg] = useState(false);
  const [alertsExpanded, setAlertsExpanded] = useState(false);
  const [snapshot, setSnapshot] = useState<MdTelemetrySnapshot | null>(null);
  const [windowPoints, setWindowPoints] = useState<TelemetryPoint[]>([]);
  const [offset, setOffset] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resumePreview, setResumePreview] = useState<CommandSpec | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const chartHostRef = useRef<HTMLDivElement | null>(null);
  const chartInstRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    if (!selectedLog && defaultLog) setSelectedLog(defaultLog);
  }, [defaultLog, selectedLog]);

  const pollOnce = useCallback(
    async (resetOffset = false) => {
      const tempNum = Number(targetTempK);
      const tVal = Number.isFinite(tempNum) && tempNum > 1 ? tempNum : null;
      try {
        setErrorMsg(null);
        let nextSnap: MdTelemetrySnapshot;
        if (target.type === "LinuxSsh" && isTauriRuntime()) {
          const remoteBase = target.remote_workdir.replace(/\/+$/, "");
          const remoteLogPath = `${remoteBase}/${selectedLog}`;
          nextSnap = await tailRemoteLog({
            host: target.host,
            port: target.port,
            username: target.username,
            identityFile: target.identity_file,
            remoteLogPath,
            maxBytes: 262144,
            targetTempK: tVal,
          });
          setWindowPoints(nextSnap.series.slice(-MAX_WINDOW_POINTS));
        } else {
          const sep = workDir.includes("\\") ? "\\" : "/";
          const logPath = `${workDir.replace(/[/\\]+$/, "")}${sep}${selectedLog}`;
          const useOffset = resetOffset ? 0 : offset;
          nextSnap = await readMdTelemetry(logPath, useOffset, tVal);
          setOffset(nextSnap.next_offset);
          setWindowPoints((prev) => {
            if (resetOffset || nextSnap.reset_detected || useOffset === 0) {
              return nextSnap.series.slice(-MAX_WINDOW_POINTS);
            }
            if (nextSnap.series.length === 0) return prev;
            return [...prev, ...nextSnap.series].slice(-MAX_WINDOW_POINTS);
          });
        }
        setSnapshot(nextSnap);
        if (nextSnap.alerts.some((a) => a.severity === "CRITICAL")) {
          setAlertsExpanded(true);
        }
      } catch (err) {
        setErrorMsg(String(err));
      }
    },
    [workDir, selectedLog, targetTempK, target, offset]
  );

  // Initial load on mount / log switch (reset window cleanly so logs never mix)
  useEffect(() => {
    setOffset(0);
    setWindowPoints([]);
    pollOnce(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workDir, selectedLog, target.type]);

  useEffect(() => {
    if (!polling) return;
    const id = window.setInterval(() => {
      pollOnce(false);
    }, target.type === "LinuxSsh" ? 4000 : 1800);
    return () => window.clearInterval(id);
  }, [polling, pollOnce, target.type]);

  // ECharts mini trend curve (disposed cleanly on unmount)
  useEffect(() => {
    const el = chartHostRef.current;
    if (!el) return;
    const chart = echarts.init(el, undefined, { renderer: "canvas" });
    chartInstRef.current = chart;
    const ro = new ResizeObserver(() => {
      chart.resize();
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      chart.dispose();
      chartInstRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartInstRef.current;
    if (!chart) return;
    const cs = getComputedStyle(document.documentElement);
    const textColor = chartWhiteBg ? "#0f172a" : cs.getPropertyValue("--text-secondary").trim() || "#475569";
    const splitColor = chartWhiteBg ? "#cbd5e1" : cs.getPropertyValue("--border-subtle").trim() || "#e2e8f0";
    const bgColor = chartWhiteBg ? "#ffffff" : "transparent";
    const meta = METRIC_META[metric];

    const data = windowPoints
      .map((pt) => {
        const y = pt[metric];
        return y !== null && Number.isFinite(y) ? [pt.time_ps, y] : null;
      })
      .filter((item): item is [number, number] => item !== null);

    chart.setOption({
      animation: false,
      backgroundColor: bgColor,
      textStyle: { fontFamily: PUBLICATION_FONT, color: textColor },
      grid: { top: 20, right: 16, bottom: 28, left: 56 },
      tooltip: {
        trigger: "axis",
        confine: true,
      },
      xAxis: {
        type: "value",
        name: "t (ps)",
        nameLocation: "middle",
        nameGap: 18,
        nameTextStyle: { fontSize: 10, color: textColor, fontWeight: 600 },
        axisLabel: { fontSize: 10, color: textColor },
        axisLine: { lineStyle: { color: textColor, width: 1.2 } },
        splitLine: { lineStyle: { color: splitColor, type: "dashed" } },
      },
      yAxis: {
        type: "value",
        scale: true,
        name: meta.unit,
        nameTextStyle: { fontSize: 10, color: textColor, fontWeight: 600 },
        axisLabel: { fontSize: 10, color: textColor },
        axisLine: { lineStyle: { color: textColor, width: 1.2 } },
        splitLine: { lineStyle: { color: splitColor, type: "dashed" } },
      },
      series: [
        {
          name: meta.label,
          type: "line",
          smooth: 0.15,
          showSymbol: data.length <= 40,
          symbolSize: 4,
          lineStyle: { width: 2, color: meta.color },
          itemStyle: { color: meta.color },
          areaStyle: { color: `${meta.color}22` },
          data,
        },
      ],
    });
  }, [windowPoints, metric, chartWhiteBg, theme]);

  const criticalAlerts = (snapshot?.alerts ?? []).filter((a) => a.severity === "CRITICAL");
  const warningAlerts = (snapshot?.alerts ?? []).filter((a) => a.severity === "WARNING");
  const healthLabel =
    criticalAlerts.length > 0
      ? "CRITICAL"
      : warningAlerts.length > 0
      ? "WARNING"
      : snapshot?.finished
      ? "已完成(待验证)"
      : "健康";
  const healthColor =
    criticalAlerts.length > 0
      ? "var(--danger)"
      : warningAlerts.length > 0
      ? "var(--warn)"
      : "var(--ok)";

  const handlePrepareResume = async () => {
    const deffnm = selectedLog.replace(/\.log$/i, "") || "md";
    try {
      const cmd = await buildResumeMdrun(deffnm, "gmx");
      setResumePreview(cmd);
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  return (
    <div className="space-y-2.5 py-1 text-xs">
      {/* Control strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={selectedLog}
            onChange={(e) => setSelectedLog(e.target.value)}
            className="gmx-select h-[27px] w-auto text-[11px] py-0 font-mono"
            title="选择监控的日志文件"
          >
            {(overview?.log_files?.length ? overview.log_files : ["md.log"]).map((f) => (
              <option key={f} value={f}>
                {target.type === "LinuxSsh" ? `SSH:${f}` : f}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1 text-[11px] whitespace-nowrap shrink-0" style={{ color: "var(--text-secondary)" }}>
            <span>目标 T(K):</span>
            <input
              type="number"
              value={targetTempK}
              onChange={(e) => setTargetTempK(e.target.value)}
              style={{ width: 68 }}
              className="gmx-input h-[27px] text-[11px] font-mono px-1.5 shrink-0"
            />
          </label>
          <button
            type="button"
            onClick={() => setPolling((v) => !v)}
            className="gmx-btn gmx-btn-sm"
            style={
              polling
                ? {
                    backgroundColor: "var(--accent-soft)",
                    borderColor: "var(--accent)",
                    color: "var(--accent)",
                  }
                : undefined
            }
          >
            {polling ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            {polling ? "暂停轮询" : "自动轮询"}
          </button>
          <button
            type="button"
            onClick={() => pollOnce(false)}
            className="gmx-btn gmx-btn-sm"
            title="立即增量读取最新日志"
          >
            <RefreshCw className="w-3 h-3" />
            刷新
          </button>
          <button
            type="button"
            onClick={() => {
              setOffset(0);
              setWindowPoints([]);
              pollOnce(true);
            }}
            className="gmx-btn gmx-btn-sm"
            title="重置字节偏移从头读取"
          >
            <RotateCcw className="w-3 h-3" />
            重读
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handlePrepareResume}
            className="gmx-btn gmx-btn-sm"
          >
            生成 -cpi -append 续跑命令
          </button>
          {!isTauriRuntime() && (
            <span
              className="px-2 py-0.5 rounded text-[10.5px] font-mono"
              style={{
                backgroundColor: "var(--warn-soft)",
                color: "var(--warn)",
              }}
            >
              示例预览数据
            </span>
          )}
        </div>
      </div>

      {/* Collapsible single-line alert bar (vividly highlighted when CRITICAL) */}
      {(snapshot?.alerts?.length ?? 0) > 0 && (
        <div
          className="rounded-lg px-2.5 py-1.5 text-[11px]"
          style={{
            backgroundColor:
              criticalAlerts.length > 0
                ? "var(--danger-soft)"
                : warningAlerts.length > 0
                ? "var(--warn-soft)"
                : "var(--bg-panel)",
            border: `1px solid ${
              criticalAlerts.length > 0
                ? "var(--danger)"
                : warningAlerts.length > 0
                ? "var(--warn)"
                : "var(--border-subtle)"
            }`,
            color: criticalAlerts.length > 0 ? "var(--danger)" : "var(--text-primary)",
          }}
        >
          <button
            type="button"
            onClick={() => setAlertsExpanded((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-left"
          >
            <span className="flex items-center gap-1.5 min-w-0">
              {criticalAlerts.length > 0 ? (
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              ) : warningAlerts.length > 0 ? (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--warn)" }} />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--ok)" }} />
              )}
              <span className="truncate font-medium">
                {criticalAlerts.length > 0
                  ? `严重告警 (${criticalAlerts.length}): ${criticalAlerts[0].message}`
                  : warningAlerts.length > 0
                  ? `警告 (${warningAlerts.length}): ${warningAlerts[0].message}`
                  : snapshot?.alerts[0].message}
              </span>
            </span>
            {alertsExpanded ? (
              <ChevronUp className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 shrink-0" />
            )}
          </button>
          {alertsExpanded && (
            <div className="mt-2 space-y-1 pt-1.5" style={{ borderTop: "1px solid var(--border-subtle)" }}>
              {snapshot?.alerts.map((a, idx) => (
                <div key={`${a.code}-${idx}`} className="text-[11px]" style={{ color: "var(--text-primary)" }}>
                  <strong
                    className="mr-1.5 font-mono"
                    style={{
                      color:
                        a.severity === "CRITICAL"
                          ? "var(--danger)"
                          : a.severity === "WARNING"
                          ? "var(--warn)"
                          : "var(--accent)",
                    }}
                  >
                    [{a.severity}]
                  </strong>
                  <span>{a.message}</span>
                  {a.recommendation && (
                    <span className="ml-1" style={{ color: "var(--text-secondary)" }}>
                      建议：{a.recommendation}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {errorMsg && (
        <div
          className="rounded-lg px-2.5 py-1.5 text-[11px]"
          style={{
            backgroundColor: "var(--danger-soft)",
            border: "1px solid var(--danger)",
            color: "var(--danger)",
          }}
        >
          遥测读取提示：{errorMsg}
        </div>
      )}

      {/* 4 Core KPI Cards */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2">
        <div
          className="rounded-lg px-3 py-2"
          style={{ backgroundColor: "var(--bg-panel)", border: "1px solid var(--border-subtle)" }}
        >
          <div className="flex items-center gap-1.5 text-[10.5px]" style={{ color: "var(--text-muted)" }}>
            <Activity className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
            <span>Progress / Step / Time</span>
          </div>
          <div className="font-mono text-sm font-semibold mt-0.5" style={{ color: "var(--text-primary)" }}>
            {snapshot?.latest_step ?? "—"}
          </div>
          <div className="font-mono text-[10.5px]" style={{ color: "var(--text-secondary)" }}>
            t = {fmtVal(snapshot?.latest_time_ps, 2)} ps · {snapshot?.mode ?? "—"}
          </div>
        </div>

        <div
          className="rounded-lg px-3 py-2"
          style={{ backgroundColor: "var(--bg-panel)", border: "1px solid var(--border-subtle)" }}
        >
          <div className="flex items-center gap-1.5 text-[10.5px]" style={{ color: "var(--text-muted)" }}>
            <Thermometer className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
            <span>Temp / Pressure</span>
          </div>
          <div className="font-mono text-sm font-semibold mt-0.5" style={{ color: "var(--text-primary)" }}>
            {fmtVal(snapshot?.temperature, 1)} K
          </div>
          <div className="font-mono text-[10.5px]" style={{ color: "var(--text-secondary)" }}>
            P = {fmtVal(snapshot?.pressure, 1)} bar · ρ = {fmtVal(snapshot?.density, 1)}
          </div>
        </div>

        <div
          className="rounded-lg px-3 py-2"
          style={{ backgroundColor: "var(--bg-panel)", border: "1px solid var(--border-subtle)" }}
        >
          <div className="flex items-center gap-1.5 text-[10.5px]" style={{ color: "var(--text-muted)" }}>
            <Zap className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
            <span>Throughput / ETA</span>
          </div>
          <div className="font-mono text-sm font-semibold mt-0.5" style={{ color: "var(--text-primary)" }}>
            {fmtVal(snapshot?.performance_ns_per_day, 2)} ns/day
          </div>
          <div className="font-mono text-[10.5px] truncate" style={{ color: "var(--text-secondary)" }}>
            ETA: {snapshot?.eta_text ?? "—"}
          </div>
        </div>

        <div
          className="rounded-lg px-3 py-2"
          style={{ backgroundColor: "var(--bg-panel)", border: "1px solid var(--border-subtle)" }}
        >
          <div className="flex items-center gap-1.5 text-[10.5px]" style={{ color: "var(--text-muted)" }}>
            <Gauge className="w-3.5 h-3.5" style={{ color: healthColor }} />
            <span>LINCS / Health</span>
          </div>
          <div className="font-mono text-sm font-semibold mt-0.5" style={{ color: healthColor }}>
            {healthLabel}
          </div>
          <div className="font-mono text-[10.5px]" style={{ color: "var(--text-secondary)" }}>
            LINCS: {snapshot?.lincs_warning_count ?? 0} · 窗口 {windowPoints.length}/{MAX_WINDOW_POINTS}
          </div>
        </div>
      </div>

      {/* ECharts Mini Trend Chart */}
      <div
        className="rounded-lg overflow-hidden"
        style={{ backgroundColor: "var(--bg-panel)", border: "1px solid var(--border-subtle)" }}
      >
        <div
          className="px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2"
          style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-subtle)" }}
        >
          <div className="flex flex-wrap items-center gap-1">
            {(Object.keys(METRIC_META) as MetricKey[]).map((k) => {
              const active = metric === k;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setMetric(k)}
                  className="px-2 py-0.5 rounded text-[10.5px] font-medium transition"
                  style={{
                    backgroundColor: active ? "var(--accent-soft)" : "transparent",
                    color: active ? "var(--accent)" : "var(--text-secondary)",
                  }}
                >
                  {METRIC_META[k].label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setChartWhiteBg((v) => !v)}
            className="gmx-btn gmx-btn-sm h-[24px] text-[10.5px]"
          >
            {chartWhiteBg ? "画布: ACS 白底" : "画布: 跟随主题"}
          </button>
        </div>
        <div ref={chartHostRef} className="w-full h-[148px]" />
      </div>

      {/* Resume Command Preview (Explicit Human Confirmation Gate) */}
      {resumePreview && (
        <div
          className="rounded-lg p-2.5 space-y-2"
          style={{
            backgroundColor: "var(--bg-panel)",
            border: "1px solid var(--accent-border)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[11px]" style={{ color: "var(--accent)" }}>
              断点续跑命令预览（须人工确认后再执行）
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const full = `${resumePreview.program} ${resumePreview.args.join(" ")}`;
                  navigator.clipboard.writeText(full);
                  setCopiedCmd(true);
                  setTimeout(() => setCopiedCmd(false), 1500);
                }}
                className="gmx-btn gmx-btn-sm h-[24px] text-[10.5px]"
              >
                {copiedCmd ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                复制
              </button>
              {onExecuteCommands && (
                <button
                  type="button"
                  onClick={() => {
                    onExecuteCommands([resumePreview]);
                    onAppendLog("system", `已确认提交断点续跑: ${resumePreview.description}`);
                    setResumePreview(null);
                  }}
                  className="gmx-btn gmx-btn-sm gmx-btn-primary h-[24px] text-[10.5px]"
                >
                  确认执行续跑
                </button>
              )}
              <button
                type="button"
                onClick={() => setResumePreview(null)}
                className="gmx-btn gmx-btn-sm h-[24px] text-[10.5px]"
              >
                关闭
              </button>
            </div>
          </div>
          <pre
            className="font-mono text-[11px] px-2.5 py-1.5 rounded overflow-x-auto"
            style={{ backgroundColor: "var(--bg-code)", color: "var(--text-primary)" }}
          >
            {resumePreview.program} {resumePreview.args.join(" ")}
          </pre>
        </div>
      )}
    </div>
  );
};

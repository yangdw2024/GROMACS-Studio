import React, { useEffect, useMemo, useRef, useState } from "react";
import * as echarts from "echarts";
import {
  Download,
  FolderOpen,
  LineChart,
  Plus,
  Trash2,
} from "lucide-react";
import type { ThemeMode, WorkspaceOverview, XvgData } from "../types/gromacs";
import { parseXvg, pickFile } from "../services/tauriBridge";

interface LoadedXvg {
  fileName: string;
  data: XvgData;
}

interface XvgAnalyzerPanelProps {
  workDir: string;
  overview: WorkspaceOverview | null;
  activeXvgRequest: { file: string; nonce: number } | null;
  theme: ThemeMode;
  onLog: (stream: "stdout" | "stderr" | "system", text: string) => void;
}

const PALETTE = [
  "#2563eb",
  "#dc2626",
  "#059669",
  "#d97706",
  "#7c3aed",
  "#0891b2",
  "#db2777",
];

function joinPath(dir: string, file: string): string {
  if (!file) return dir;
  if (/^[a-zA-Z]:[\\/]/.test(file) || file.startsWith("/")) return file;
  return `${dir.replace(/[\\/]+$/, "")}/${file}`;
}

export const XvgAnalyzerPanel: React.FC<XvgAnalyzerPanelProps> = ({
  workDir,
  overview,
  activeXvgRequest,
  theme,
  onLog,
}) => {
  const chartDivRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  const [loaded, setLoaded] = useState<LoadedXvg[]>([]);
  const [smooth, setSmooth] = useState(false);
  const [paperMode, setPaperMode] = useState(false);
  const [zoomRange, setZoomRange] = useState<[number, number]>([0, 100]);

  const xvgFiles = overview?.xvg_files ?? [];

  const loadOneFile = async (fileName: string, append = true) => {
    if (!fileName) return;
    try {
      const fullPath = joinPath(workDir, fileName);
      const data = await parseXvg(fullPath, 4000);
      setLoaded((prev) => {
        const cleanName = fileName.split(/[/\\]/).pop() || fileName;
        const filtered = prev.filter((item) => item.fileName !== cleanName);
        return append
          ? [...filtered, { fileName: cleanName, data }]
          : [{ fileName: cleanName, data }];
      });
      onLog(
        "system",
        `XVG 分析画布已加载 ${fileName} (${data.series.length} 条曲线)`
      );
    } catch (err) {
      onLog("stderr", `读取 XVG 失败 (${fileName}): ${err}`);
    }
  };

  // React to file explorer double-click / external open request
  useEffect(() => {
    if (activeXvgRequest?.file) {
      loadOneFile(activeXvgRequest.file, true);
    }
  }, [activeXvgRequest?.nonce]);

  // Auto-load first available .xvg when empty
  useEffect(() => {
    if (loaded.length === 0 && xvgFiles.length > 0) {
      loadOneFile(xvgFiles[0], false);
    }
  }, [xvgFiles.join(",")]);

  // Compute live statistics inside the selected zoom window
  const stats = useMemo(() => {
    const rows: Array<{
      name: string;
      count: number;
      mean: number;
      sd: number;
      min: number;
      max: number;
      color: string;
    }> = [];
    let colorIdx = 0;

    for (const item of loaded) {
      for (const s of item.data.series) {
        const pts = s.points;
        if (pts.length === 0) continue;
        const startIdx = Math.floor((pts.length - 1) * (zoomRange[0] / 100));
        const endIdx = Math.max(
          startIdx + 1,
          Math.ceil((pts.length - 1) * (zoomRange[1] / 100)) + 1
        );
        const slice = pts.slice(startIdx, endIdx);
        const ys = slice.map((p) => p[1]);
        const n = ys.length;
        const mean = ys.reduce((a, b) => a + b, 0) / n;
        const variance =
          ys.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / n;
        const sd = Math.sqrt(variance);
        const min = Math.min(...ys);
        const max = Math.max(...ys);

        rows.push({
          name:
            loaded.length > 1 ? `${item.fileName} · ${s.label}` : s.label,
          count: n,
          mean,
          sd,
          min,
          max,
          color: PALETTE[colorIdx % PALETTE.length],
        });
        colorIdx++;
      }
    }
    return rows;
  }, [loaded, zoomRange]);

  // Init ECharts + ResizeObserver
  useEffect(() => {
    const el = chartDivRef.current;
    if (!el) return;
    const chart = echarts.init(el, undefined, { renderer: "canvas" });
    chartRef.current = chart;

    chart.on("datazoom", (params: any) => {
      const batch = params.batch?.[0] ?? params;
      if (typeof batch.start === "number" && typeof batch.end === "number") {
        setZoomRange([batch.start, batch.end]);
      }
    });

    const ro = new ResizeObserver(() => {
      chart.resize();
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  // Update chart option
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const isLightCanvas = paperMode || theme === "light";
    const bgColor = isLightCanvas
      ? "#ffffff"
      : theme === "graphite"
      ? "#191c22"
      : "#11192c";
    const textColor = isLightCanvas ? "#0f172a" : "#e2e8f0";
    const axisColor = isLightCanvas ? "#94a3b8" : "#475569";
    const splitColor = isLightCanvas ? "#e2e8f0" : "#263042";

    const series: echarts.SeriesOption[] = [];
    let colorIdx = 0;
    for (const item of loaded) {
      for (const s of item.data.series) {
        series.push({
          name:
            loaded.length > 1 ? `${item.fileName} · ${s.label}` : s.label,
          type: "line",
          smooth,
          showSymbol: false,
          sampling: "lttb",
          lineStyle: {
            width: 2,
            color: PALETTE[colorIdx % PALETTE.length],
          },
          itemStyle: { color: PALETTE[colorIdx % PALETTE.length] },
          data: s.points,
        });
        colorIdx++;
      }
    }

    const first = loaded[0]?.data;
    chart.setOption(
      {
        backgroundColor: bgColor,
        animationDuration: 250,
        title: {
          text:
            loaded.length === 1
              ? first?.title || loaded[0].fileName
              : loaded.length > 1
              ? `多曲线叠加对比 (${loaded.map((l) => l.fileName).join(" + ")})`
              : "请选择或双击工作区 .xvg 文件开始分析",
          left: 16,
          top: 10,
          textStyle: {
            color: textColor,
            fontSize: 13,
            fontWeight: 600,
          },
        },
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "cross" },
        },
        legend: {
          top: 34,
          left: 16,
          textStyle: { color: textColor, fontSize: 11 },
        },
        grid: {
          left: 68,
          right: 28,
          top: 72,
          bottom: 72,
        },
        xAxis: {
          type: "value",
          name: first?.x_label || "Time (ps)",
          nameLocation: "middle",
          nameGap: 28,
          nameTextStyle: { color: textColor, fontSize: 12, fontWeight: 500 },
          axisLine: { lineStyle: { color: axisColor } },
          axisLabel: { color: textColor, fontSize: 11 },
          splitLine: { lineStyle: { color: splitColor, type: "dashed" } },
          scale: true,
        },
        yAxis: {
          type: "value",
          name: first?.y_label || "Value",
          nameLocation: "middle",
          nameGap: 50,
          nameTextStyle: { color: textColor, fontSize: 12, fontWeight: 500 },
          axisLine: { lineStyle: { color: axisColor } },
          axisLabel: { color: textColor, fontSize: 11 },
          splitLine: { lineStyle: { color: splitColor, type: "dashed" } },
          scale: true,
        },
        dataZoom: [
          { type: "inside", start: zoomRange[0], end: zoomRange[1] },
          {
            type: "slider",
            height: 20,
            bottom: 10,
            start: zoomRange[0],
            end: zoomRange[1],
            borderColor: splitColor,
          },
        ],
        series,
      },
      true
    );
  }, [loaded, smooth, paperMode, theme]);

  const handleExportPng = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const url = chart.getDataURL({
      type: "png",
      pixelRatio: 3,
      backgroundColor: paperMode || theme === "light" ? "#ffffff" : "#11192c",
    });
    const a = document.createElement("a");
    a.href = url;
    a.download = `gromacs_analysis_${Date.now()}.png`;
    a.click();
    onLog("system", "已导出 3× 出版级高清分析图 PNG");
  };

  const handleBrowseXvg = async () => {
    const picked = await pickFile({
      initialPath: workDir,
      filterName: "GROMACS XVG",
      extensions: ["xvg"],
    });
    if (picked) {
      await loadOneFile(picked, true);
    }
  };

  return (
    <div className="gmx-panel flex flex-col overflow-hidden">
      {/* Top Toolbar */}
      <div
        className="px-3 py-2 flex flex-wrap items-center gap-2 shrink-0"
        style={{
          borderBottom: "1px solid var(--border-subtle)",
          backgroundColor: "var(--bg-subtle)",
        }}
      >
        <div className="flex items-center gap-1.5">
          <LineChart className="w-4 h-4 shrink-0" style={{ color: "var(--ok)" }} />
          <span className="text-xs font-semibold">XVG 交互绘图</span>
        </div>

        {/* Workspace XVG Quick Pills */}
        <div className="flex flex-wrap items-center gap-1">
          {xvgFiles.map((f) => {
            const active = loaded.some((l) => l.fileName === f);
            return (
              <button
                key={f}
                type="button"
                onClick={() => {
                  if (active) {
                    setLoaded((prev) => prev.filter((item) => item.fileName !== f));
                  } else {
                    loadOneFile(f, true);
                  }
                }}
                className="gmx-btn gmx-btn-sm font-mono text-[11px]"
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
                <Plus className="w-3 h-3" />
                {f}
              </button>
            );
          })}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleBrowseXvg}
            className="gmx-btn gmx-btn-sm"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            打开 XVG
          </button>
          <button
            type="button"
            onClick={() => setSmooth((v) => !v)}
            className="gmx-btn gmx-btn-sm"
            style={
              smooth
                ? { borderColor: "var(--accent)", color: "var(--accent)" }
                : undefined
            }
          >
            平滑
          </button>
          <button
            type="button"
            onClick={() => setPaperMode((v) => !v)}
            className="gmx-btn gmx-btn-sm"
            style={
              paperMode
                ? { borderColor: "var(--accent)", color: "var(--accent)" }
                : undefined
            }
          >
            论文白底
          </button>
          {loaded.length > 0 && (
            <button
              type="button"
              onClick={() => setLoaded([])}
              className="gmx-btn gmx-btn-sm"
              title="清空当前画布"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={handleExportPng}
            disabled={loaded.length === 0}
            className="gmx-btn gmx-btn-sm gmx-btn-primary"
          >
            <Download className="w-3.5 h-3.5" />
            导出高清 PNG (300 DPI)
          </button>
        </div>
      </div>

      {/* Live Equilibrium Statistics Strip */}
      {stats.length > 0 && (
        <div
          className="px-3 py-1.5 flex flex-wrap items-center gap-3 text-[11px] font-mono shrink-0"
          style={{
            borderBottom: "1px solid var(--border-subtle)",
            backgroundColor: "var(--bg-panel)",
          }}
        >
          <span style={{ color: "var(--text-muted)" }}>
            选中区间 [{Math.round(zoomRange[0])}%–{Math.round(zoomRange[1])}%]:
          </span>
          {stats.map((st) => (
            <span
              key={st.name}
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded"
              style={{
                backgroundColor: "var(--bg-subtle)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: st.color }}
              />
              <strong style={{ color: "var(--text-primary)" }}>{st.name}:</strong>
              <span>
                {st.mean.toFixed(4)} ± {st.sd.toFixed(4)}
              </span>
              <span style={{ color: "var(--text-muted)" }}>
                (min {st.min.toFixed(3)}, max {st.max.toFixed(3)})
              </span>
            </span>
          ))}
        </div>
      )}

      {/* Full-Bleed ECharts Canvas */}
      <div ref={chartDivRef} className="flex-1 min-h-[260px] w-full" />
    </div>
  );
};

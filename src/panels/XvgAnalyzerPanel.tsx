import React, { useEffect, useMemo, useRef, useState } from "react";
import * as echarts from "echarts";
import {
  Download,
  FileSpreadsheet,
  FolderOpen,
  LineChart,
  Plus,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import type { ThemeMode, WorkspaceOverview, XvgData } from "../types/gromacs";
import { parseXvg, pickFile } from "../services/tauriBridge";
import { FloatingPlotCard } from "../components/FloatingPlotCard";
import {
  CHART_PRESETS,
  PUBLICATION_FONT,
  SCIENTIFIC_PALETTES,
  buildStatsCsv,
  buildStatsLatexTable,
  buildStatsWordThreeLineHtml,
  triggerTextDownload,
  type ChartPresetId,
  type PaletteId,
} from "../utils/chartTheme";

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
  const lastWorkDirRef = useRef<string>(workDir);

  const [loaded, setLoaded] = useState<LoadedXvg[]>([]);
  const [smooth, setSmooth] = useState(false);
  const [originBox, setOriginBox] = useState(true);
  const [showGrid, setShowGrid] = useState(false);
  const [reverseX, setReverseX] = useState(false);
  const [reverseY, setReverseY] = useState(false);
  const [chartPreset, setChartPreset] = useState<ChartPresetId>("acs_bold");
  const [paletteId, setPaletteId] = useState<PaletteId>("opv_binary");
  const [zoomRange, setZoomRange] = useState<[number, number]>([0, 100]);
  const [controlsOpen, setControlsOpen] = useState(false);

  const activeColors = SCIENTIFIC_PALETTES[paletteId].colors;
  const preset = CHART_PRESETS[chartPreset];
  const xvgFiles = overview?.xvg_files ?? [];

  // Explicitly clear stale curves when switching workspace directory (Playbook Section 4)
  useEffect(() => {
    if (lastWorkDirRef.current !== workDir) {
      lastWorkDirRef.current = workDir;
      setLoaded([]);
      setZoomRange([0, 100]);
    }
  }, [workDir]);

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

  useEffect(() => {
    if (activeXvgRequest?.file) {
      loadOneFile(activeXvgRequest.file, true);
    }
  }, [activeXvgRequest?.nonce]);

  useEffect(() => {
    if (loaded.length === 0 && xvgFiles.length > 0) {
      loadOneFile(xvgFiles[0], false);
    }
  }, [xvgFiles.join(",")]);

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
        const ys = slice.map((p) => p[1]).filter((v) => Number.isFinite(v));
        if (ys.length === 0) continue;
        const n = ys.length;
        const mean = ys.reduce((a, b) => a + b, 0) / n;
        const variance =
          ys.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / n;
        const sd = Math.sqrt(variance);
        const min = Math.min(...ys);
        const max = Math.max(...ys);

        rows.push({
          name: loaded.length > 1 ? `${item.fileName} · ${s.label}` : s.label,
          count: n,
          mean,
          sd,
          min,
          max,
          color: activeColors[colorIdx % activeColors.length],
        });
        colorIdx++;
      }
    }
    return rows;
  }, [loaded, zoomRange, activeColors]);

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

  const buildChartOption = (includeDataZoom: boolean): echarts.EChartsOption => {
    const { bg, textColor, axisColor, splitColor, fontWeight, titleWeight, spineWidth, lineWidth, fontScale } = preset;
    const series: echarts.SeriesOption[] = [];
    let colorIdx = 0;
    for (const item of loaded) {
      for (const s of item.data.series) {
        const lineColor = activeColors[colorIdx % activeColors.length];
        series.push({
          name: loaded.length > 1 ? `${item.fileName} · ${s.label}` : s.label,
          type: "line",
          smooth,
          showSymbol: false,
          sampling: "lttb",
          lineStyle: {
            width: lineWidth,
            color: lineColor,
          },
          itemStyle: { color: lineColor },
          data: s.points,
        });
        colorIdx++;
      }
    }

    const first = loaded[0]?.data;
    const axisCommon = {
      type: "value" as const,
      nameLocation: "middle" as const,
      nameTextStyle: {
        color: textColor,
        fontFamily: PUBLICATION_FONT,
        fontSize: Math.round(12 * fontScale),
        fontWeight: 700,
      },
      axisLine: {
        show: true,
        onZero: false,
        lineStyle: { color: axisColor, width: spineWidth },
      },
      axisTick: {
        show: true,
        inside: true,
        length: 5.5,
        lineStyle: { color: axisColor, width: Math.max(1.2, spineWidth - 0.2) },
      },
      minorTick: {
        show: true,
        splitNumber: 2,
        length: 3.2,
        lineStyle: { color: axisColor, width: Math.max(1.0, spineWidth - 0.6) },
      },
      axisLabel: {
        color: textColor,
        fontFamily: PUBLICATION_FONT,
        fontSize: Math.round(11 * fontScale),
        fontWeight,
      },
      splitLine: {
        show: showGrid,
        lineStyle: { color: splitColor, type: "dotted" as const, width: 0.8 },
      },
      scale: true,
    };

    return {
      backgroundColor: bg === "transparent" ? undefined : bg,
      animation: includeDataZoom,
      animationDuration: includeDataZoom ? 200 : 0,
      textStyle: { fontFamily: PUBLICATION_FONT },
      title: {
        text:
          loaded.length === 1
            ? first?.title || loaded[0].fileName
            : loaded.length > 1
            ? `多曲线对比 (${loaded.map((l) => l.fileName).join(" + ")})`
            : "请选择工作区 .xvg 文件开始分析（右键图表打开出版级调参浮窗）",
        left: "center",
        top: 10,
        textStyle: {
          color: textColor,
          fontFamily: PUBLICATION_FONT,
          fontSize: Math.round(13.5 * fontScale),
          fontWeight: titleWeight,
        },
      },
      tooltip: includeDataZoom
        ? {
            trigger: "axis",
            axisPointer: { type: "cross" },
          }
        : undefined,
      legend: {
        top: 34,
        right: 28,
        borderWidth: 0,
        backgroundColor: "transparent",
        textStyle: {
          color: textColor,
          fontFamily: PUBLICATION_FONT,
          fontSize: 11,
          fontWeight: 600,
        },
      },
      grid: {
        show: originBox,
        borderColor: axisColor,
        borderWidth: 1.8,
        left: 74,
        right: 26,
        top: 66,
        bottom: includeDataZoom ? 74 : 54,
      },
      xAxis: {
        ...axisCommon,
        inverse: reverseX,
        name: first?.x_label || "Time (ps)",
        nameGap: 28,
      },
      yAxis: {
        ...axisCommon,
        inverse: reverseY,
        name: first?.y_label || "Value",
        nameGap: 52,
      },
      dataZoom: includeDataZoom
        ? [
            { type: "inside", start: zoomRange[0], end: zoomRange[1] },
            {
              type: "slider",
              height: 18,
              bottom: 10,
              start: zoomRange[0],
              end: zoomRange[1],
              borderColor: splitColor,
            },
          ]
        : undefined,
      series,
    };
  };

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setOption(buildChartOption(true), true);
  }, [loaded, smooth, originBox, showGrid, reverseX, reverseY, chartPreset, paletteId, theme]);

  const handleExportPng = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const url = chart.getDataURL({
      type: "png",
      pixelRatio: 4,
      backgroundColor: preset.bg === "transparent" ? "rgba(0,0,0,0)" : preset.bg,
    });
    const a = document.createElement("a");
    a.href = url;
    a.download = `gromacs_publication_${chartPreset}_${Date.now()}.png`;
    a.click();
    onLog("system", `已导出 600 DPI PNG (${preset.label})`);
  };

  const handleExportSvg = () => {
    if (loaded.length === 0) return;
    const container = document.createElement("div");
    container.style.position = "fixed";
    container.style.left = "-9999px";
    container.style.top = "-9999px";
    container.style.width = "960px";
    container.style.height = "580px";
    document.body.appendChild(container);
    let svgChart: echarts.ECharts | null = null;
    try {
      svgChart = echarts.init(container, undefined, { renderer: "svg" });
      svgChart.setOption(buildChartOption(false), true);
      const svgStr = svgChart.renderToSVGString();
      triggerTextDownload(
        `gromacs_publication_${chartPreset}_${Date.now()}.svg`,
        svgStr,
        "image/svg+xml;charset=utf-8"
      );
      onLog("system", `已导出可编辑矢量图 SVG (${preset.label})`);
    } finally {
      svgChart?.dispose();
      document.body.removeChild(container);
    }
  };

  const rangeLabel = `${Math.round(zoomRange[0])}%–${Math.round(zoomRange[1])}%`;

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
      {/* Compact Primary Toolbar */}
      <div
        className="px-3 py-2 flex flex-wrap items-center gap-2 shrink-0"
        style={{
          borderBottom: "1px solid var(--border-subtle)",
          backgroundColor: "var(--bg-subtle)",
        }}
      >
        <div className="flex items-center gap-1.5">
          <LineChart className="w-4 h-4 shrink-0" style={{ color: "var(--ok)" }} />
          <span className="text-xs font-semibold whitespace-nowrap">XVG 出版级绘图</span>
        </div>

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
                className="gmx-btn gmx-btn-sm font-mono text-[11px] whitespace-nowrap"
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
          <button type="button" onClick={handleBrowseXvg} className="gmx-btn gmx-btn-sm">
            <FolderOpen className="w-3.5 h-3.5" />
            打开 XVG
          </button>
          <button
            type="button"
            onClick={() => setControlsOpen((v) => !v)}
            className="gmx-btn gmx-btn-sm"
            style={
              controlsOpen
                ? { borderColor: "var(--accent)", color: "var(--accent)", backgroundColor: "var(--accent-soft)" }
                : undefined
            }
            title="打开可拖拽调参浮窗（也可右键图表呼出）"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            调参浮窗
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
            onClick={handleExportSvg}
            disabled={loaded.length === 0}
            className="gmx-btn gmx-btn-sm"
            title="导出科研可编辑矢量 SVG"
          >
            <Download className="w-3.5 h-3.5" />
            SVG
          </button>
          <button
            type="button"
            onClick={handleExportPng}
            disabled={loaded.length === 0}
            className="gmx-btn gmx-btn-sm gmx-btn-primary"
          >
            <Download className="w-3.5 h-3.5" />
            600 DPI PNG
          </button>
        </div>
      </div>

      {/* Live Equilibrium Statistics Strip */}
      {stats.length > 0 && (
        <div
          className="px-3 py-1.5 flex flex-wrap items-center gap-2 text-[11px] font-mono shrink-0"
          style={{
            borderBottom: "1px solid var(--border-subtle)",
            backgroundColor: "var(--bg-panel)",
          }}
        >
          <span style={{ color: "var(--text-muted)" }}>区间 [{rangeLabel}]:</span>
          {stats.map((st) => (
            <span
              key={st.name}
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded"
              style={{
                backgroundColor: "var(--bg-subtle)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: st.color }} />
              <strong style={{ color: "var(--text-primary)" }}>{st.name}:</strong>
              <span>
                {st.mean.toFixed(4)} ± {st.sd.toFixed(4)}
              </span>
            </span>
          ))}
        </div>
      )}

      {/* Full-Bleed ECharts Canvas (right-click opens FloatingPlotCard) */}
      <div
        className="relative flex-1 min-h-[260px] w-full"
        onContextMenu={(e) => {
          e.preventDefault();
          setControlsOpen(true);
        }}
        style={
          chartPreset === "transparent_ink"
            ? {
                backgroundImage:
                  "linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%)",
                backgroundSize: "16px 16px",
                backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0px",
                backgroundColor: "#f8fafc",
              }
            : undefined
        }
      >
        <div ref={chartDivRef} className="w-full h-full" />
      </div>

      {/* Draggable & Resizable Publication Plot Controls */}
      <FloatingPlotCard
        id="xvg-plot-controls"
        title="出版级出图与统计导出调参"
        open={controlsOpen}
        onClose={() => setControlsOpen(false)}
        defaultWidth={370}
        defaultHeight={450}
      >
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(145px,1fr))] gap-2.5">
            <div>
              <label className="gmx-label">出图主题预设 (解耦 UI)</label>
              <select
                value={chartPreset}
                onChange={(e) => setChartPreset(e.target.value as ChartPresetId)}
                className="gmx-select"
              >
                {(Object.keys(CHART_PRESETS) as ChartPresetId[]).map((pid) => (
                  <option key={pid} value={pid}>
                    {CHART_PRESETS[pid].label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="gmx-label">文献配色方案</label>
              <select
                value={paletteId}
                onChange={(e) => setPaletteId(e.target.value as PaletteId)}
                className="gmx-select"
              >
                {(Object.keys(SCIENTIFIC_PALETTES) as PaletteId[]).map((pid) => (
                  <option key={pid} value={pid}>
                    {SCIENTIFIC_PALETTES[pid].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="gmx-label">坐标轴与曲线样式</div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: "四轴内刻度框", active: originBox, toggle: () => setOriginBox((v) => !v) },
                { label: "网格线", active: showGrid, toggle: () => setShowGrid((v) => !v) },
                { label: "曲线平滑", active: smooth, toggle: () => setSmooth((v) => !v) },
                { label: "X 轴反转", active: reverseX, toggle: () => setReverseX((v) => !v) },
                { label: "Y 轴反转", active: reverseY, toggle: () => setReverseY((v) => !v) },
              ].map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={opt.toggle}
                  className="gmx-btn gmx-btn-sm whitespace-nowrap"
                  style={
                    opt.active
                      ? { borderColor: "var(--accent)", color: "var(--accent)", backgroundColor: "var(--accent-soft)" }
                      : undefined
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div
            className="pt-2.5 space-y-2"
            style={{ borderTop: "1px solid var(--border-subtle)" }}
          >
            <div className="gmx-label">统计结果多格式导出 ({stats.length} 条曲线)</div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={stats.length === 0}
                onClick={() => {
                  triggerTextDownload(
                    `gromacs_stats_${Date.now()}.csv`,
                    buildStatsCsv(stats, rangeLabel),
                    "text/csv;charset=utf-8"
                  );
                  onLog("system", "已导出统计表格 CSV");
                }}
                className="gmx-btn gmx-btn-sm"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                CSV
              </button>
              <button
                type="button"
                disabled={stats.length === 0}
                onClick={() => {
                  triggerTextDownload(
                    `gromacs_stats_${Date.now()}.tex`,
                    buildStatsLatexTable(stats, rangeLabel),
                    "text/plain;charset=utf-8"
                  );
                  onLog("system", "已导出 LaTeX 三线表 (.tex)");
                }}
                className="gmx-btn gmx-btn-sm"
              >
                LaTeX
              </button>
              <button
                type="button"
                disabled={stats.length === 0}
                onClick={() => {
                  triggerTextDownload(
                    `gromacs_stats_${Date.now()}.doc`,
                    buildStatsWordThreeLineHtml(stats, rangeLabel),
                    "application/msword;charset=utf-8"
                  );
                  onLog("system", "已导出 Word 三线表 (.doc)");
                }}
                className="gmx-btn gmx-btn-sm"
              >
                Word 三线表
              </button>
            </div>
          </div>

          <p className="text-[11px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
            提示：右键图表区域可随时呼出此浮窗。默认使用 ACS 纯白粗体出图主题，与界面深浅色完全解耦；X/Y 反轴开关成对提供以适配 IR/倒序坐标。
          </p>
        </div>
      </FloatingPlotCard>
    </div>
  );
};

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

type PaletteId =
  | "opv_binary"
  | "opv_ternary"
  | "nature_npg"
  | "adv_mater"
  | "jacs_acs"
  | "science_aaas";

const PUBLICATION_FONT = 'Arial, "Microsoft YaHei", "Microsoft YaHei UI", sans-serif';

const SCIENTIFIC_PALETTES: Record<PaletteId, { label: string; colors: string[] }> = {
  opv_binary: {
    label: "OPV 二元体系",
    colors: ["#17304C", "#D95F43", "#1F6F78", "#8A7DB3", "#D5A44C", "#5C6B73"],
  },
  opv_ternary: {
    label: "OPV 三元体系",
    colors: ["#17304C", "#1F6F78", "#E07A5F", "#7A5195", "#D5A44C", "#4D9078"],
  },
  nature_npg: {
    label: "Nature (NPG)",
    colors: ["#E64B35", "#4DBBD5", "#00A087", "#3C5488", "#F39B7F", "#8491B4"],
  },
  adv_mater: {
    label: "Adv. Mater.",
    colors: ["#1D3557", "#E63946", "#2A9D8F", "#E9C46A", "#457B9D", "#6D597A"],
  },
  jacs_acs: {
    label: "JACS / ACS",
    colors: ["#003F5C", "#BC5090", "#FF6361", "#FFA600", "#58508D", "#2F4B7C"],
  },
  science_aaas: {
    label: "Science (AAAS)",
    colors: ["#3B4992", "#EE0000", "#008B45", "#631879", "#008280", "#BB0021"],
  },
};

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
  const [paperMode, setPaperMode] = useState(true);
  const [originBox, setOriginBox] = useState(true);
  const [showGrid, setShowGrid] = useState(false);
  const [paletteId, setPaletteId] = useState<PaletteId>("opv_binary");
  const [zoomRange, setZoomRange] = useState<[number, number]>([0, 100]);

  const activeColors = SCIENTIFIC_PALETTES[paletteId].colors;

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
          color: activeColors[colorIdx % activeColors.length],
        });
        colorIdx++;
      }
    }
    return rows;
  }, [loaded, zoomRange, activeColors]);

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

  const resolveCanvasColors = () => {
    const isLightCanvas = paperMode || theme === "light" || theme === "ivory";
    const bgColor = paperMode
      ? "#ffffff"
      : theme === "light"
      ? "#ffffff"
      : theme === "ivory"
      ? "#fffefb"
      : theme === "graphite"
      ? "#191c22"
      : theme === "nord"
      ? "#3b4252"
      : "#11192c";
    const textColor = isLightCanvas ? "#0f172a" : "#eceff4";
    const axisColor = isLightCanvas ? "#1e293b" : "#94a3b8";
    const splitColor = isLightCanvas ? "#cbd5e1" : "#334155";
    return { bgColor, textColor, axisColor, splitColor };
  };

  const buildChartOption = (includeDataZoom: boolean): echarts.EChartsOption => {
    const { bgColor, textColor, axisColor, splitColor } = resolveCanvasColors();
    const series: echarts.SeriesOption[] = [];
    let colorIdx = 0;
    for (const item of loaded) {
      for (const s of item.data.series) {
        const lineColor = activeColors[colorIdx % activeColors.length];
        series.push({
          name:
            loaded.length > 1 ? `${item.fileName} · ${s.label}` : s.label,
          type: "line",
          smooth,
          showSymbol: false,
          sampling: "lttb",
          lineStyle: {
            width: 2.3,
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
        fontSize: 13,
        fontWeight: 700,
      },
      axisLine: {
        show: true,
        onZero: false,
        lineStyle: { color: axisColor, width: 1.8 },
      },
      axisTick: {
        show: true,
        inside: true,
        length: 5.5,
        lineStyle: { color: axisColor, width: 1.6 },
      },
      minorTick: {
        show: true,
        splitNumber: 2,
        length: 3.2,
        lineStyle: { color: axisColor, width: 1.2 },
      },
      axisLabel: {
        color: textColor,
        fontFamily: PUBLICATION_FONT,
        fontSize: 11.5,
        fontWeight: 700,
      },
      splitLine: {
        show: showGrid,
        lineStyle: { color: splitColor, type: "dotted" as const, width: 0.8 },
      },
      scale: true,
    };

    return {
      backgroundColor: bgColor,
      animation: includeDataZoom,
      animationDuration: includeDataZoom ? 220 : 0,
      textStyle: { fontFamily: PUBLICATION_FONT },
      title: {
        text:
          loaded.length === 1
            ? first?.title || loaded[0].fileName
            : loaded.length > 1
            ? `多曲线对比 (${loaded.map((l) => l.fileName).join(" + ")})`
            : "请选择或双击工作区 .xvg 文件开始分析",
        left: "center",
        top: 10,
        textStyle: {
          color: textColor,
          fontFamily: PUBLICATION_FONT,
          fontSize: 14,
          fontWeight: 700,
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
        left: 72,
        right: 26,
        top: 66,
        bottom: includeDataZoom ? 74 : 52,
      },
      xAxis: {
        ...axisCommon,
        name: first?.x_label || "Time (ps)",
        nameGap: 28,
      },
      yAxis: {
        ...axisCommon,
        name: first?.y_label || "Value",
        nameGap: 50,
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

  // Update chart option
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setOption(buildChartOption(true), true);
  }, [loaded, smooth, paperMode, originBox, showGrid, paletteId, theme]);

  const handleExportPng = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const { bgColor } = resolveCanvasColors();
    const url = chart.getDataURL({
      type: "png",
      pixelRatio: 4,
      backgroundColor: bgColor,
    });
    const a = document.createElement("a");
    a.href = url;
    a.download = `gromacs_publication_${Date.now()}.png`;
    a.click();
    onLog("system", "已导出 600 DPI 科研级高清图 PNG (Arial + 微软雅黑)");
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
      const blob = new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `gromacs_publication_${Date.now()}.svg`;
      a.click();
      URL.revokeObjectURL(url);
      onLog("system", "已导出可编辑矢量图 SVG (Arial + 微软雅黑)");
    } finally {
      svgChart?.dispose();
      document.body.removeChild(container);
    }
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
          <select
            value={paletteId}
            onChange={(e) => setPaletteId(e.target.value as PaletteId)}
            title="选择科研文献配色方案"
            className="gmx-select text-[11.5px] py-1 px-2"
          >
            {(Object.keys(SCIENTIFIC_PALETTES) as PaletteId[]).map((pid) => (
              <option key={pid} value={pid}>
                {SCIENTIFIC_PALETTES[pid].label}
              </option>
            ))}
          </select>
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
            onClick={() => setOriginBox((v) => !v)}
            className="gmx-btn gmx-btn-sm"
            style={
              originBox
                ? { borderColor: "var(--accent)", color: "var(--accent)" }
                : undefined
            }
          >
            四轴内刻度
          </button>
          <button
            type="button"
            onClick={() => setShowGrid((v) => !v)}
            className="gmx-btn gmx-btn-sm"
            style={
              showGrid
                ? { borderColor: "var(--accent)", color: "var(--accent)" }
                : undefined
            }
          >
            网格线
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
            onClick={handleExportSvg}
            disabled={loaded.length === 0}
            className="gmx-btn gmx-btn-sm"
            title="导出科研可编辑矢量 SVG"
          >
            <Download className="w-3.5 h-3.5" />
            矢量 SVG
          </button>
          <button
            type="button"
            onClick={handleExportPng}
            disabled={loaded.length === 0}
            className="gmx-btn gmx-btn-sm gmx-btn-primary"
          >
            <Download className="w-3.5 h-3.5" />
            高清 PNG (600 DPI)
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

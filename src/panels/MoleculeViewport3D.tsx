import React, { useEffect, useRef, useState } from "react";
import {
  Box,
  Camera,
  Eye,
  EyeOff,
  FolderOpen,
  Layers,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import * as $3Dmol from "3dmol";
import type { Structure3DData, ThemeMode, WorkspaceOverview } from "../types/gromacs";
import { loadStructure3D, pickFile } from "../services/tauriBridge";
import { autoContrastTextColor } from "../utils/appearance";

interface MoleculeViewport3DProps {
  workDir: string;
  overview: WorkspaceOverview | null;
  activeStructureFile: string;
  theme: ThemeMode;
  onChangeFile: (file: string) => void;
  onLog: (stream: "stdout" | "stderr" | "system", text: string) => void;
}

type RenderStyle = "ballstick" | "licorice" | "stick" | "cartoon" | "sphere" | "line";
type ColorScheme = "default" | "chain" | "residue" | "spectrum";
type CanvasBg = "auto" | "white" | "dark" | "black";
type LabelScope = "off" | "heavy" | "all";

function resolveThemeCanvasBg(theme: ThemeMode): string {
  switch (theme) {
    case "light":
      return "#f8fafc";
    case "ivory":
      return "#faf7f2";
    case "cyan":
      return "#eef6f8";
    case "nord":
      return "#2e3440";
    case "graphite":
      return "#14171d";
    case "emerald":
      return "#121715";
    case "amber":
      return "#161411";
    case "obsidian":
      return "#050507";
    case "midnight":
    default:
      return "#0c1324";
  }
}

function joinPath(dir: string, file: string): string {
  if (!file) return dir;
  if (/^[a-zA-Z]:[\\/]/.test(file) || file.startsWith("/")) return file;
  return `${dir.replace(/[\\/]+$/, "")}/${file}`;
}

export const MoleculeViewport3D: React.FC<MoleculeViewport3DProps> = ({
  workDir,
  overview,
  activeStructureFile,
  theme,
  onChangeFile,
  onLog,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<any>(null);

  const [data, setData] = useState<Structure3DData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [renderStyle, setRenderStyle] = useState<RenderStyle>("ballstick");
  const [colorScheme, setColorScheme] = useState<ColorScheme>("default");
  const [showSolvent, setShowSolvent] = useState(false);
  const [showBox, setShowBox] = useState(true);
  const [canvasBg, setCanvasBg] = useState<CanvasBg>("auto");
  const [enableZCut, setEnableZCut] = useState(false);
  const [zCutRatio, setZCutRatio] = useState(0.75);
  const [labelScope, setLabelScope] = useState<LabelScope>("off");
  const [pickedAtomInfo, setPickedAtomInfo] = useState<string>("");

  const availableFiles = [
    ...(overview?.gro_files ?? []),
    ...(overview?.pdb_files ?? []),
  ];

  // Auto-pick a file if none selected yet
  useEffect(() => {
    if (!activeStructureFile && availableFiles.length > 0) {
      const preferred =
        availableFiles.find((f) => f === "md.gro") ||
        availableFiles.find((f) => f === "npt.gro") ||
        availableFiles.find((f) => f === "em.gro") ||
        availableFiles[0];
      onChangeFile(preferred);
    }
  }, [activeStructureFile, availableFiles.join(",")]);

  // Load structure from Rust backend
  const reloadStructure = async (targetFile: string) => {
    if (!targetFile) return;
    setLoading(true);
    setError(null);
    try {
      const fullPath = joinPath(workDir, targetFile);
      const res = await loadStructure3D(fullPath, 4500);
      setData(res);
      onLog(
        "system",
        `3D 视口已加载 ${res.file_name} (总原子 ${res.total_atoms}，溶质 ${res.solute_atoms}，溶剂 ${res.solvent_atoms})`
      );
    } catch (err) {
      setError(String(err));
      onLog("stderr", `加载 3D 结构失败: ${err}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Explicitly clear previous molecule's selection/overlays on structure switch
    setPickedAtomInfo("");
    setError(null);
    if (activeStructureFile) {
      reloadStructure(activeStructureFile);
    } else {
      setData(null);
    }
  }, [workDir, activeStructureFile]);

  // Initialize 3Dmol WebGL viewer + ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const viewer = ($3Dmol as any).createViewer(el, {
      backgroundColor: resolveThemeCanvasBg(theme),
      antialias: true,
    });
    viewerRef.current = viewer;

    const ro = new ResizeObserver(() => {
      try {
        viewer.resize();
        viewer.render();
      } catch {
        /* ignore during unmount */
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      try {
        viewer.clear();
      } catch {
        /* ignore */
      }
      viewerRef.current = null;
    };
  }, []);

  // Re-render scene whenever data or visual controls change
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    const bgHex =
      canvasBg === "white"
        ? "#ffffff"
        : canvasBg === "black"
        ? "#05070a"
        : canvasBg === "dark"
        ? "#181c24"
        : resolveThemeCanvasBg(theme);

    viewer.setBackgroundColor(bgHex, 1.0);
    viewer.clear();

    if (!data?.pdb_data) {
      viewer.render();
      return;
    }

    const model = viewer.addModel(data.pdb_data, "pdb", { keepH: true });
    const solventSel = { resn: ["SOL", "HOH", "WAT", "TIP3", "SPC"] };
    const soluteSel = { not: solventSel };

    const colorSpec =
      colorScheme === "chain"
        ? { colorscheme: "chain" }
        : colorScheme === "residue"
        ? { colorscheme: "amino" }
        : colorScheme === "spectrum"
        ? { color: "spectrum" }
        : { colorscheme: "Jmol" };

    let soluteStyle: Record<string, any>;
    switch (renderStyle) {
      case "licorice":
        soluteStyle = {
          stick: { radius: 0.16, ...colorSpec },
          sphere: { radius: 0.16, ...colorSpec },
        };
        break;
      case "stick":
        soluteStyle = { stick: { radius: 0.18, ...colorSpec } };
        break;
      case "cartoon":
        soluteStyle = {
          cartoon: { ...colorSpec },
          stick: { radius: 0.12, ...colorSpec },
        };
        break;
      case "sphere":
        soluteStyle = { sphere: { scale: 0.85, ...colorSpec } };
        break;
      case "line":
        soluteStyle = { line: { linewidth: 2, ...colorSpec } };
        break;
      case "ballstick":
      default:
        soluteStyle = {
          stick: { radius: 0.14, ...colorSpec },
          sphere: { scale: 0.28, ...colorSpec },
        };
        break;
    }

    viewer.setStyle(soluteSel, soluteStyle);

    if (showSolvent) {
      viewer.setStyle(solventSel, {
        line: { color: "#38bdf8", opacity: 0.45 },
      });
    } else {
      viewer.setStyle(solventSel, {});
    }

    // Draw periodic unit cell wireframe (box_dims is in nm -> convert to Å)
    if (showBox && data.box_dims[0] > 0 && data.box_dims[1] > 0 && data.box_dims[2] > 0) {
      const bx = data.box_dims[0] * 10;
      const by = data.box_dims[1] * 10;
      const bz = data.box_dims[2] * 10;
      const boxColor = bgHex === "#ffffff" || bgHex === "#f8fafc" ? "#64748b" : "#94a3b8";
      const edges: Array<[[number, number, number], [number, number, number]]> = [
        [[0, 0, 0], [bx, 0, 0]], [[bx, 0, 0], [bx, by, 0]], [[bx, by, 0], [0, by, 0]], [[0, by, 0], [0, 0, 0]],
        [[0, 0, bz], [bx, 0, bz]], [[bx, 0, bz], [bx, by, bz]], [[bx, by, bz], [0, by, bz]], [[0, by, bz], [0, 0, bz]],
        [[0, 0, 0], [0, 0, bz]], [[bx, 0, 0], [bx, 0, bz]], [[bx, by, 0], [bx, by, bz]], [[0, by, 0], [0, by, bz]],
      ];
      for (const [s, e] of edges) {
        viewer.addLine({
          start: { x: s[0], y: s[1], z: s[2] },
          end: { x: e[0], y: e[1], z: e[2] },
          color: boxColor,
          dashed: true,
          dashLength: 0.6,
          gapLength: 0.4,
          opacity: 0.65,
        });
      }
    }

    // Optional SA Z-Cut plane
    if (enableZCut) {
      const bx = Math.max(data.box_dims[0] * 10, 20);
      const by = Math.max(data.box_dims[1] * 10, 20);
      const zMinA = data.z_min * 10;
      const zMaxA = Math.max(data.z_max * 10, data.box_dims[2] * 10);
      const zCutA = zMinA + (zMaxA - zMinA) * zCutRatio;
      viewer.addBox({
        center: { x: bx / 2, y: by / 2, z: zCutA },
        dimensions: { w: bx, h: by, d: 0.35 },
        color: "#f43f5e",
        opacity: 0.35,
      });
    }

    // Independent atom labels (OFF by default, never overrides user scope choice)
    if (labelScope !== "off") {
      const targetAtoms = model
        .selectedAtoms(soluteSel)
        .filter((a: any) => (labelScope === "heavy" ? a.elem !== "H" : true));
      const labelFg = autoContrastTextColor(bgHex);
      for (const atom of targetAtoms) {
        viewer.addLabel(atom.atom || atom.elem, {
          position: { x: atom.x, y: atom.y, z: atom.z },
          fontSize: 10,
          fontColor: labelFg,
          backgroundColor: bgHex,
          backgroundOpacity: 0.65,
          borderThickness: 0,
          inFront: true,
        });
      }
    }

    // Click atom to inspect
    model.setClickable({}, true, (atom: any) => {
      if (!atom) return;
      setPickedAtomInfo(
        `${atom.resn}${atom.resi}:${atom.atom} (${atom.elem}) · (${(atom.x / 10).toFixed(3)}, ${(atom.y / 10).toFixed(3)}, ${(atom.z / 10).toFixed(3)}) nm`
      );
    });

    viewer.zoomTo(showSolvent ? {} : soluteSel);
    viewer.render();
  }, [
    data,
    renderStyle,
    colorScheme,
    showSolvent,
    showBox,
    canvasBg,
    enableZCut,
    zCutRatio,
    labelScope,
    theme,
  ]);

  const applyViewPreset = (preset: "front" | "side" | "top" | "reset") => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer.zoomTo();
    if (preset === "side") {
      viewer.rotate(90, "y");
    } else if (preset === "top") {
      viewer.rotate(90, "x");
    }
    viewer.render();
  };

  const handleExportPng = () => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    try {
      const uri = viewer.pngURI();
      const a = document.createElement("a");
      a.href = uri;
      a.download = `${(activeStructureFile || "structure").replace(/\.[^.]+$/, "")}_3d.png`;
      a.click();
      onLog("system", "已导出 3D 分子高清 PNG 截图");
    } catch (err) {
      onLog("stderr", `PNG 导出失败: ${err}`);
    }
  };

  const handlePickExternal = async () => {
    const picked = await pickFile({
      initialPath: workDir,
      filterName: "Structure Files",
      extensions: ["gro", "pdb"],
    });
    if (picked) {
      onChangeFile(picked);
    }
  };

  return (
    <div className="gmx-panel flex flex-col overflow-hidden">
      {/* Top Professional 3D Toolbar */}
      <div
        className="px-3 py-2 flex flex-wrap items-center gap-2 shrink-0"
        style={{
          borderBottom: "1px solid var(--border-subtle)",
          backgroundColor: "var(--bg-subtle)",
        }}
      >
        <div className="flex items-center gap-1.5">
          <Box className="w-4 h-4 shrink-0" style={{ color: "var(--accent)" }} />
          <select
            value={activeStructureFile}
            onChange={(e) => onChangeFile(e.target.value)}
            className="gmx-select h-7 w-[170px] font-mono text-[11.5px]"
          >
            {availableFiles.length === 0 && (
              <option value={activeStructureFile || "md.gro"}>
                {activeStructureFile || "未选择结构"}
              </option>
            )}
            {availableFiles.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handlePickExternal}
            title="打开任意外部 .gro / .pdb 文件"
            className="gmx-btn gmx-btn-sm px-2"
          >
            <FolderOpen className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => reloadStructure(activeStructureFile)}
            title="重新读取结构"
            className="gmx-btn gmx-btn-sm px-2"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>

        <div className="h-4 w-px" style={{ backgroundColor: "var(--border-strong)" }} />

        <select
          value={renderStyle}
          onChange={(e) => setRenderStyle(e.target.value as RenderStyle)}
          className="gmx-select gmx-select-inline h-7 text-[11.5px]"
          title="渲染样式"
        >
          <option value="ballstick">球棍 (Ball & Stick)</option>
          <option value="licorice">甘草棒 (Licorice 0.16Å)</option>
          <option value="stick">棍状 (Stick)</option>
          <option value="cartoon">飘带 (Cartoon)</option>
          <option value="sphere">范德华球 (Sphere)</option>
          <option value="line">线框 (Line)</option>
        </select>

        <select
          value={labelScope}
          onChange={(e) => setLabelScope(e.target.value as LabelScope)}
          className="gmx-select gmx-select-inline h-7 text-[11.5px]"
          title="原子标签（与着色独立开关，默认关闭）"
        >
          <option value="off">标签: 关</option>
          <option value="heavy">标签: 非氢</option>
          <option value="all">标签: 全部</option>
        </select>

        <select
          value={colorScheme}
          onChange={(e) => setColorScheme(e.target.value as ColorScheme)}
          className="gmx-select gmx-select-inline h-7 text-[11.5px]"
          title="着色方案"
        >
          <option value="default">元素着色 (CPK)</option>
          <option value="chain">按链着色</option>
          <option value="residue">按残基着色</option>
          <option value="spectrum">彩虹渐变</option>
        </select>

        <button
          type="button"
          onClick={() => setShowSolvent((v) => !v)}
          className="gmx-btn gmx-btn-sm"
          style={
            showSolvent
              ? { borderColor: "var(--accent-border)", color: "var(--accent)" }
              : undefined
          }
        >
          {showSolvent ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          {showSolvent ? "隐藏水分子" : "显示水分子"}
        </button>

        <button
          type="button"
          onClick={() => setShowBox((v) => !v)}
          className="gmx-btn gmx-btn-sm"
          style={
            showBox
              ? { borderColor: "var(--accent-border)", color: "var(--accent)" }
              : undefined
          }
        >
          晶胞框
        </button>

        <button
          type="button"
          onClick={() => setEnableZCut((v) => !v)}
          className="gmx-btn gmx-btn-sm"
          style={
            enableZCut
              ? { borderColor: "var(--danger)", color: "var(--danger)" }
              : undefined
          }
        >
          <Layers className="w-3.5 h-3.5" />
          SA Z-切片
        </button>

        <select
          value={canvasBg}
          onChange={(e) => setCanvasBg(e.target.value as CanvasBg)}
          className="gmx-select gmx-select-inline h-7 text-[11.5px]"
          title="画布背景"
        >
          <option value="auto">背景: 跟随主题</option>
          <option value="white">背景: 论文纯白</option>
          <option value="dark">背景: 深灰</option>
          <option value="black">背景: 纯黑</option>
        </select>

        <div className="ml-auto flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => applyViewPreset("front")}
            className="gmx-btn gmx-btn-sm px-2"
            title="正视图"
          >
            正
          </button>
          <button
            type="button"
            onClick={() => applyViewPreset("side")}
            className="gmx-btn gmx-btn-sm px-2"
            title="侧视图"
          >
            侧
          </button>
          <button
            type="button"
            onClick={() => applyViewPreset("top")}
            className="gmx-btn gmx-btn-sm px-2"
            title="顶视图"
          >
            顶
          </button>
          <button
            type="button"
            onClick={() => applyViewPreset("reset")}
            className="gmx-btn gmx-btn-sm"
            title="重置居中视角"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            复位
          </button>
          <button
            type="button"
            onClick={handleExportPng}
            className="gmx-btn gmx-btn-sm gmx-btn-primary"
          >
            <Camera className="w-3.5 h-3.5" />
            导出 PNG
          </button>
        </div>
      </div>

      {/* Optional SA Z-Cut Slider Bar */}
      {enableZCut && data && (
        <div
          className="px-3 py-1.5 flex items-center gap-3 text-[11.5px] shrink-0"
          style={{
            borderBottom: "1px solid var(--border-subtle)",
            backgroundColor: "var(--bg-panel)",
          }}
        >
          <span className="font-medium shrink-0" style={{ color: "var(--danger)" }}>
            SA Z 蒸发切割面:
          </span>
          <input
            type="range"
            min={0.05}
            max={0.95}
            step={0.01}
            value={zCutRatio}
            onChange={(e) => setZCutRatio(Number(e.target.value))}
            className="flex-1 accent-rose-500"
          />
          <span className="font-mono shrink-0" style={{ color: "var(--text-primary)" }}>
            {(
              data.z_min +
              (Math.max(data.z_max, data.box_dims[2]) - data.z_min) * zCutRatio
            ).toFixed(2)}{" "}
            nm ({Math.round(zCutRatio * 100)}%)
          </span>
        </div>
      )}

      {/* Full-Bleed WebGL Canvas */}
      <div className="relative flex-1 min-h-[260px] w-full overflow-hidden">
        <div ref={containerRef} className="w-full h-full relative" />

        {loading && (
          <div
            className="absolute inset-0 flex items-center justify-center text-xs font-medium backdrop-blur-[1px]"
            style={{ backgroundColor: "rgba(0,0,0,0.2)", color: "#fff" }}
          >
            正在解析结构并构建 WebGL 化学键...
          </div>
        )}

        {error && (
          <div
            className="absolute top-3 left-3 right-3 p-3 rounded-lg text-xs font-mono"
            style={{
              backgroundColor: "var(--danger-soft)",
              border: "1px solid var(--danger)",
              color: "var(--danger)",
            }}
          >
            {error}
          </div>
        )}
      </div>

      {/* Bottom Scientific Status Bar */}
      <div
        className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono shrink-0"
        style={{
          borderTop: "1px solid var(--border-subtle)",
          backgroundColor: "var(--bg-subtle)",
          color: "var(--text-secondary)",
        }}
      >
        <div className="flex flex-wrap items-center gap-3">
          {data ? (
            <>
              <span>
                总原子: <strong style={{ color: "var(--text-primary)" }}>{data.total_atoms}</strong>
              </span>
              <span>
                溶质: <strong style={{ color: "var(--accent)" }}>{data.solute_atoms}</strong>
              </span>
              <span>
                溶剂: <strong>{data.solvent_atoms}</strong>
              </span>
              {data.box_dims[0] > 0 && (
                <span>
                  Box:{" "}
                  <strong style={{ color: "var(--text-primary)" }}>
                    {data.box_dims[0].toFixed(2)}×{data.box_dims[1].toFixed(2)}×
                    {data.box_dims[2].toFixed(2)} nm
                  </strong>
                </span>
              )}
              <span className="hidden sm:inline">
                组分:{" "}
                {data.residue_counts
                  .slice(0, 5)
                  .map(([r, c]) => `${r}(${c})`)
                  .join(" · ")}
              </span>
            </>
          ) : (
            <span>左键旋转 · 滚轮缩放 · 右键平移 · 点击原子查看坐标</span>
          )}
        </div>
        {pickedAtomInfo && (
          <span style={{ color: "var(--accent)" }}>{pickedAtomInfo}</span>
        )}
      </div>
    </div>
  );
};

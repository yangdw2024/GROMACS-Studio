import React, { useState } from "react";
import { LineChart, Play, BarChart2 } from "lucide-react";
import type { CommandSpec, Language } from "../types/gromacs";
import { buildAnalysisCommand } from "../services/tauriBridge";
import { FilePathInput } from "../components/FilePathInput";

interface AnalysisPlottingTabProps {
  lang: Language;
  workDir: string;
  onExecuteCommands: (cmds: CommandSpec[]) => void;
  onLog: (stream: "stdout" | "stderr" | "system", text: string) => void;
  onOpenXvgCanvas?: (xvgFile: string) => void;
}

const ANALYSIS_TOOLS: Array<{ key: string; label: string; defaultSel: string }> = [
  { key: "energy", label: "能量/温度/压力", defaultSel: "Potential" },
  { key: "rmsd", label: "构象 RMSD", defaultSel: "Backbone" },
  { key: "rmsf", label: "残基柔性 RMSF", defaultSel: "C-alpha" },
  { key: "gyrate", label: "回转半径 Rg", defaultSel: "Protein" },
  { key: "sasa", label: "溶剂可及面积 SASA", defaultSel: "Protein" },
  { key: "hbond", label: "氢键统计", defaultSel: "Protein" },
  { key: "rdf", label: "径向分布 RDF", defaultSel: "SOL" },
  { key: "msd", label: "均方位移 MSD", defaultSel: "SOL" },
  { key: "mindist", label: "最小接触距离", defaultSel: "Protein" },
  { key: "density", label: "数/质量密度分布", defaultSel: "SOL" },
  { key: "cluster", label: "构象聚类", defaultSel: "Backbone" },
  { key: "distance", label: "原子/组间距", defaultSel: "Protein" },
  { key: "angle", label: "键角/二面角", defaultSel: "Protein" },
  { key: "rama", label: "拉氏图", defaultSel: "Protein" },
];

export const AnalysisPlottingTab: React.FC<AnalysisPlottingTabProps> = ({
  workDir,
  onExecuteCommands,
  onLog,
  onOpenXvgCanvas,
}) => {
  const [gmxBin, setGmxBin] = useState(
    "D:/YDW/GROMACS-Studio/gromacs/gromacs-2025.1-SM120-AVX512/bin/gmx.exe"
  );
  const [tool, setTool] = useState("rmsd");
  const [tpr, setTpr] = useState("md.tpr");
  const [xtc, setXtc] = useState("md_center.xtc");
  const [edr, setEdr] = useState("md.edr");
  const [ndx, setNdx] = useState("");
  const [outXvg, setOutXvg] = useState("rmsd.xvg");
  const [sel, setSel] = useState("Backbone");
  const [refGrp, setRefGrp] = useState("Backbone");
  const [bPs, setBPs] = useState(0);
  const [ePs, setEPs] = useState(0);
  const [dtPs, setDtPs] = useState(0);

  const runAnalysis = async () => {
    const spec = await buildAnalysisCommand({
      key: tool,
      gmx: gmxBin,
      tpr,
      xtc,
      edr,
      ndx,
      workDir,
      bPs,
      ePs,
      dtPs,
      sel,
      refGrp,
      out: outXvg,
    });
    if (spec) {
      onExecuteCommands([spec]);
    } else {
      onLog("stderr", `未找到分析工具: ${tool}`);
    }
  };

  return (
    <div className="gmx-panel p-4 md:p-5 space-y-4">
      <div className="gmx-section space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-sm flex items-center gap-2">
            <LineChart className="w-4 h-4" style={{ color: "var(--ok)" }} />
            <span>轨迹与热力学分析计算器（结果一键推送至独立 XVG 绘图画布）</span>
          </div>
          <input
            value={gmxBin}
            onChange={(e) => setGmxBin(e.target.value)}
            className="gmx-input font-mono h-7 max-w-[340px] text-[11px]"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {ANALYSIS_TOOLS.map((t) => {
            const active = tool === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setTool(t.key);
                  setOutXvg(`${t.key}.xvg`);
                  setSel(t.defaultSel);
                }}
                className="px-2.5 py-1.5 rounded-lg text-xs transition flex items-center gap-1.5"
                style={{
                  backgroundColor: active ? "var(--bg-active)" : "var(--bg-panel)",
                  border: `1px solid ${active ? "var(--accent)" : "var(--border-subtle)"}`,
                  color: active ? "var(--accent)" : "var(--text-primary)",
                }}
              >
                <span className="font-mono font-semibold">{t.key}</span>
                <span className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
                  {t.label}
                </span>
              </button>
            );
          })}
        </div>

        <div className="gmx-grid-2">
          <FilePathInput label="拓扑/参考结构 (.tpr / .gro)" flagHint="-s" value={tpr} onChange={setTpr} extensions={["tpr", "gro"]} workDir={workDir} />
          <FilePathInput
            label={tool === "energy" ? "能量文件 (.edr)" : "轨迹文件 (.xtc / .trr)"}
            flagHint="-f"
            value={tool === "energy" ? edr : xtc}
            onChange={tool === "energy" ? setEdr : setXtc}
            extensions={tool === "energy" ? ["edr"] : ["xtc", "trr"]}
            workDir={workDir}
          />
          <FilePathInput label="输出曲线文件 (.xvg)" flagHint="-o" value={outXvg} onChange={setOutXvg} extensions={["xvg"]} workDir={workDir} />
          <FilePathInput label="自定义索引 (可选)" flagHint="-n" value={ndx} onChange={setNdx} placeholder="留空使用默认索引" extensions={["ndx"]} workDir={workDir} />
        </div>

        <div className="gmx-grid-4">
          <div>
            <label className="gmx-label">目标分析组 / 能量项</label>
            <input value={sel} onChange={(e) => setSel(e.target.value)} className="gmx-input font-mono" />
          </div>
          <div>
            <label className="gmx-label">叠合参考组</label>
            <input value={refGrp} onChange={(e) => setRefGrp(e.target.value)} className="gmx-input font-mono" />
          </div>
          <div>
            <label className="gmx-label">起始 -b / 结束 -e (ps)</label>
            <div className="grid grid-cols-2 gap-1.5">
              <input type="number" min={0} value={bPs} onChange={(e) => setBPs(Number(e.target.value))} className="gmx-input font-mono" />
              <input type="number" min={0} value={ePs} onChange={(e) => setEPs(Number(e.target.value))} className="gmx-input font-mono" />
            </div>
          </div>
          <div>
            <label className="gmx-label">采样步长 -dt (ps)</label>
            <input type="number" min={0} value={dtPs} onChange={(e) => setDtPs(Number(e.target.value))} className="gmx-input font-mono" />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={runAnalysis} className="gmx-btn gmx-btn-primary">
            <Play className="w-3.5 h-3.5" />
            运行 gmx {tool}
          </button>
          <button
            type="button"
            onClick={() => onOpenXvgCanvas?.(outXvg)}
            className="gmx-btn"
          >
            <BarChart2 className="w-3.5 h-3.5" style={{ color: "var(--ok)" }} />
            在独立 XVG 画布打开并统计 {outXvg}
          </button>
        </div>
      </div>
    </div>
  );
};

import React, { useState } from "react";
import { LineChart, Play, RefreshCw } from "lucide-react";
import type { CommandSpec, Language, XvgData } from "../types/gromacs";
import { buildAnalysisCommand, parseXvg } from "../services/tauriBridge";
import { XvgChart } from "../components/XvgChart";
import { FilePathInput } from "../components/FilePathInput";

interface AnalysisPlottingTabProps {
  lang: Language;
  workDir: string;
  onExecuteCommands: (cmds: CommandSpec[]) => void;
  onLog: (stream: "stdout" | "stderr" | "system", text: string) => void;
}

const ANALYSIS_TOOLS = [
  "rmsd", "rmsf", "gyrate", "sasa", "hbond", "rdf", "msd", "energy",
  "mindist", "cluster", "covar", "anaeig", "sham", "density", "dipdip",
  "angle", "distance", "rama", "trjconv",
];

export const AnalysisPlottingTab: React.FC<AnalysisPlottingTabProps> = ({
  lang,
  workDir,
  onExecuteCommands,
  onLog,
}) => {
  const [tool, setTool] = useState("rmsd");
  const [tpr, setTpr] = useState("md.tpr");
  const [xtc, setXtc] = useState("md.xtc");
  const [edr, setEdr] = useState("md.edr");
  const [ndx, setNdx] = useState("");
  const [outXvg, setOutXvg] = useState("rmsd.xvg");
  const [sel, setSel] = useState("Backbone");
  const [refGrp, setRefGrp] = useState("Backbone");
  const [bPs, setBPs] = useState(0);
  const [ePs, setEPs] = useState(0);
  const [dtPs, setDtPs] = useState(0);
  const [xvgData, setXvgData] = useState<XvgData | null>(null);

  const runAnalysis = async () => {
    const spec = await buildAnalysisCommand({
      key: tool,
      gmx: "gmx",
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

  const loadPlot = async () => {
    try {
      const targetPath = /^[a-zA-Z]:[\\/]/.test(outXvg)
        ? outXvg
        : `${workDir}/${outXvg}`;
      const data = await parseXvg(targetPath);
      setXvgData(data);
      onLog("system", `已加载 XVG 图表: ${data.title} (${data.series.length} 条曲线)`);
    } catch (err) {
      onLog("stderr", `读取 XVG 失败: ${err}`);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3.5">
        <div className="font-semibold text-slate-200 flex items-center gap-2">
          <LineChart className="w-4 h-4 text-sky-400" />
          <span>
            {lang === "zh"
              ? "19 项轨迹分析工具 & 交互式 XVG 绘图"
              : "19 Analysis Tools & Interactive XVG Plotter"}
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {ANALYSIS_TOOLS.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setTool(t);
                setOutXvg(`${t}.xvg`);
              }}
              className={`px-2.5 py-1 rounded-md border font-mono text-[11px] transition ${
                tool === t
                  ? "bg-sky-500/20 border-sky-500 text-sky-200"
                  : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700"
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          <FilePathInput
            label="输入拓扑/结构 (.tpr / .gro)"
            flagHint="-s"
            value={tpr}
            onChange={setTpr}
            extensions={["tpr", "gro"]}
            workDir={workDir}
          />
          <FilePathInput
            label={tool === "energy" ? "输入能量文件 (.edr)" : "输入轨迹文件 (.xtc / .trr)"}
            flagHint="-f"
            value={tool === "energy" ? edr : xtc}
            onChange={tool === "energy" ? setEdr : setXtc}
            extensions={tool === "energy" ? ["edr"] : ["xtc", "trr"]}
            workDir={workDir}
          />
          <FilePathInput
            label="输出图表文件 (.xvg)"
            flagHint="-o"
            value={outXvg}
            onChange={setOutXvg}
            extensions={["xvg"]}
            workDir={workDir}
          />
          <FilePathInput
            label="自定义索引文件 (可选)"
            flagHint="-n"
            value={ndx}
            onChange={setNdx}
            placeholder="留空则使用默认索引"
            extensions={["ndx"]}
            workDir={workDir}
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          <label className="space-y-1">
            <span className="text-[11px] text-slate-400">目标分析组</span>
            <input
              value={sel}
              onChange={(e) => setSel(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-slate-400">叠合参考组</span>
            <input
              value={refGrp}
              onChange={(e) => setRefGrp(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-slate-400">起始 -b (ps)</span>
            <input
              type="number"
              min={0}
              value={bPs}
              onChange={(e) => setBPs(Number(e.target.value))}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-slate-400">结束 -e (ps)</span>
            <input
              type="number"
              min={0}
              value={ePs}
              onChange={(e) => setEPs(Number(e.target.value))}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-slate-400">步长 -dt (ps)</span>
            <input
              type="number"
              min={0}
              value={dtPs}
              onChange={(e) => setDtPs(Number(e.target.value))}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={runAnalysis}
            className="px-4 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold flex items-center gap-1.5 transition"
          >
            <Play className="w-3.5 h-3.5" />
            {lang === "zh" ? `运行 gmx ${tool}` : `Run gmx ${tool}`}
          </button>
          <button
            type="button"
            onClick={loadPlot}
            className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center gap-1.5 transition"
          >
            <RefreshCw className="w-3.5 h-3.5 text-emerald-400" />
            {lang === "zh" ? `读取并绘制 ${outXvg}` : `Plot ${outXvg}`}
          </button>
        </div>
      </div>

      {xvgData && <XvgChart data={xvgData} />}
    </div>
  );
};

import React, { useState } from "react";
import { LineChart, Play, RefreshCw } from "lucide-react";
import type { CommandSpec, Language, XvgData } from "../types/gromacs";
import { buildAnalysisCommand, parseXvg } from "../services/tauriBridge";
import { XvgChart } from "../components/XvgChart";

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
  const [outXvg, setOutXvg] = useState("rmsd.xvg");
  const [sel, setSel] = useState("Backbone");
  const [xvgData, setXvgData] = useState<XvgData | null>(null);

  const runAnalysis = async () => {
    const spec = await buildAnalysisCommand({
      key: tool,
      gmx: "gmx",
      tpr,
      xtc,
      edr: "md.edr",
      ndx: "index.ndx",
      workDir,
      bPs: 0,
      ePs: 0,
      dtPs: 0,
      sel,
      refGrp: "Backbone",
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
      const data = await parseXvg(`${workDir}/${outXvg}`);
      setXvgData(data);
      onLog("system", `已加载 XVG 图表: ${data.title} (${data.series.length} 条曲线)`);
    } catch (err) {
      onLog("stderr", `读取 XVG 失败: ${err}`);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
        <div className="font-semibold text-slate-200 flex items-center gap-2">
          <LineChart className="w-4 h-4 text-sky-400" />
          <span>
            {lang === "zh" ? "19 项轨迹分析工具 & 交互式 XVG 绘图" : "19 Analysis Tools & Interactive XVG Plotter"}
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {ANALYSIS_TOOLS.map((t) => (
            <button
              key={t}
              onClick={() => {
                setTool(t);
                setOutXvg(`${t}.xvg`);
              }}
              className={`px-2.5 py-1 rounded-md border font-mono text-[11px] ${
                tool === t
                  ? "bg-sky-500/20 border-sky-500 text-sky-200"
                  : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700"
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <input
            value={tpr}
            onChange={(e) => setTpr(e.target.value)}
            placeholder="md.tpr"
            className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
          />
          <input
            value={xtc}
            onChange={(e) => setXtc(e.target.value)}
            placeholder="md.xtc"
            className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
          />
          <input
            value={sel}
            onChange={(e) => setSel(e.target.value)}
            placeholder="Selection / Group"
            className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
          />
          <input
            value={outXvg}
            onChange={(e) => setOutXvg(e.target.value)}
            placeholder="rmsd.xvg"
            className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={runAnalysis}
            className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold flex items-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5" />
            {lang === "zh" ? `运行 gmx ${tool}` : `Run gmx ${tool}`}
          </button>
          <button
            onClick={loadPlot}
            className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5 text-emerald-400" />
            {lang === "zh" ? "解析并绘制 XVG" : "Plot XVG"}
          </button>
        </div>
      </div>

      <XvgChart data={xvgData} />
    </div>
  );
};

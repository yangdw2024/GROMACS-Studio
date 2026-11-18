import React, { useState } from "react";
import { Film, Play } from "lucide-react";
import type { CommandSpec, Language } from "../types/gromacs";

interface TrajectoryTabProps {
  lang: Language;
  onExecuteCommands: (cmds: CommandSpec[]) => void;
}

const PBC_STEPS = [
  { id: 1, title: "1. whole (-pbc whole)", args: ["-pbc", "whole"] },
  { id: 2, title: "2. nojump (-pbc nojump)", args: ["-pbc", "nojump"] },
  { id: 3, title: "3. center (-center -pbc mol -ur compact)", args: ["-center", "-pbc", "mol", "-ur", "compact"] },
  { id: 4, title: "4. fit (-fit rot+trans)", args: ["-fit", "rot+trans"] },
  { id: 5, title: "5. dry (去溶剂干轨迹)", args: ["-n", "index.ndx"] },
];

export const TrajectoryTab: React.FC<TrajectoryTabProps> = ({ lang, onExecuteCommands }) => {
  const [tpr, setTpr] = useState("md.tpr");
  const [xtc, setXtc] = useState("md.xtc");
  const [outXtc, setOutXtc] = useState("md_pbc.xtc");
  const [stepId, setStepId] = useState(3);

  const runPbc = () => {
    const step = PBC_STEPS.find((s) => s.id === stepId) ?? PBC_STEPS[2];
    onExecuteCommands([
      {
        program: "gmx",
        args: ["trjconv", "-s", tpr, "-f", xtc, "-o", outXtc, ...step.args],
        stdin: "1\n0\n",
        description: `PBC Preprocessing: ${step.title}`,
      },
    ]);
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
        <div className="font-semibold text-slate-200 flex items-center gap-2">
          <Film className="w-4 h-4 text-sky-400" />
          <span>
            {lang === "zh"
              ? "5 步周期性边界 (PBC) 预处理 & 7 项轨迹格式转换"
              : "5-Step PBC Preprocessing & 7 Trajectory Format Tools"}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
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
            value={outXtc}
            onChange={(e) => setOutXtc(e.target.value)}
            placeholder="md_pbc.xtc"
            className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          {PBC_STEPS.map((s) => (
            <button
              key={s.id}
              onClick={() => setStepId(s.id)}
              className={`px-2.5 py-2 rounded-lg border text-left font-mono text-[11px] ${
                stepId === s.id
                  ? "bg-sky-500/15 border-sky-500 text-sky-200"
                  : "bg-slate-950 border-slate-800 text-slate-300"
              }`}
            >
              {s.title}
            </button>
          ))}
        </div>

        <button
          onClick={runPbc}
          className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold flex items-center gap-1.5"
        >
          <Play className="w-3.5 h-3.5" />
          {lang === "zh" ? "执行轨迹 PBC 处理" : "Run PBC Trjconv"}
        </button>
      </div>
    </div>
  );
};

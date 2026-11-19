import React, { useState } from "react";
import { Film, Play, Terminal } from "lucide-react";
import type { CommandSpec, Language } from "../types/gromacs";
import { FilePathInput } from "../components/FilePathInput";

interface TrajectoryTabProps {
  lang: Language;
  onExecuteCommands: (cmds: CommandSpec[]) => void;
}

const PBC_STEPS = [
  { id: 1, title: "1. whole (-pbc whole)", desc: "修复跨边界断裂分子", args: ["-pbc", "whole"], defaultStdin: "0\n", defaultOut: "md_whole.xtc" },
  { id: 2, title: "2. nojump (-pbc nojump)", desc: "消除分子跨盒瞬移", args: ["-pbc", "nojump"], defaultStdin: "0\n", defaultOut: "md_nojump.xtc" },
  { id: 3, title: "3. center (-center -pbc mol -ur compact)", desc: "居中溶质并紧致化盒子", args: ["-center", "-pbc", "mol", "-ur", "compact"], defaultStdin: "1\n0\n", defaultOut: "md_center.xtc" },
  { id: 4, title: "4. fit (-fit rot+trans)", desc: "去除平动与转动叠加", args: ["-fit", "rot+trans"], defaultStdin: "4\n0\n", defaultOut: "md_fit.xtc" },
  { id: 5, title: "5. dry (去溶剂干轨迹)", desc: "仅导出非水/溶质组", args: ["-pbc", "mol"], defaultStdin: "1\n", defaultOut: "md_dry.xtc" },
];

export const TrajectoryTab: React.FC<TrajectoryTabProps> = ({ lang, onExecuteCommands }) => {
  const [tpr, setTpr] = useState("md.tpr");
  const [xtc, setXtc] = useState("md.xtc");
  const [ndx, setNdx] = useState("");
  const [outXtc, setOutXtc] = useState("md_center.xtc");
  const [stepId, setStepId] = useState(3);
  const [stdinGroups, setStdinGroups] = useState("1 0");
  const [bPs, setBPs] = useState(0);
  const [ePs, setEPs] = useState(0);
  const [dtPs, setDtPs] = useState(0);

  const step = PBC_STEPS.find((s) => s.id === stepId) ?? PBC_STEPS[2];

  const buildSpec = (): CommandSpec => {
    const args = ["trjconv", "-s", tpr, "-f", xtc, "-o", outXtc, ...step.args];
    if (ndx.trim()) args.push("-n", ndx.trim());
    if (bPs > 0) args.push("-b", String(bPs));
    if (ePs > 0) args.push("-e", String(ePs));
    if (dtPs > 0) args.push("-dt", String(dtPs));
    const stdinLines = stdinGroups
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .join("\n");
    return {
      program: "gmx",
      args,
      stdin: stdinLines ? `${stdinLines}\n` : null,
      description: `PBC Preprocessing: ${step.title}`,
    };
  };

  const spec = buildSpec();

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3.5">
        <div className="font-semibold text-slate-200 flex items-center gap-2">
          <Film className="w-4 h-4 text-sky-400" />
          <span>
            {lang === "zh"
              ? "5 步周期性边界 (PBC) 预处理 & 轨迹截断重采样"
              : "5-Step PBC Preprocessing & Trajectory Slicing"}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <FilePathInput
            label="输入拓扑/结构 (.tpr / .gro)"
            flagHint="-s"
            value={tpr}
            onChange={setTpr}
            extensions={["tpr", "gro"]}
          />
          <FilePathInput
            label="输入轨迹文件 (.xtc / .trr)"
            flagHint="-f"
            value={xtc}
            onChange={setXtc}
            extensions={["xtc", "trr"]}
          />
          <FilePathInput
            label="输出轨迹文件 (.xtc / .pdb / .gro)"
            flagHint="-o"
            value={outXtc}
            onChange={setOutXtc}
            extensions={["xtc", "trr", "pdb", "gro"]}
          />
          <FilePathInput
            label="自定义索引文件 (可选)"
            flagHint="-n"
            value={ndx}
            onChange={setNdx}
            placeholder="留空则使用默认组"
            extensions={["ndx"]}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          {PBC_STEPS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setStepId(s.id);
                setOutXtc(s.defaultOut);
                setStdinGroups(s.defaultStdin.trim().replace(/\n/g, " "));
              }}
              className={`px-2.5 py-2 rounded-lg border text-left transition ${
                stepId === s.id
                  ? "bg-sky-500/15 border-sky-500 text-sky-200"
                  : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700"
              }`}
            >
              <div className="font-mono text-[11px] font-semibold">{s.title}</div>
              <div className="text-[10px] text-slate-400 mt-0.5">{s.desc}</div>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <label className="space-y-1">
            <span className="text-[11px] text-slate-400">交互组选择 (空格分隔)</span>
            <input
              value={stdinGroups}
              onChange={(e) => setStdinGroups(e.target.value)}
              placeholder="例如: 1 0"
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-slate-400">起始时间 -b (ps, 0=默认)</span>
            <input
              type="number"
              min={0}
              value={bPs}
              onChange={(e) => setBPs(Number(e.target.value))}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-slate-400">结束时间 -e (ps, 0=末尾)</span>
            <input
              type="number"
              min={0}
              value={ePs}
              onChange={(e) => setEPs(Number(e.target.value))}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-slate-400">抽帧步长 -dt (ps, 0=全部)</span>
            <input
              type="number"
              min={0}
              value={dtPs}
              onChange={(e) => setDtPs(Number(e.target.value))}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
        </div>

        <div className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-2 font-mono text-[11px] text-sky-200/90 flex items-center gap-2">
          <Terminal className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="break-all">
            {spec.stdin ? `printf "${spec.stdin.replace(/\n/g, "\\n")}" | ` : ""}
            {spec.program} {spec.args.join(" ")}
          </span>
        </div>

        <button
          type="button"
          onClick={() => onExecuteCommands([spec])}
          className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold flex items-center gap-1.5 transition"
        >
          <Play className="w-3.5 h-3.5" />
          {lang === "zh" ? "执行轨迹 PBC 处理 (gmx trjconv)" : "Run PBC Trjconv"}
        </button>
      </div>
    </div>
  );
};

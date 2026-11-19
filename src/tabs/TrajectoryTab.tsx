import React, { useState } from "react";
import { Film, Play, Terminal } from "lucide-react";
import type { CommandSpec, Language } from "../types/gromacs";
import { FilePathInput } from "../components/FilePathInput";

interface TrajectoryTabProps {
  lang: Language;
  workDir?: string;
  onExecuteCommands: (cmds: CommandSpec[]) => void;
}

const PBC_STEPS = [
  { id: 1, title: "1. whole", desc: "修复跨边界断裂分子 (-pbc whole)", args: ["-pbc", "whole"], defaultStdin: "0", defaultOut: "md_whole.xtc" },
  { id: 2, title: "2. nojump", desc: "消除跨盒瞬移 (-pbc nojump)", args: ["-pbc", "nojump"], defaultStdin: "0", defaultOut: "md_nojump.xtc" },
  { id: 3, title: "3. center", desc: "溶质居中与紧致化 (-center -pbc mol -ur compact)", args: ["-center", "-pbc", "mol", "-ur", "compact"], defaultStdin: "1 0", defaultOut: "md_center.xtc" },
  { id: 4, title: "4. fit", desc: "去除平动与转动 (-fit rot+trans)", args: ["-fit", "rot+trans"], defaultStdin: "4 0", defaultOut: "md_fit.xtc" },
  { id: 5, title: "5. dry", desc: "去溶剂干轨迹", args: ["-pbc", "mol"], defaultStdin: "1", defaultOut: "md_dry.xtc" },
];

export const TrajectoryTab: React.FC<TrajectoryTabProps> = ({ workDir, onExecuteCommands }) => {
  const [gmxBin, setGmxBin] = useState(
    "D:/YDW/GROMACS-Studio/gromacs/gromacs-2025.1-SM120-AVX512/bin/gmx.exe"
  );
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
    const stdinLines = stdinGroups.trim().split(/[\s,]+/).filter(Boolean).join("\n");
    return {
      program: gmxBin,
      args,
      stdin: stdinLines ? `${stdinLines}\n` : null,
      description: `PBC Preprocessing: ${step.title}`,
    };
  };

  const spec = buildSpec();

  return (
    <div className="gmx-panel p-4 md:p-5 space-y-4">
      <div className="gmx-section space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-sm flex items-center gap-2">
            <Film className="w-4 h-4" style={{ color: "var(--accent)" }} />
            <span>周期性边界 (PBC) 预处理 & 轨迹抽帧 (gmx trjconv)</span>
          </div>
          <input
            value={gmxBin}
            onChange={(e) => setGmxBin(e.target.value)}
            className="gmx-input font-mono h-7 max-w-[340px] text-[11px]"
          />
        </div>

        <div className="gmx-grid-2">
          <FilePathInput label="输入拓扑/结构 (.tpr / .gro)" flagHint="-s" value={tpr} onChange={setTpr} extensions={["tpr", "gro"]} workDir={workDir} />
          <FilePathInput label="输入轨迹 (.xtc / .trr)" flagHint="-f" value={xtc} onChange={setXtc} extensions={["xtc", "trr"]} workDir={workDir} />
          <FilePathInput label="输出轨迹 (.xtc / .pdb / .gro)" flagHint="-o" value={outXtc} onChange={setOutXtc} extensions={["xtc", "trr", "pdb", "gro"]} workDir={workDir} />
          <FilePathInput label="自定义索引 (可选)" flagHint="-n" value={ndx} onChange={setNdx} placeholder="留空使用默认索引" extensions={["ndx"]} workDir={workDir} />
        </div>

        <div className="gmx-grid-4">
          {PBC_STEPS.map((s) => {
            const active = stepId === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setStepId(s.id);
                  setOutXtc(s.defaultOut);
                  setStdinGroups(s.defaultStdin);
                }}
                className="px-3 py-2 rounded-lg text-left transition"
                style={{
                  backgroundColor: active ? "var(--bg-active)" : "var(--bg-panel)",
                  border: `1px solid ${active ? "var(--accent)" : "var(--border-subtle)"}`,
                  color: active ? "var(--accent)" : "var(--text-primary)",
                }}
              >
                <div className="font-mono font-semibold text-xs">{s.title}</div>
                <div className="text-[11px] mt-0.5" style={{ color: "var(--text-secondary)" }}>
                  {s.desc}
                </div>
              </button>
            );
          })}
        </div>

        <div className="gmx-grid-4">
          <div>
            <label className="gmx-label">交互组选择 (空格分隔)</label>
            <input value={stdinGroups} onChange={(e) => setStdinGroups(e.target.value)} className="gmx-input font-mono" />
          </div>
          <div>
            <label className="gmx-label">起始 -b (ps, 0=默认)</label>
            <input type="number" min={0} value={bPs} onChange={(e) => setBPs(Number(e.target.value))} className="gmx-input font-mono" />
          </div>
          <div>
            <label className="gmx-label">结束 -e (ps, 0=末尾)</label>
            <input type="number" min={0} value={ePs} onChange={(e) => setEPs(Number(e.target.value))} className="gmx-input font-mono" />
          </div>
          <div>
            <label className="gmx-label">步长 -dt (ps, 0=全部)</label>
            <input type="number" min={0} value={dtPs} onChange={(e) => setDtPs(Number(e.target.value))} className="gmx-input font-mono" />
          </div>
        </div>

        <div
          className="rounded-lg px-3 py-2 font-mono text-[11.5px] flex items-center gap-2"
          style={{ backgroundColor: "var(--bg-code)", border: "1px solid var(--border-subtle)" }}
        >
          <Terminal className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--accent)" }} />
          <span className="break-all">
            {spec.stdin ? `printf "${spec.stdin.replace(/\n/g, "\\n")}" | ` : ""}
            {spec.program} {spec.args.join(" ")}
          </span>
        </div>

        <button type="button" onClick={() => onExecuteCommands([spec])} className="gmx-btn gmx-btn-primary">
          <Play className="w-3.5 h-3.5" />
          执行轨迹 PBC 处理 (gmx trjconv)
        </button>
      </div>
    </div>
  );
};

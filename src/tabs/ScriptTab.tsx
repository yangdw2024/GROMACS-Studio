import React, { useEffect, useState } from "react";
import { FileTerminal, Server } from "lucide-react";
import type { CommandSpec, ExecutionTarget, Language } from "../types/gromacs";
import { buildSlurmScript } from "../services/tauriBridge";

interface ScriptTabProps {
  lang: Language;
  dryRunCommands: CommandSpec[];
  target: ExecutionTarget;
}

export const ScriptTab: React.FC<ScriptTabProps> = ({ lang, dryRunCommands, target }) => {
  const [scriptText, setScriptText] = useState("");
  const [partition, setPartition] = useState("gpu");
  const [gpus, setGpus] = useState(1);
  const [walltime, setWalltime] = useState("24:00:00");

  useEffect(() => {
    if (dryRunCommands.length > 0) {
      const lines = dryRunCommands.map(
        (c) => `# ${c.description}\n${c.program} ${c.args.join(" ")}`
      );
      setScriptText(lines.join("\n\n"));
    }
  }, [dryRunCommands]);

  const generateSlurm = async () => {
    const remoteDir =
      target.type === "LinuxSsh" ? target.remote_workdir : "~/gromacs_runs/job1";
    const remoteEnv =
      target.type === "LinuxSsh" ? target.remote_env_script : "/opt/gromacs/bin/GMXRC";
    const txt = await buildSlurmScript({
      job_name: "gmx_studio_run",
      partition,
      nodes: 1,
      ntasks_per_node: 1,
      cpus_per_task: 8,
      gpus,
      walltime,
      remote_env_script: remoteEnv,
      remote_workdir: remoteDir,
      commands: dryRunCommands,
    });
    setScriptText(txt);
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="font-semibold text-slate-200 flex items-center gap-2">
            <FileTerminal className="w-4 h-4 text-sky-400" />
            <span>
              {lang === "zh"
                ? "Dry-Run 批处理脚本 & Linux SLURM (sbatch) 生成器"
                : "Dry-Run Batch Script & Linux SLURM sbatch Generator"}
            </span>
          </div>
          <button
            onClick={generateSlurm}
            className="px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 flex items-center gap-1.5"
          >
            <Server className="w-3.5 h-3.5" />
            {lang === "zh" ? "生成 SLURM sbatch" : "Generate SLURM sbatch"}
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <label className="space-y-1">
            <span className="text-slate-400">Partition</span>
            <input
              value={partition}
              onChange={(e) => setPartition(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">GPUs</span>
            <input
              type="number"
              min={0}
              value={gpus}
              onChange={(e) => setGpus(Number(e.target.value))}
              className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">Walltime</span>
            <input
              value={walltime}
              onChange={(e) => setWalltime(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
        </div>

        <textarea
          rows={12}
          value={scriptText}
          onChange={(e) => setScriptText(e.target.value)}
          placeholder="# 在 Part 1 点击 Dry-Run 预览，或点击上方生成 SLURM 脚本..."
          className="w-full rounded-xl bg-slate-950 border border-slate-800 p-3 font-mono text-[11px] text-emerald-200 focus:outline-none focus:border-sky-500"
        />
      </div>
    </div>
  );
};

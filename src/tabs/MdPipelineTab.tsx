import React, { useState } from "react";
import { ArrowRight, CheckCircle2, Droplets, Flame, Play, ShieldCheck, Terminal } from "lucide-react";
import type {
  CommandSpec,
  Language,
  MdPipelineConfig,
  SolventDeleteStrategy,
  WorkspaceOverview,
} from "../types/gromacs";
import { buildMdPipeline, deleteSolventSa } from "../services/tauriBridge";

interface MdPipelineTabProps {
  lang: Language;
  workDir: string;
  overview: WorkspaceOverview | null;
  onDryRunResult: (cmds: CommandSpec[]) => void;
  onExecuteCommands: (cmds: CommandSpec[]) => void;
  onRequestMaxwarnAudit: (maxwarn: number, onApproved: () => void) => void;
  onLog: (stream: "stdout" | "stderr" | "system", text: string) => void;
  onRefreshPreview: () => void;
}

const DAG_STAGES = [
  "pdb2gmx",
  "editconf",
  "solvate",
  "genion",
  "EM",
  "NVT",
  "NPT",
  "Prod MD",
];

export const MdPipelineTab: React.FC<MdPipelineTabProps> = ({
  lang,
  workDir,
  overview,
  onDryRunResult,
  onExecuteCommands,
  onRequestMaxwarnAudit,
  onLog,
  onRefreshPreview,
}) => {
  const [gmx, setGmx] = useState("gmx");
  const [pdb, setPdb] = useState("protein.pdb");
  const [ff, setFf] = useState("amber99sb-ildn");
  const [water, setWater] = useState("tip3p");
  const [ionConc, setIonConc] = useState(0.15);
  const [useExistingTop, setUseExistingTop] = useState(false);
  const [seGro, setSeGro] = useState("input.gro");
  const [seTop, setSeTop] = useState("topol.top");
  const [maxwarn, setMaxwarn] = useState(0);

  // SA Solvent Evaporation state
  const [saResname, setSaResname] = useState("SOL");
  const [saDeleteCount, setSaDeleteCount] = useState(50);
  const [saStrategy, setSaStrategy] = useState<SolventDeleteStrategy>("z_top");
  const [saInGro, setSaInGro] = useState("sa_loop_1.gro");
  const [saInTop, setSaInTop] = useState("sa_loop_1.top");

  const buildCfg = (): MdPipelineConfig => ({
    gmx,
    ff,
    water,
    ion_conc: ionConc,
    pdb,
    use_existing_top: useExistingTop,
    se_gro: seGro,
    se_top: seTop,
    skip_editconf: false,
    skip_solvate: false,
    skip_genion: false,
    box_params: ["-bt", "cubic", "-d", "1.0"],
    extra_em: ["-ntomp", "4"],
    extra_mdrun: ["-ntomp", "4", "-nb", "gpu"],
    maxwarn,
  });

  const handleDryRun = async () => {
    try {
      const cmds = await buildMdPipeline(buildCfg());
      onDryRunResult(cmds);
      onLog("system", `Dry-Run 生成 ${cmds.length} 条安全命令 (-maxwarn ${maxwarn})`);
    } catch (err) {
      onLog("stderr", String(err));
    }
  };

  const handleRun = async () => {
    const runNow = async () => {
      try {
        const cmds = await buildMdPipeline(buildCfg());
        onExecuteCommands(cmds);
      } catch (err) {
        onLog("stderr", String(err));
      }
    };
    if (maxwarn > 0) {
      onRequestMaxwarnAudit(maxwarn, runNow);
    } else {
      await runNow();
    }
  };

  const handleSaEvaporate = async () => {
    try {
      const nextIdx = overview?.next_sa_loop ?? 2;
      const res = await deleteSolventSa({
        inGro: `${workDir}/${saInGro}`,
        outGro: `${workDir}/sa_loop_${nextIdx}.gro`,
        inTop: `${workDir}/${saInTop}`,
        outTop: `${workDir}/sa_loop_${nextIdx}.top`,
        solventResname: saResname,
        deleteCount: saDeleteCount,
        strategy: saStrategy,
      });
      onLog(
        "stdout",
        `SA 溶剂蒸发完成 (${res.strategy}): 移除 ${res.removed_molecules} 个分子，剩余 ${res.remaining_solvent_molecules}，输出 ${res.output_gro}`
      );
      onRefreshPreview();
    } catch (err) {
      onLog("stderr", `SA 溶剂删除失败: ${err}`);
    }
  };

  return (
    <div className="space-y-4">
      {/* Interactive 8-Stage DAG */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="text-xs font-semibold text-slate-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>{lang === "zh" ? "8 阶段标准 MD 工作流 DAG" : "8-Stage MD Pipeline DAG"}</span>
          </div>
          <span className="text-[11px] font-mono text-sky-300 flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5" />
            -maxwarn {maxwarn}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {DAG_STAGES.map((stage, idx) => (
            <React.Fragment key={stage}>
              <div className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-200">
                <span className="text-sky-400 mr-1">{idx + 1}.</span>
                {stage}
              </div>
              {idx < DAG_STAGES.length - 1 && <ArrowRight className="w-3.5 h-3.5 text-slate-600" />}
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* Core MD Parameters */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3 text-xs">
          <div className="font-semibold text-slate-200">
            {lang === "zh" ? "力场与拓扑输入" : "Force Field & Topology Input"}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-slate-400">GMX Binary</span>
              <input
                value={gmx}
                onChange={(e) => setGmx(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">-maxwarn (Default 0)</span>
              <input
                type="number"
                min={0}
                max={10}
                value={maxwarn}
                onChange={(e) => setMaxwarn(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-amber-300"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Force Field</span>
              <select
                value={ff}
                onChange={(e) => setFf(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 text-slate-100"
              >
                <option value="amber99sb-ildn">amber99sb-ildn</option>
                <option value="charmm36-jul2022">charmm36-jul2022</option>
                <option value="oplsaa">oplsaa</option>
                <option value="gromos54a7">gromos54a7</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Water Model</span>
              <select
                value={water}
                onChange={(e) => setWater(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 text-slate-100"
              >
                <option value="tip3p">tip3p</option>
                <option value="spc">spc</option>
                <option value="spce">spce</option>
                <option value="tip4p">tip4p</option>
              </select>
            </label>
          </div>

          <label className="flex items-center gap-2 pt-1 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={useExistingTop}
              onChange={(e) => setUseExistingTop(e.target.checked)}
              className="accent-sky-500"
            />
            <span>
              {lang === "zh"
                ? "使用已有结构与拓扑 (跳过 pdb2gmx)"
                : "Use existing .gro + .top (skip pdb2gmx)"}
            </span>
          </label>

          {useExistingTop ? (
            <div className="grid grid-cols-2 gap-2.5">
              <input
                value={seGro}
                onChange={(e) => setSeGro(e.target.value)}
                placeholder="input.gro"
                className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
              />
              <input
                value={seTop}
                onChange={(e) => setSeTop(e.target.value)}
                placeholder="topol.top"
                className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              <input
                value={pdb}
                onChange={(e) => setPdb(e.target.value)}
                placeholder="protein.pdb"
                className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
              />
              <input
                type="number"
                step={0.01}
                value={ionConc}
                onChange={(e) => setIonConc(Number(e.target.value))}
                placeholder="0.15 M"
                className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </div>
          )}

          <div className="flex items-center gap-2 pt-2">
            <button
              onClick={handleDryRun}
              className="flex-1 py-2 px-3 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-slate-200 font-medium flex items-center justify-center gap-1.5"
            >
              <Terminal className="w-3.5 h-3.5 text-sky-400" />
              {lang === "zh" ? "Dry-Run 预览命令" : "Dry-Run Preview"}
            </button>
            <button
              onClick={handleRun}
              className="flex-1 py-2 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold flex items-center justify-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              {lang === "zh" ? "执行 MD 流水线" : "Run Pipeline"}
            </button>
          </div>
        </div>

        {/* SA Solvent Evaporation & Annealing */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <div className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Droplets className="w-4 h-4 text-sky-400" />
              <span>
                {lang === "zh"
                  ? "SA 溶剂蒸发与成膜断点续跑"
                  : "SA Solvent Evaporation & Resume"}
              </span>
            </div>
            <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 font-mono text-[10px]">
              Next Loop #{overview?.next_sa_loop ?? 1}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-slate-400">
                {lang === "zh" ? "溶剂残基名" : "Solvent Resname"}
              </span>
              <input
                value={saResname}
                onChange={(e) => setSaResname(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">
                {lang === "zh" ? "单步移除分子数" : "Delete Count / Loop"}
              </span>
              <input
                type="number"
                min={1}
                value={saDeleteCount}
                onChange={(e) => setSaDeleteCount(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-slate-400">
              {lang === "zh"
                ? "删除策略（严格区分真实空间 Z 坐标 vs GRO 记录顺序）"
                : "Deletion Strategy (Spatial Z-Coord vs GRO Order)"}
            </span>
            <select
              value={saStrategy}
              onChange={(e) => setSaStrategy(e.target.value as SolventDeleteStrategy)}
              className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 text-slate-100"
            >
              <option value="z_top">z_top — 真实空间 Z 坐标最高（成膜表面蒸发推荐）</option>
              <option value="z_bottom">z_bottom — 真实空间 Z 坐标最低</option>
              <option value="bottom">bottom — GRO 文件记录末尾顺序</option>
              <option value="top">top — GRO 文件记录起始顺序</option>
            </select>
          </label>

          <div className="grid grid-cols-2 gap-2.5">
            <input
              value={saInGro}
              onChange={(e) => setSaInGro(e.target.value)}
              className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
            />
            <input
              value={saInTop}
              onChange={(e) => setSaInTop(e.target.value)}
              className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </div>

          <button
            onClick={handleSaEvaporate}
            className="w-full py-2 px-3 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 font-medium flex items-center justify-center gap-1.5"
          >
            <Flame className="w-3.5 h-3.5" />
            {lang === "zh" ? "执行单步 SA 溶剂移除并同步拓扑" : "Run SA Solvent Removal"}
          </button>
        </div>
      </div>
    </div>
  );
};

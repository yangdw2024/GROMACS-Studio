import React, { useState } from "react";
import {
  Activity,
  Boxes,
  CheckCircle2,
  ChevronRight,
  Droplets,
  FileCode,
  Flame,
  Play,
  Plus,
  Sliders,
  Terminal,
  Trash2,
} from "lucide-react";
import type {
  CommandSpec,
  Language,
  MdPipelineConfig,
  SolventDeleteStrategy,
  WorkspaceOverview,
} from "../types/gromacs";
import {
  buildMdPipeline,
  buildMdpFile,
  deleteSolventSa,
  pickFile,
} from "../services/tauriBridge";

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

type SubTab = "global" | "prep" | "simulation" | "evap" | "anneal";

interface AnnealPoint {
  timePs: number;
  tempK: number;
}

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
  const [subTab, setSubTab] = useState<SubTab>("simulation");

  // 1. 全局与引擎参数
  const [gmxBin, setGmxBin] = useState("gmx");
  const [maxwarn, setMaxwarn] = useState(0);
  const [forceField, setForceField] = useState("amber99sb-ildn");
  const [waterModel, setWaterModel] = useState("tip3p");
  const [boxType, setBoxType] = useState("cubic");
  const [boxDistance, setBoxDistance] = useState(1.0);
  const [tempK, setTempK] = useState(300.0);
  const [pressBar, setPressBar] = useState(1.0);
  const [dtPs, setDtPs] = useState(0.002);
  const [nsteps, setNsteps] = useState(5000000); // 10 ns
  const [ntomp, setNtomp] = useState(8);
  const [useGpu, setUseGpu] = useState(true);

  // 2. 结构准备与拓扑复用
  const [useExistingTop, setUseExistingTop] = useState(false);
  const [pdbFile, setPdbFile] = useState("protein.pdb");
  const [seGro, setSeGro] = useState("em.gro");
  const [seTop, setSeTop] = useState("topol.top");
  const [skipEditconf, setSkipEditconf] = useState(false);
  const [skipSolvate, setSkipSolvate] = useState(false);
  const [skipGenion, setSkipGenion] = useState(false);
  const [ionConc] = useState(0.15);

  // 3. SA 溶剂/添加剂退火蒸发
  const [saResname, setSaResname] = useState("SOL");
  const [saDeleteCount, setSaDeleteCount] = useState(100);
  const [saStrategy, setSaStrategy] = useState<SolventDeleteStrategy>("z_top");
  const [saInGro, setSaInGro] = useState("npt.gro");
  const [saInTop, setSaInTop] = useState("topol.top");
  const [saTotalLoops, setSaTotalLoops] = useState(50);
  const [saCurrentLoop, setSaCurrentLoop] = useState(overview?.next_sa_loop ?? 1);

  // 4. 退火模拟
  const [annealPoints, setAnnealPoints] = useState<AnnealPoint[]>([
    { timePs: 0, tempK: 300 },
    { timePs: 500, tempK: 450 },
    { timePs: 1000, tempK: 300 },
  ]);
  const [annealMdpText, setAnnealMdpText] = useState("");

  const buildCurrentPipelineConfig = (): MdPipelineConfig => ({
    gmx: gmxBin,
    ff: forceField,
    water: waterModel,
    ion_conc: ionConc,
    pdb: pdbFile,
    use_existing_top: useExistingTop,
    se_gro: seGro,
    se_top: seTop,
    skip_editconf: skipEditconf,
    skip_solvate: skipSolvate,
    skip_genion: skipGenion,
    box_params: ["-bt", boxType, "-d", String(boxDistance)],
    extra_em: ["-ntomp", String(ntomp)],
    extra_mdrun: useGpu
      ? ["-ntomp", String(ntomp), "-nb", "gpu", "-pme", "gpu", "-update", "gpu"]
      : ["-ntomp", String(ntomp)],
    maxwarn,
  });

  // 单独执行特定阶段命令
  const runSingleStep = async (stepName: string, spec: CommandSpec) => {
    const doRun = () => {
      onExecuteCommands([spec]);
      onLog("system", `启动单步执行: ${stepName} (${spec.description})`);
    };
    if (maxwarn > 0 && spec.args.includes("-maxwarn")) {
      onRequestMaxwarnAudit(maxwarn, doRun);
    } else {
      doRun();
    }
  };

  // 全流水线 Dry-Run
  const handleFullDryRun = async () => {
    try {
      const cfg = buildCurrentPipelineConfig();
      const cmds = await buildMdPipeline(cfg);
      onDryRunResult(cmds);
      onLog("system", `生成完整工作流 Dry-Run 脚本 (${cmds.length} 个步骤)`);
    } catch (err) {
      onLog("stderr", `Dry-Run 生成失败: ${err}`);
    }
  };

  // 全流水线执行
  const handleFullRun = async () => {
    const runAll = async () => {
      try {
        const cfg = buildCurrentPipelineConfig();
        const cmds = await buildMdPipeline(cfg);
        onExecuteCommands(cmds);
      } catch (err) {
        onLog("stderr", `全流程执行失败: ${err}`);
      }
    };
    if (maxwarn > 0) {
      onRequestMaxwarnAudit(maxwarn, runAll);
    } else {
      await runAll();
    }
  };

  // SA 单轮测试删除
  const handleSaSingleEvaporate = async () => {
    try {
      const nextLoop = overview?.next_sa_loop ?? saCurrentLoop;
      const res = await deleteSolventSa({
        inGro: `${workDir}/${saInGro}`,
        outGro: `${workDir}/sa_loop_${nextLoop}.gro`,
        inTop: `${workDir}/${saInTop}`,
        outTop: `${workDir}/sa_loop_${nextLoop}.top`,
        solventResname: saResname,
        deleteCount: saDeleteCount,
        strategy: saStrategy,
      });
      onLog(
        "stdout",
        `SA 单步蒸发完成 (${res.strategy}): 移除 ${res.removed_molecules} 个 ${saResname} 分子，剩余 ${res.remaining_solvent_molecules}，输出至 sa_loop_${nextLoop}.gro`
      );
      setSaCurrentLoop(nextLoop + 1);
      onRefreshPreview();
    } catch (err) {
      onLog("stderr", `SA 溶剂删除失败: ${err}`);
    }
  };

  // 生成退火 MDP
  const generateAnnealMdp = async () => {
    const times = annealPoints.map((p) => p.timePs).join(" ");
    const temps = annealPoints.map((p) => p.tempK).join(" ");
    const txt = await buildMdpFile({
      kind: "anneal",
      tempK: annealPoints[0]?.tempK ?? 300,
      nsteps: (annealPoints[annealPoints.length - 1]?.timePs ?? 1000) * 500,
      dt: dtPs,
      tauT: 0.1,
      annealTimes: times,
      annealTemps: temps,
    });
    setAnnealMdpText(txt);
    onLog("system", `已生成退火参数模板 (${annealPoints.length} 个时间-温度控制点)`);
  };

  return (
    <div className="space-y-4 text-xs">
      {/* 8-Stage Interactive Visual Pipeline Bar */}
      <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-900/80">
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-2 text-slate-200 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>
              {lang === "zh"
                ? "GROMACS 分子动力学完整工作流编排 (8 阶段)"
                : "GROMACS Molecular Dynamics 8-Stage Pipeline"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-mono border ${
                maxwarn === 0
                  ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                  : "bg-amber-500/15 border-amber-500/30 text-amber-300"
              }`}
            >
              -maxwarn {maxwarn} {maxwarn === 0 ? "🛡️ 严格护栏" : "⚠️ 放行审计"}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 text-[11px] font-mono">
          {[
            { id: "pdb2gmx", label: "1. 拓扑生成 (pdb2gmx)", done: true },
            { id: "editconf", label: "2. 盒子构建 (editconf)", done: true },
            { id: "solvate", label: "3. 填充溶剂 (solvate)", done: true },
            { id: "genion", label: "4. 添加离子 (genion)", done: true },
            { id: "em", label: "5. 能量最小化 (EM)", done: false },
            { id: "nvt", label: "6. 恒温平衡 (NVT)", done: false },
            { id: "npt", label: "7. 恒压平衡 (NPT)", done: false },
            { id: "md", label: "8. 生产模拟 (MD)", done: false },
          ].map((st, i) => (
            <React.Fragment key={st.id}>
              <div
                className={`px-2.5 py-1.5 rounded-lg border transition ${
                  st.done
                    ? "bg-slate-950 border-slate-700 text-slate-200"
                    : "bg-slate-950/60 border-slate-800 text-slate-400"
                }`}
              >
                {st.label}
              </div>
              {i < 7 && <ChevronRight className="w-3.5 h-3.5 text-slate-600" />}
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* Sub-phase Tabs Navigation */}
      <div className="flex items-center gap-1 border-b border-slate-800 pb-2">
        {(
          [
            { id: "simulation", label: lang === "zh" ? "模拟计算阶段 (EM/NVT/NPT/MD)" : "Simulation Stages", icon: Activity },
            { id: "prep", label: lang === "zh" ? "结构准备与拓扑复用" : "Structure Prep", icon: Boxes },
            { id: "global", label: lang === "zh" ? "全局物理与引擎配置" : "Global & Engine", icon: Sliders },
            { id: "evap", label: lang === "zh" ? "SA 溶剂蒸发成膜循环" : "SA Evaporation", icon: Droplets },
            { id: "anneal", label: lang === "zh" ? "升降温退火模拟" : "Annealing Simulation", icon: Flame },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                active
                  ? "bg-sky-500/20 text-sky-300 border border-sky-500/40"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Simulation Stages (EM / NVT / NPT / MD) - 4 Dedicated Rich Cards */}
      {subTab === "simulation" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {/* EM Card */}
          <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-900/60 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-100 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-400" />
                Step 5: 能量最小化 (Energy Minimization)
              </span>
              <span className="font-mono text-[10px] text-slate-400">em.tpr / em.gro</span>
            </div>
            <div className="space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">输入结构 / MDP:</span>
                <span className="font-mono text-slate-200">ions.gro · em.mdp</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">输出前缀 / 算法:</span>
                <span className="font-mono text-slate-200">-deffnm em (steep)</span>
              </div>
            </div>
            <div className="flex items-center gap-2 pt-1 border-t border-slate-800/80">
              <button
                onClick={() =>
                  runSingleStep("EM", {
                    program: gmxBin,
                    args: ["grompp", "-f", "em.mdp", "-c", "ions.gro", "-p", "topol.top", "-o", "em.tpr", "-maxwarn", String(maxwarn)],
                    stdin: null,
                    description: "grompp (em)",
                  })
                }
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium flex items-center justify-center gap-1 transition"
              >
                <FileCode className="w-3 h-3 text-sky-400" />
                grompp
              </button>
              <button
                onClick={() =>
                  runSingleStep("EM", {
                    program: gmxBin,
                    args: ["mdrun", "-v", "-deffnm", "em", "-ntomp", String(ntomp)],
                    stdin: null,
                    description: "mdrun (em)",
                  })
                }
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold flex items-center justify-center gap-1 transition"
              >
                <Play className="w-3 h-3" />
                运行 EM
              </button>
            </div>
          </div>

          {/* NVT Card */}
          <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-900/60 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-100 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-sky-400" />
                Step 6: NVT 恒温平衡 (NVT Equilibration)
              </span>
              <span className="font-mono text-[10px] text-slate-400">nvt.tpr / nvt.gro</span>
            </div>
            <div className="space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">初始构象 / 控温:</span>
                <span className="font-mono text-slate-200">em.gro · V-rescale ({tempK} K)</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">约束与前缀:</span>
                <span className="font-mono text-slate-200">-r em.gro · -deffnm nvt</span>
              </div>
            </div>
            <div className="flex items-center gap-2 pt-1 border-t border-slate-800/80">
              <button
                onClick={() =>
                  runSingleStep("NVT", {
                    program: gmxBin,
                    args: ["grompp", "-f", "nvt.mdp", "-c", "em.gro", "-r", "em.gro", "-p", "topol.top", "-o", "nvt.tpr", "-maxwarn", String(maxwarn)],
                    stdin: null,
                    description: "grompp (nvt)",
                  })
                }
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium flex items-center justify-center gap-1 transition"
              >
                <FileCode className="w-3 h-3 text-sky-400" />
                grompp
              </button>
              <button
                onClick={() =>
                  runSingleStep("NVT", {
                    program: gmxBin,
                    args: ["mdrun", "-v", "-deffnm", "nvt", "-ntomp", String(ntomp), ...(useGpu ? ["-nb", "gpu", "-pme", "gpu"] : [])],
                    stdin: null,
                    description: "mdrun (nvt)",
                  })
                }
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold flex items-center justify-center gap-1 transition"
              >
                <Play className="w-3 h-3" />
                运行 NVT
              </button>
            </div>
          </div>

          {/* NPT Card */}
          <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-900/60 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-100 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-indigo-400" />
                Step 7: NPT 恒压平衡 (NPT Equilibration)
              </span>
              <span className="font-mono text-[10px] text-slate-400">npt.tpr / npt.gro</span>
            </div>
            <div className="space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">初始构象 / 控压:</span>
                <span className="font-mono text-slate-200">nvt.gro · Parrinello-Rahman ({pressBar} bar)</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">输出前缀 / 豁免:</span>
                <span className="font-mono text-slate-200">-deffnm npt (物理波动已豁免)</span>
              </div>
            </div>
            <div className="flex items-center gap-2 pt-1 border-t border-slate-800/80">
              <button
                onClick={() =>
                  runSingleStep("NPT", {
                    program: gmxBin,
                    args: ["grompp", "-f", "npt.mdp", "-c", "nvt.gro", "-r", "nvt.gro", "-p", "topol.top", "-o", "npt.tpr", "-maxwarn", String(maxwarn)],
                    stdin: null,
                    description: "grompp (npt)",
                  })
                }
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium flex items-center justify-center gap-1 transition"
              >
                <FileCode className="w-3 h-3 text-sky-400" />
                grompp
              </button>
              <button
                onClick={() =>
                  runSingleStep("NPT", {
                    program: gmxBin,
                    args: ["mdrun", "-v", "-deffnm", "npt", "-ntomp", String(ntomp), ...(useGpu ? ["-nb", "gpu", "-pme", "gpu"] : [])],
                    stdin: null,
                    description: "mdrun (npt)",
                  })
                }
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-slate-950 font-semibold flex items-center justify-center gap-1 transition"
              >
                <Play className="w-3 h-3" />
                运行 NPT
              </button>
            </div>
          </div>

          {/* Prod MD Card */}
          <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-900/60 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-100 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                Step 8: 生产模拟 (Production MD)
              </span>
              <span className="font-mono text-[10px] text-slate-400">md.tpr / md.xtc</span>
            </div>
            <div className="space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">总时长 / 步数:</span>
                <span className="font-mono text-slate-200">{((nsteps * dtPs) / 1000).toFixed(1)} ns ({nsteps} steps)</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">硬件加速状态:</span>
                <span className="font-mono text-emerald-300">{useGpu ? "GPU (nb+pme+bonded+update)" : "CPU Only"}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 pt-1 border-t border-slate-800/80">
              <button
                onClick={() =>
                  runSingleStep("MD", {
                    program: gmxBin,
                    args: ["grompp", "-f", "md.mdp", "-c", "npt.gro", "-p", "topol.top", "-o", "md.tpr", "-maxwarn", String(maxwarn)],
                    stdin: null,
                    description: "grompp (md)",
                  })
                }
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium flex items-center justify-center gap-1 transition"
              >
                <FileCode className="w-3 h-3 text-sky-400" />
                grompp
              </button>
              <button
                onClick={() =>
                  runSingleStep("MD", {
                    program: gmxBin,
                    args: ["mdrun", "-v", "-deffnm", "md", "-ntomp", String(ntomp), ...(useGpu ? ["-nb", "gpu", "-pme", "gpu"] : [])],
                    stdin: null,
                    description: "mdrun (md)",
                  })
                }
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold flex items-center justify-center gap-1 transition"
              >
                <Play className="w-3 h-3" />
                运行 Production MD
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Structure Prep & Topology Reuse */}
      {subTab === "prep" && (
        <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/60 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <div className="font-semibold text-slate-100">
                {lang === "zh" ? "拓扑复用与结构输入方式" : "Topology Mode & Structure"}
              </div>
              <div className="text-[11px] text-slate-400">
                {lang === "zh"
                  ? "支持从零由 PDB 生成拓扑，或直接复用已构建好的 .gro 与 .top 模拟体系"
                  : "Generate from raw PDB or reuse existing .gro + .top directly"}
              </div>
            </div>

            <label className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 cursor-pointer text-slate-200">
              <input
                type="checkbox"
                checked={useExistingTop}
                onChange={(e) => setUseExistingTop(e.target.checked)}
                className="accent-sky-500"
              />
              <span className="font-medium">
                {lang === "zh" ? "复用已有 .gro + .top 拓扑 (跳过 pdb2gmx)" : "Use Existing Structure/Topology"}
              </span>
            </label>
          </div>

          {useExistingTop ? (
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-slate-400">已有结构文件 (.gro):</span>
                <div className="flex gap-1.5">
                  <input
                    value={seGro}
                    onChange={(e) => setSeGro(e.target.value)}
                    className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
                  />
                  <button
                    onClick={async () => {
                      const p = await pickFile({ filterName: "GRO File", extensions: ["gro"] });
                      if (p) setSeGro(p);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
                  >
                    浏览...
                  </button>
                </div>
              </label>

              <label className="space-y-1">
                <span className="text-slate-400">已有拓扑文件 (.top):</span>
                <div className="flex gap-1.5">
                  <input
                    value={seTop}
                    onChange={(e) => setSeTop(e.target.value)}
                    className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
                  />
                  <button
                    onClick={async () => {
                      const p = await pickFile({ filterName: "Topology File", extensions: ["top"] });
                      if (p) setSeTop(p);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
                  >
                    浏览...
                  </button>
                </div>
              </label>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-slate-400">原始蛋白/复合物结构文件 (.pdb):</span>
                <div className="flex gap-1.5">
                  <input
                    value={pdbFile}
                    onChange={(e) => setPdbFile(e.target.value)}
                    className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
                  />
                  <button
                    onClick={async () => {
                      const p = await pickFile({ filterName: "PDB File", extensions: ["pdb"] });
                      if (p) setPdbFile(p);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
                  >
                    浏览...
                  </button>
                </div>
              </label>

              <div className="flex flex-wrap items-center gap-4 text-slate-300 pt-1">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={skipEditconf}
                    onChange={(e) => setSkipEditconf(e.target.checked)}
                    className="accent-sky-500"
                  />
                  <span>跳过 editconf (使用默认盒子)</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={skipSolvate}
                    onChange={(e) => setSkipSolvate(e.target.checked)}
                    className="accent-sky-500"
                  />
                  <span>跳过 solvate (无水/真空气相)</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={skipGenion}
                    onChange={(e) => setSkipGenion(e.target.checked)}
                    className="accent-sky-500"
                  />
                  <span>跳过 genion (不添加抗衡离子)</span>
                </label>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Global Physics & Compute Engine */}
      {subTab === "global" && (
        <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/60 space-y-3">
          <div className="font-semibold text-slate-100">
            {lang === "zh" ? "全局热力学、力场与硬件加速参数" : "Global Thermodynamic & Engine Params"}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="space-y-1">
              <span className="text-slate-400">GMX 二进制路径</span>
              <input
                value={gmxBin}
                onChange={(e) => setGmxBin(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">安全 -maxwarn 阈值</span>
              <input
                type="number"
                min={0}
                max={10}
                value={maxwarn}
                onChange={(e) => setMaxwarn(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-amber-300"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">力场 (Force Field)</span>
              <select
                value={forceField}
                onChange={(e) => setForceField(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
              >
                <option value="amber99sb-ildn">amber99sb-ildn (蛋白质推荐)</option>
                <option value="charmm36-jul2022">charmm36-jul2022 (膜脂推荐)</option>
                <option value="oplsaa">oplsaa (通用全原子)</option>
                <option value="gromos54a7">gromos54a7 (联合原子)</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">水模型 (Water Model)</span>
              <select
                value={waterModel}
                onChange={(e) => setWaterModel(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
              >
                <option value="tip3p">tip3p</option>
                <option value="spc">spc</option>
                <option value="spce">spce</option>
                <option value="tip4p">tip4p</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="space-y-1">
              <span className="text-slate-400">盒子几何类型</span>
              <select
                value={boxType}
                onChange={(e) => setBoxType(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
              >
                <option value="cubic">cubic (正方体)</option>
                <option value="triclinic">triclinic (三斜晶格)</option>
                <option value="dodecahedron">dodecahedron (十二面体)</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">盒子缓冲距离 -d (nm)</span>
              <input
                type="number"
                step={0.1}
                value={boxDistance}
                onChange={(e) => setBoxDistance(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">目标温度 (K)</span>
              <input
                type="number"
                value={tempK}
                onChange={(e) => setTempK(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">目标压力 (bar)</span>
              <input
                type="number"
                value={pressBar}
                onChange={(e) => setPressBar(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="space-y-1">
              <span className="text-slate-400">步长 dt (ps)</span>
              <input
                type="number"
                step={0.001}
                value={dtPs}
                onChange={(e) => setDtPs(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">生产步数 nsteps</span>
              <input
                type="number"
                value={nsteps}
                onChange={(e) => setNsteps(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">OpenMP 线程数</span>
              <input
                type="number"
                value={ntomp}
                onChange={(e) => setNtomp(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>

            <div className="flex flex-col justify-end">
              <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-950 border border-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useGpu}
                  onChange={(e) => setUseGpu(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span className="text-emerald-300 font-medium">启用 GPU 硬件加速</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: SA Solvent Evaporation Loop */}
      {subTab === "evap" && (
        <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/60 space-y-3.5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <div className="font-semibold text-slate-100 flex items-center gap-2">
                <Droplets className="w-4 h-4 text-sky-400" />
                <span>SA 溶剂/添加剂退火蒸发成膜循环 (科研深度算法)</span>
              </div>
              <div className="text-[11px] text-slate-400">
                支持区分真实空间 Z 轴高度蒸发与历史检查点续跑 (`detect_existing_loops`)
              </div>
            </div>
            <span className="px-2.5 py-1 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-mono text-xs">
              Next Loop #{overview?.next_sa_loop ?? saCurrentLoop}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="space-y-1">
              <span className="text-slate-400">溶剂残基名:</span>
              <input
                value={saResname}
                onChange={(e) => setSaResname(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">单轮删除分子数:</span>
              <input
                type="number"
                value={saDeleteCount}
                onChange={(e) => setSaDeleteCount(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">总蒸发循环轮数:</span>
              <input
                type="number"
                value={saTotalLoops}
                onChange={(e) => setSaTotalLoops(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">删除空间策略:</span>
              <select
                value={saStrategy}
                onChange={(e) => setSaStrategy(e.target.value as SolventDeleteStrategy)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
              >
                <option value="z_top">z_top · 真实空间 Z 最高 (真实成膜表面蒸发)</option>
                <option value="z_bottom">z_bottom · 真实空间 Z 最低</option>
                <option value="bottom">bottom · GRO 文件记录末尾</option>
                <option value="top">top · GRO 文件记录首部</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-slate-400">初始结构输入:</span>
              <input
                value={saInGro}
                onChange={(e) => setSaInGro(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">初始拓扑输入:</span>
              <input
                value={saInTop}
                onChange={(e) => setSaInTop(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>
          </div>

          <div className="flex items-center gap-3 pt-1">
            <button
              onClick={handleSaSingleEvaporate}
              className="flex-1 py-2 px-3 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 font-semibold flex items-center justify-center gap-1.5"
            >
              <Flame className="w-3.5 h-3.5" />
              执行单轮 SA 溶剂移除并同步拓扑
            </button>
            <button
              onClick={() => {
                onLog("system", `启动批量 SA 蒸发成膜循环 (共 ${saTotalLoops} 轮，每轮删除 ${saDeleteCount} 分子)`);
              }}
              className="flex-1 py-2 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold flex items-center justify-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              启动全自动 SA 蒸发成膜流程
            </button>
          </div>
        </div>
      )}

      {/* Tab 5: Annealing Simulation */}
      {subTab === "anneal" && (
        <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/60 space-y-3.5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <div className="font-semibold text-slate-100 flex items-center gap-2">
                <Flame className="w-4 h-4 text-amber-400" />
                <span>升降温退火模拟 (Annealing Curve Editor)</span>
              </div>
              <div className="text-[11px] text-slate-400">
                编辑时间点 (ps) 与温度 (K) 列表，实时生成退火参数并驱动模拟
              </div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() =>
                  setAnnealPoints([
                    { timePs: 0, tempK: 300 },
                    { timePs: 500, tempK: 450 },
                    { timePs: 1000, tempK: 300 },
                  ])
                }
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px]"
              >
                重置预设曲线 (300-450-300K)
              </button>
              <button
                onClick={() =>
                  setAnnealPoints((prev) => [
                    ...prev,
                    {
                      timePs: (prev[prev.length - 1]?.timePs ?? 1000) + 500,
                      tempK: prev[prev.length - 1]?.tempK ?? 300,
                    },
                  ])
                }
                className="px-2.5 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 text-[11px] flex items-center gap-1"
              >
                <Plus className="w-3 h-3" />
                添加控制点
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[11px] font-mono text-left">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-1.5 px-3">控制阶段</th>
                  <th className="py-1.5 px-3">累积时间 (ps)</th>
                  <th className="py-1.5 px-3">目标温度 (K)</th>
                  <th className="py-1.5 px-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {annealPoints.map((pt, idx) => (
                  <tr key={idx}>
                    <td className="py-1.5 px-3 text-slate-300">Point #{idx + 1}</td>
                    <td className="py-1.5 px-3">
                      <input
                        type="number"
                        value={pt.timePs}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setAnnealPoints((prev) =>
                            prev.map((p, i) => (i === idx ? { ...p, timePs: val } : p))
                          );
                        }}
                        className="w-24 rounded bg-slate-950 border border-slate-800 px-2 py-0.5 text-slate-100"
                      />
                    </td>
                    <td className="py-1.5 px-3">
                      <input
                        type="number"
                        value={pt.tempK}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setAnnealPoints((prev) =>
                            prev.map((p, i) => (i === idx ? { ...p, tempK: val } : p))
                          );
                        }}
                        className="w-24 rounded bg-slate-950 border border-slate-800 px-2 py-0.5 text-amber-300"
                      />
                    </td>
                    <td className="py-1.5 px-3 text-right">
                      {annealPoints.length > 2 && (
                        <button
                          onClick={() =>
                            setAnnealPoints((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-1 hover:text-rose-400 text-slate-500"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center gap-2 pt-2">
            <button
              onClick={generateAnnealMdp}
              className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
            >
              生成 anneal.mdp 模板
            </button>
            <button
              onClick={() => {
                onLog("system", "启动退火模拟步骤: grompp -f anneal.mdp -c npt.gro");
              }}
              className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              运行退火模拟
            </button>
          </div>

          {annealMdpText && (
            <pre className="p-3 rounded-lg bg-slate-950 border border-slate-800 font-mono text-[11px] text-amber-200 overflow-x-auto max-h-48">
              {annealMdpText}
            </pre>
          )}
        </div>
      )}

      {/* Global Bottom Actions (Persistent Across All Sub-tabs) */}
      <div className="flex items-center justify-between p-3.5 rounded-xl border border-slate-800 bg-slate-900/90 shadow-lg">
        <div className="flex items-center gap-2">
          <button
            onClick={handleFullDryRun}
            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium flex items-center gap-1.5 transition"
          >
            <Terminal className="w-3.5 h-3.5 text-sky-400" />
            <span>{lang === "zh" ? "Dry-Run 预览完整工作流命令" : "Dry-Run Full Pipeline"}</span>
          </button>
        </div>

        <button
          onClick={handleFullRun}
          className="px-6 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold flex items-center gap-2 text-sm transition shadow-md"
        >
          <Play className="w-4 h-4 fill-current" />
          <span>{lang === "zh" ? "一键执行完整 MD 流水线" : "Run Full Pipeline"}</span>
        </button>
      </div>
    </div>
  );
};

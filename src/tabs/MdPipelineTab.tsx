import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Droplets,
  Edit3,
  FileCode,
  Flame,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sparkles,
  Terminal,
  Trash2,
  Zap,
} from "lucide-react";
import type {
  CommandSpec,
  Language,
  SolventDeleteStrategy,
  WorkspaceOverview,
} from "../types/gromacs";
import { buildMdpFile, deleteSolventSa, writeFile } from "../services/tauriBridge";
import { FilePathInput } from "../components/FilePathInput";
import { parseCommandLineToSpec } from "../utils/commandParser";

export interface MdPipelineTabProps {
  lang: Language;
  workDir: string;
  overview: WorkspaceOverview | null;
  onDryRunResult: (cmds: CommandSpec[]) => void;
  onExecuteCommands: (cmds: CommandSpec[]) => void;
  onRequestMaxwarnAudit: (maxwarn: number, onApproved: () => void) => void;
  onLog: (stream: "stdout" | "stderr" | "system", text: string) => void;
  onRefreshPreview: () => void;
  onOpenEditorFile?: (fileName: string) => void;
}

type NavKey =
  | "global"
  | "pdb2gmx"
  | "editconf"
  | "solvate"
  | "genion"
  | "em"
  | "nvt"
  | "npt"
  | "md"
  | "evap"
  | "anneal";

interface AnnealPoint {
  timePs: number;
  tempK: number;
}

function joinPath(dir: string, file: string): string {
  if (!file) return dir;
  if (/^[a-zA-Z]:[\\/]/.test(file) || file.startsWith("/")) return file;
  return `${dir.replace(/[\\/]+$/, "")}/${file}`;
}

function formatCmdPreview(spec: CommandSpec): string {
  const cmd = `${spec.program} ${spec.args.join(" ")}`;
  return spec.stdin ? `echo "${spec.stdin.trim()}" | ${cmd}` : cmd;
}

export const MdPipelineTab: React.FC<MdPipelineTabProps> = ({
  workDir,
  overview,
  onDryRunResult,
  onExecuteCommands,
  onRequestMaxwarnAudit,
  onLog,
  onRefreshPreview,
  onOpenEditorFile,
}) => {
  const [activeNav, setActiveNav] = useState<NavKey>("pdb2gmx");
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [userEditedCmds, setUserEditedCmds] = useState<Record<string, string>>({});

  // ── 1. 全局引擎与物理参数 ───────────────────────────────────────────────
  const [gmxBin, setGmxBin] = useState(
    "D:/YDW/GROMACS-Studio/gromacs/gromacs-2025.1-SM120-AVX512/bin/gmx.exe"
  );
  const [maxwarn, setMaxwarn] = useState(0);
  const [forceField, setForceField] = useState("amber99sb-ildn");
  const [waterModel, setWaterModel] = useState("tip3p");
  const [tempK, setTempK] = useState(300.0);
  const [pressBar, setPressBar] = useState(1.0);
  const [dtPs, setDtPs] = useState(0.002);
  const [nsteps, setNsteps] = useState(500000); // 1 ns default
  const [ntmpi, setNtmpi] = useState(1);
  const [ntomp, setNtomp] = useState(4);
  const [useGpu, setUseGpu] = useState(false);
  const [gpuUpdate, setGpuUpdate] = useState(false);

  // ── 2. 拓扑复用与跳过开关 ───────────────────────────────────────────────
  const [useExistingTop, setUseExistingTop] = useState(false);
  const [existingGro, setExistingGro] = useState("processed.gro");
  const [existingTop, setExistingTop] = useState("topol.top");
  const [skipEditconf, setSkipEditconf] = useState(false);
  const [skipSolvate, setSkipSolvate] = useState(false);
  const [skipGenion, setSkipGenion] = useState(false);

  // ── 3. Step 1–4 ───────────────────────────────────────────────────────
  const [s1InPdb, setS1InPdb] = useState("protein.pdb");
  const [s1OutGro, setS1OutGro] = useState("processed.gro");
  const [s1OutTop, setS1OutTop] = useState("topol.top");
  const [s1OutPosre, setS1OutPosre] = useState("posre.itp");
  const [s1IgnH, setS1IgnH] = useState(true);

  const [s2InGro, setS2InGro] = useState("processed.gro");
  const [s2OutGro, setS2OutGro] = useState("newbox.gro");
  const [s2BoxType, setS2BoxType] = useState("cubic");
  const [s2BoxMode, setS2BoxMode] = useState<"margin" | "explicit">("margin");
  const [s2Margin, setS2Margin] = useState(1.0);
  const [s2BoxX, setS2BoxX] = useState(8.0);
  const [s2BoxY, setS2BoxY] = useState(8.0);
  const [s2BoxZ, setS2BoxZ] = useState(8.0);
  const [s2Center, setS2Center] = useState(true);
  const [s2Princ, setS2Princ] = useState(false);

  const [s3InGro, setS3InGro] = useState("newbox.gro");
  const [s3SolventCs, setS3SolventCs] = useState("spc216.gro");
  const [s3Top, setS3Top] = useState("topol.top");
  const [s3OutGro, setS3OutGro] = useState("solv.gro");

  const [s4Mdp, setS4Mdp] = useState("ions.mdp");
  const [s4InGro, setS4InGro] = useState("solv.gro");
  const [s4Top, setS4Top] = useState("topol.top");
  const [s4TmpTpr, setS4TmpTpr] = useState("ions.tpr");
  const [s4OutGro, setS4OutGro] = useState("ions.gro");
  const [s4Pname, setS4Pname] = useState("NA");
  const [s4Nname, setS4Nname] = useState("CL");
  const [s4Conc, setS4Conc] = useState(0.15);
  const [s4Neutral, setS4Neutral] = useState(true);
  const [s4ReplaceGroup, setS4ReplaceGroup] = useState("SOL");

  // ── 4. Step 5–12 (EM / NVT / NPT / MD) ────────────────────────────────
  const [emMdp, setEmMdp] = useState("em.mdp");
  const [emInGro, setEmInGro] = useState("ions.gro");
  const [emTop, setEmTop] = useState("topol.top");
  const [emTpr, setEmTpr] = useState("em.tpr");
  const [emPrefix, setEmPrefix] = useState("em");
  const [emRestartCpt, setEmRestartCpt] = useState(false);

  const [nvtMdp, setNvtMdp] = useState("nvt.mdp");
  const [nvtInGro, setNvtInGro] = useState("em.gro");
  const [nvtRefGro, setNvtRefGro] = useState("em.gro");
  const [nvtTop, setNvtTop] = useState("topol.top");
  const [nvtTpr, setNvtTpr] = useState("nvt.tpr");
  const [nvtPrefix, setNvtPrefix] = useState("nvt");
  const [nvtRestartCpt, setNvtRestartCpt] = useState(false);

  const [nptMdp, setNptMdp] = useState("npt.mdp");
  const [nptInGro, setNptInGro] = useState("nvt.gro");
  const [nptRefGro, setNptRefGro] = useState("nvt.gro");
  const [nptInCpt, setNptInCpt] = useState("nvt.cpt");
  const [nptTop, setNptTop] = useState("topol.top");
  const [nptTpr, setNptTpr] = useState("npt.tpr");
  const [nptPrefix, setNptPrefix] = useState("npt");
  const [nptRestartCpt, setNptRestartCpt] = useState(false);

  const [mdMdp, setMdMdp] = useState("md.mdp");
  const [mdInGro, setMdInGro] = useState("npt.gro");
  const [mdInCpt, setMdInCpt] = useState("npt.cpt");
  const [mdTop, setMdTop] = useState("topol.top");
  const [mdTpr, setMdTpr] = useState("md.tpr");
  const [mdPrefix, setMdPrefix] = useState("md");
  const [mdRestartCpt, setMdRestartCpt] = useState(false);

  // ── 5. SA 蒸发 & 退火 ──────────────────────────────────────────────────
  const [saResname, setSaResname] = useState("SOL");
  const [saDeleteCount, setSaDeleteCount] = useState(50);
  const [saStrategy, setSaStrategy] = useState<SolventDeleteStrategy>("z_top");
  const [saInGro, setSaInGro] = useState("npt.gro");
  const [saInTop, setSaInTop] = useState("topol.top");
  const [saMdp, setSaMdp] = useState("npt.mdp");
  const [saTotalLoops, setSaTotalLoops] = useState(20);
  const [saCurrentLoop, setSaCurrentLoop] = useState(overview?.next_sa_loop ?? 1);

  const [annealInGro, setAnnealInGro] = useState("npt.gro");
  const [annealTop, setAnnealTop] = useState("topol.top");
  const [annealMdpFile, setAnnealMdpFile] = useState("anneal.mdp");
  const [annealTpr, setAnnealTpr] = useState("anneal.tpr");
  const [annealPrefix, setAnnealPrefix] = useState("anneal");
  const [annealPoints, setAnnealPoints] = useState<AnnealPoint[]>([
    { timePs: 0, tempK: 300 },
    { timePs: 500, tempK: 450 },
    { timePs: 1000, tempK: 300 },
  ]);

  const allWorkspaceFiles = useMemo(() => {
    if (!overview) return [];
    return [
      ...(overview.pdb_files ?? []),
      ...(overview.gro_files ?? []),
      ...(overview.top_files ?? []),
      ...(overview.mdp_files ?? []),
      ...(overview.ndx_files ?? []),
      ...(overview.log_files ?? []),
    ];
  }, [overview]);

  const hasFile = (name: string) => {
    const base = name.split(/[/\\]/).pop() || name;
    return allWorkspaceFiles.includes(base);
  };

  const syncChainFilenames = () => {
    const top = useExistingTop ? existingTop : s1OutTop;
    let curGro = useExistingTop ? existingGro : s1OutGro;
    if (!skipEditconf) {
      setS2InGro(curGro);
      curGro = s2OutGro;
    }
    if (!skipSolvate) {
      setS3InGro(curGro);
      setS3Top(top);
      curGro = s3OutGro;
    }
    if (!skipGenion) {
      setS4InGro(curGro);
      setS4Top(top);
      curGro = s4OutGro;
    }
    setEmInGro(curGro);
    setEmTop(top);
    setNvtInGro(`${emPrefix}.gro`);
    setNvtRefGro(`${emPrefix}.gro`);
    setNvtTop(top);
    setNptInGro(`${nvtPrefix}.gro`);
    setNptRefGro(`${nvtPrefix}.gro`);
    setNptInCpt(`${nvtPrefix}.cpt`);
    setNptTop(top);
    setMdInGro(`${nptPrefix}.gro`);
    setMdInCpt(`${nptPrefix}.cpt`);
    setMdTop(top);
    onLog("system", "已按当前跳过策略自动联动 Step 1–12 上下游输入输出文件名");
  };

  const mdrunHardwareArgs = (isEm: boolean): string[] => {
    const args = ["-ntmpi", String(ntmpi), "-ntomp", String(ntomp)];
    if (!isEm && useGpu) {
      args.push("-nb", "gpu", "-pme", "gpu");
      if (gpuUpdate) args.push("-update", "gpu");
    }
    return args;
  };

  const buildStep1Spec = (): CommandSpec => ({
    program: gmxBin,
    args: [
      "pdb2gmx", "-f", s1InPdb, "-o", s1OutGro, "-p", s1OutTop, "-i", s1OutPosre,
      "-ff", forceField, "-water", waterModel, ...(s1IgnH ? ["-ignh"] : []),
    ],
    stdin: null,
    description: "Step 1: pdb2gmx 生成拓扑与氢原子",
  });

  const buildStep2Spec = (): CommandSpec => ({
    program: gmxBin,
    args: [
      "editconf", "-f", s2InGro, "-o", s2OutGro, "-bt", s2BoxType,
      ...(s2BoxMode === "margin"
        ? ["-d", String(s2Margin)]
        : ["-box", String(s2BoxX), String(s2BoxY), String(s2BoxZ)]),
      ...(s2Center ? ["-c"] : []),
      ...(s2Princ ? ["-princ"] : []),
    ],
    stdin: null,
    description: "Step 2: editconf 构建模拟盒子",
  });

  const buildStep3Spec = (): CommandSpec => ({
    program: gmxBin,
    args: ["solvate", "-cp", s3InGro, "-cs", s3SolventCs, "-o", s3OutGro, "-p", s3Top],
    stdin: null,
    description: "Step 3: solvate 填充溶剂分子",
  });

  const buildStep4Specs = (): CommandSpec[] => [
    {
      program: gmxBin,
      args: ["grompp", "-f", s4Mdp, "-c", s4InGro, "-p", s4Top, "-o", s4TmpTpr, "-maxwarn", String(maxwarn)],
      stdin: null,
      description: "Step 4a: grompp 准备加离子 tpr",
    },
    {
      program: gmxBin,
      args: [
        "genion", "-s", s4TmpTpr, "-o", s4OutGro, "-p", s4Top,
        "-pname", s4Pname, "-nname", s4Nname,
        ...(s4Conc > 0 ? ["-conc", String(s4Conc)] : []),
        ...(s4Neutral ? ["-neutral"] : []),
      ],
      stdin: `${s4ReplaceGroup}\n`,
      description: "Step 4b: genion 添加抗衡离子",
    },
  ];

  const buildEmSpecs = (): [CommandSpec, CommandSpec] => [
    {
      program: gmxBin,
      args: ["grompp", "-f", emMdp, "-c", emInGro, "-p", emTop, "-o", emTpr, "-maxwarn", String(maxwarn)],
      stdin: null,
      description: "Step 5: grompp (EM)",
    },
    {
      program: gmxBin,
      args: ["mdrun", "-v", "-s", emTpr, "-deffnm", emPrefix, ...mdrunHardwareArgs(true), ...(emRestartCpt ? ["-cpi", `${emPrefix}.cpt`] : [])],
      stdin: null,
      description: "Step 6: mdrun (EM)",
    },
  ];

  const buildNvtSpecs = (): [CommandSpec, CommandSpec] => [
    {
      program: gmxBin,
      args: [
        "grompp", "-f", nvtMdp, "-c", nvtInGro,
        ...(nvtRefGro.trim() ? ["-r", nvtRefGro] : []),
        "-p", nvtTop, "-o", nvtTpr, "-maxwarn", String(maxwarn),
      ],
      stdin: null,
      description: "Step 7: grompp (NVT)",
    },
    {
      program: gmxBin,
      args: ["mdrun", "-v", "-s", nvtTpr, "-deffnm", nvtPrefix, ...mdrunHardwareArgs(false), ...(nvtRestartCpt ? ["-cpi", `${nvtPrefix}.cpt`] : [])],
      stdin: null,
      description: "Step 8: mdrun (NVT)",
    },
  ];

  const buildNptSpecs = (): [CommandSpec, CommandSpec] => [
    {
      program: gmxBin,
      args: [
        "grompp", "-f", nptMdp, "-c", nptInGro,
        ...(nptRefGro.trim() ? ["-r", nptRefGro] : []),
        ...(nptInCpt.trim() ? ["-t", nptInCpt] : []),
        "-p", nptTop, "-o", nptTpr, "-maxwarn", String(maxwarn),
      ],
      stdin: null,
      description: "Step 9: grompp (NPT)",
    },
    {
      program: gmxBin,
      args: ["mdrun", "-v", "-s", nptTpr, "-deffnm", nptPrefix, ...mdrunHardwareArgs(false), ...(nptRestartCpt ? ["-cpi", `${nptPrefix}.cpt`] : [])],
      stdin: null,
      description: "Step 10: mdrun (NPT)",
    },
  ];

  const buildMdSpecs = (): [CommandSpec, CommandSpec] => [
    {
      program: gmxBin,
      args: [
        "grompp", "-f", mdMdp, "-c", mdInGro,
        ...(mdInCpt.trim() ? ["-t", mdInCpt] : []),
        "-p", mdTop, "-o", mdTpr, "-maxwarn", String(maxwarn),
      ],
      stdin: null,
      description: "Step 11: grompp (Production MD)",
    },
    {
      program: gmxBin,
      args: ["mdrun", "-v", "-s", mdTpr, "-deffnm", mdPrefix, ...mdrunHardwareArgs(false), ...(mdRestartCpt ? ["-cpi", `${mdPrefix}.cpt`] : [])],
      stdin: null,
      description: "Step 12: mdrun (Production MD)",
    },
  ];

  const assembleFullPipeline = (): CommandSpec[] => {
    const list: CommandSpec[] = [];
    if (!useExistingTop) list.push(buildStep1Spec());
    if (!skipEditconf) list.push(buildStep2Spec());
    if (!skipSolvate) list.push(buildStep3Spec());
    if (!skipGenion) list.push(...buildStep4Specs());
    list.push(...buildEmSpecs(), ...buildNvtSpecs(), ...buildNptSpecs(), ...buildMdSpecs());
    return list;
  };

  const executeWithAudit = (label: string, specs: CommandSpec[]) => {
    const hasMaxwarn = maxwarn > 0 && specs.some((s) => s.args.includes("-maxwarn"));
    const doRun = () => {
      onExecuteCommands(specs);
      onLog("system", `提交执行: ${label} (${specs.length} 条命令)`);
    };
    if (hasMaxwarn) onRequestMaxwarnAudit(maxwarn, doRun);
    else doRun();
  };

  const handleGenerateMdp = async (
    kind: "ions" | "em" | "nvt" | "npt" | "md" | "anneal",
    targetFilename: string
  ) => {
    try {
      const nstepsByKind =
        kind === "em" || kind === "ions"
          ? 50000
          : kind === "nvt" || kind === "npt"
          ? 50000
          : kind === "anneal"
          ? Math.round((annealPoints[annealPoints.length - 1]?.timePs ?? 1000) / dtPs)
          : nsteps;
      const content = await buildMdpFile({
        kind: kind === "ions" ? "em" : kind,
        tempK: kind === "anneal" ? annealPoints[0]?.tempK ?? tempK : tempK,
        nsteps: nstepsByKind,
        dt: dtPs,
        tauT: 0.1,
        annealTimes: kind === "anneal" ? annealPoints.map((p) => p.timePs).join(" ") : undefined,
        annealTemps: kind === "anneal" ? annealPoints.map((p) => p.tempK).join(" ") : undefined,
      });
      const fullPath = joinPath(workDir, targetFilename);
      await writeFile(fullPath, content);
      onLog("stdout", `已生成并写入 MDP: ${fullPath}`);
      onRefreshPreview();
      onOpenEditorFile?.(targetFilename);
    } catch (err) {
      onLog("stderr", `生成 MDP 失败: ${err}`);
    }
  };

  const handleSaSingleEvaporate = async (andRunMd: boolean) => {
    try {
      const nextLoop = overview?.next_sa_loop ?? saCurrentLoop;
      const outGroName = `sa_loop_${nextLoop}.gro`;
      const outTopName = `sa_loop_${nextLoop}.top`;
      const res = await deleteSolventSa({
        inGro: joinPath(workDir, saInGro),
        outGro: joinPath(workDir, outGroName),
        inTop: joinPath(workDir, saInTop),
        outTop: joinPath(workDir, outTopName),
        solventResname: saResname,
        deleteCount: saDeleteCount,
        strategy: saStrategy,
      });
      onLog(
        "stdout",
        `SA Loop #${nextLoop} 完成 (${res.strategy}): 移除 ${res.removed_molecules} 个 ${saResname}，剩余 ${res.remaining_solvent_molecules} → ${outGroName}`
      );
      setSaCurrentLoop(nextLoop + 1);
      setSaInGro(outGroName);
      setSaInTop(outTopName);
      onRefreshPreview();

      if (andRunMd) {
        const tprName = `sa_loop_${nextLoop}.tpr`;
        const prefix = `sa_loop_${nextLoop}_eq`;
        executeWithAudit(`SA Loop #${nextLoop} 蒸发后平衡`, [
          {
            program: gmxBin,
            args: ["grompp", "-f", saMdp, "-c", outGroName, "-p", outTopName, "-o", tprName, "-maxwarn", String(maxwarn)],
            stdin: null,
            description: `SA Loop #${nextLoop} grompp`,
          },
          {
            program: gmxBin,
            args: ["mdrun", "-v", "-s", tprName, "-deffnm", prefix, ...mdrunHardwareArgs(false)],
            stdin: null,
            description: `SA Loop #${nextLoop} mdrun`,
          },
        ]);
      }
    } catch (err) {
      onLog("stderr", `SA 溶剂蒸发失败: ${err}`);
    }
  };

  const navItems: Array<{
    key: NavKey;
    badge: string;
    label: string;
    checkFile?: string;
    skipped?: boolean;
    group: string;
  }> = [
    { key: "global", badge: "CFG", label: "引擎与全局参数", group: "基础配置" },
    { key: "pdb2gmx", badge: "01", label: "pdb2gmx 拓扑", checkFile: s1OutGro, skipped: useExistingTop, group: "阶段 A · 结构准备" },
    { key: "editconf", badge: "02", label: "editconf 盒子", checkFile: s2OutGro, skipped: skipEditconf, group: "阶段 A · 结构准备" },
    { key: "solvate", badge: "03", label: "solvate 溶剂化", checkFile: s3OutGro, skipped: skipSolvate, group: "阶段 A · 结构准备" },
    { key: "genion", badge: "04", label: "genion 加离子", checkFile: s4OutGro, skipped: skipGenion, group: "阶段 A · 结构准备" },
    { key: "em", badge: "05-06", label: "EM 能量最小化", checkFile: `${emPrefix}.gro`, group: "阶段 B · 平衡与生产" },
    { key: "nvt", badge: "07-08", label: "NVT 恒温平衡", checkFile: `${nvtPrefix}.gro`, group: "阶段 B · 平衡与生产" },
    { key: "npt", badge: "09-10", label: "NPT 恒压平衡", checkFile: `${nptPrefix}.gro`, group: "阶段 B · 平衡与生产" },
    { key: "md", badge: "11-12", label: "Production MD", checkFile: `${mdPrefix}.gro`, group: "阶段 B · 平衡与生产" },
    { key: "evap", badge: "SA", label: "SA 溶剂蒸发循环", group: "高级流程" },
    { key: "anneal", badge: "ANN", label: "升降温退火模拟", group: "高级流程" },
  ];

  const getActiveSpecs = (stageKey: string, defaultSpecs: CommandSpec[]): CommandSpec[] => {
    const custom = userEditedCmds[stageKey];
    if (custom === undefined || custom.trim() === "") return defaultSpecs;
    const lines = custom
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith("#"));
    if (lines.length === 0) return defaultSpecs;
    return lines.map((line, idx) =>
      parseCommandLineToSpec(line, `${stageKey} (自定义指令 #${idx + 1})`, gmxBin)
    );
  };

  const renderEditableCmdBox = (
    stageKey: string,
    defaultSpecs: CommandSpec[],
    titleLabel?: string
  ) => {
    const defaultText = defaultSpecs.map(formatCmdPreview).join("\n");
    const currentText =
      userEditedCmds[stageKey] !== undefined ? userEditedCmds[stageKey] : defaultText;
    const isCustomized =
      userEditedCmds[stageKey] !== undefined && userEditedCmds[stageKey] !== defaultText;

    const activeSpecs = getActiveSpecs(stageKey, defaultSpecs);

    return (
      <div
        className="rounded-xl p-3 font-mono text-[11.5px] space-y-2 transition"
        style={{
          backgroundColor: "var(--bg-code)",
          border: isCustomized ? "1px solid var(--accent)" : "1px solid var(--border-subtle)",
          boxShadow: isCustomized ? "0 0 0 1px var(--accent-border)" : "none",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 font-sans font-medium">
            <Terminal className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
            <span style={{ color: "var(--text-primary)" }}>实时命令行控制台 (支持自由手动更改)</span>
            <span
              className="text-[10px] px-1.5 py-0.5 rounded font-mono font-normal"
              style={{
                backgroundColor: isCustomized ? "var(--warn-soft)" : "var(--accent-soft)",
                color: isCustomized ? "var(--warn)" : "var(--accent)",
              }}
            >
              {isCustomized ? "● 已手动自定义" : "联动生成中"}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {isCustomized && (
              <button
                type="button"
                onClick={() =>
                  setUserEditedCmds((prev) => {
                    const copy = { ...prev };
                    delete copy[stageKey];
                    return copy;
                  })
                }
                title="清除手动输入，还原为表单自动联动生成的默认命令"
                className="gmx-btn gmx-btn-sm h-6 px-2 text-[11px]"
              >
                <RotateCcw className="w-3 h-3" />
                还原默认联动
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(currentText);
                onLog("system", `已复制 ${titleLabel || stageKey} 命令行至剪贴板`);
              }}
              className="gmx-btn gmx-btn-sm h-6 px-2 text-[11px]"
            >
              <Copy className="w-3 h-3" />
              复制
            </button>
          </div>
        </div>

        <div className="relative">
          <textarea
            value={currentText}
            onChange={(e) =>
              setUserEditedCmds((prev) => ({ ...prev, [stageKey]: e.target.value }))
            }
            rows={Math.min(6, Math.max(2, currentText.split("\n").length))}
            placeholder="在此直接输入或编辑 GROMACS 命令..."
            className="w-full font-mono text-[11.5px] p-2.5 rounded-lg outline-none leading-relaxed transition resize-y"
            style={{
              backgroundColor: "var(--bg-panel)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-strong)",
            }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
          <span className="font-mono text-[11px]" style={{ color: "var(--text-muted)" }}>
            💡 提示：可任意增减参数（如 -v, -maxwarn 1, -nb gpu, -nt 8），点击右侧直接运行修改后的命令
          </span>
          <button
            type="button"
            onClick={() => executeWithAudit(titleLabel || stageKey, activeSpecs)}
            className="gmx-btn gmx-btn-sm gmx-btn-primary ml-auto"
          >
            <Play className="w-3 h-3 fill-current" />
            立即执行此命令行
          </button>
        </div>
      </div>
    );
  };

  const renderSimStage = (opts: {
    title: string;
    subtitle: string;
    mdpKind: "em" | "nvt" | "npt" | "md";
    mdp: string;
    setMdp: (v: string) => void;
    inGro: string;
    setInGro: (v: string) => void;
    refGro?: string;
    setRefGro?: (v: string) => void;
    inCpt?: string;
    setInCpt?: (v: string) => void;
    top: string;
    setTop: (v: string) => void;
    tpr: string;
    setTpr: (v: string) => void;
    prefix: string;
    setPrefix: (v: string) => void;
    restartCpt: boolean;
    setRestartCpt: (v: boolean) => void;
    specs: [CommandSpec, CommandSpec];
  }) => {
    const [gromppSpec, mdrunSpec] = opts.specs;
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">{opts.title}</h2>
            <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
              {opts.subtitle}
            </p>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => handleGenerateMdp(opts.mdpKind, opts.mdp)}
              className="gmx-btn gmx-btn-sm"
            >
              <Sparkles className="w-3.5 h-3.5" style={{ color: "var(--warn)" }} />
              生成默认 {opts.mdpKind}.mdp
            </button>
            <button
              type="button"
              onClick={() => onOpenEditorFile?.(opts.mdp)}
              className="gmx-btn gmx-btn-sm"
            >
              <Edit3 className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
              在编辑器打开 MDP
            </button>
          </div>
        </div>

        <div className="gmx-section space-y-3">
          <div className="text-xs font-semibold" style={{ color: "var(--accent)" }}>
            A. 预处理打包 (gmx grompp)
          </div>
          <div className="gmx-grid-2">
            <FilePathInput label="参数文件 (.mdp)" flagHint="-f" value={opts.mdp} onChange={opts.setMdp} extensions={["mdp"]} workDir={workDir} existingFiles={overview?.mdp_files} />
            <FilePathInput label="输入结构 (.gro / .pdb)" flagHint="-c" value={opts.inGro} onChange={opts.setInGro} extensions={["gro", "pdb"]} workDir={workDir} existingFiles={overview?.gro_files} />
            <FilePathInput label="拓扑文件 (.top)" flagHint="-p" value={opts.top} onChange={opts.setTop} extensions={["top"]} workDir={workDir} existingFiles={overview?.top_files} />
            <FilePathInput label="输出运行文件 (.tpr)" flagHint="-o" value={opts.tpr} onChange={opts.setTpr} extensions={["tpr"]} workDir={workDir} />
            {opts.setRefGro && (
              <FilePathInput label="位置约束参考结构 (可选)" flagHint="-r" value={opts.refGro ?? ""} onChange={opts.setRefGro} placeholder="留空则不传 -r" extensions={["gro", "pdb"]} workDir={workDir} existingFiles={overview?.gro_files} />
            )}
            {opts.setInCpt && (
              <FilePathInput label="上阶段检查点 (可选)" flagHint="-t" value={opts.inCpt ?? ""} onChange={opts.setInCpt} placeholder="留空则不传 -t" extensions={["cpt"]} workDir={workDir} />
            )}
          </div>
        </div>

        <div className="gmx-section space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold" style={{ color: "var(--ok)" }}>
              B. 引擎计算 (gmx mdrun)
            </span>
            <label className="flex items-center gap-1.5 text-xs cursor-pointer" style={{ color: "var(--text-secondary)" }}>
              <input
                type="checkbox"
                checked={opts.restartCpt}
                onChange={(e) => opts.setRestartCpt(e.target.checked)}
                className="accent-blue-600"
              />
              <span>断点续跑 (-cpi {opts.prefix}.cpt)</span>
            </label>
          </div>
          <div className="gmx-grid-2 items-end">
            <div>
              <label className="gmx-label">输出文件前缀 (-deffnm)</label>
              <input value={opts.prefix} onChange={(e) => opts.setPrefix(e.target.value)} className="gmx-input font-mono" />
            </div>
            <div
              className="rounded-lg px-3 py-2 text-[11.5px] font-mono flex flex-wrap gap-x-3 gap-y-1"
              style={{
                backgroundColor: "var(--bg-panel)",
                border: "1px solid var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              <span>结构: <strong style={{ color: "var(--text-primary)" }}>{opts.prefix}.gro</strong></span>
              <span>能量: <strong style={{ color: "var(--text-primary)" }}>{opts.prefix}.edr</strong></span>
              <span>日志: <strong style={{ color: "var(--text-primary)" }}>{opts.prefix}.log</strong></span>
              {opts.mdpKind !== "em" && (
                <span>轨迹: <strong style={{ color: "var(--text-primary)" }}>{opts.prefix}.xtc</strong></span>
              )}
            </div>
          </div>
        </div>

        {renderEditableCmdBox(opts.mdpKind, opts.specs, opts.title)}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              executeWithAudit(
                `${opts.title} grompp`,
                [getActiveSpecs(opts.mdpKind, opts.specs)[0] || gromppSpec]
              )
            }
            className="gmx-btn"
          >
            <FileCode className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
            1. 仅运行 grompp
          </button>
          <button
            type="button"
            onClick={() =>
              executeWithAudit(
                `${opts.title} mdrun`,
                [getActiveSpecs(opts.mdpKind, opts.specs)[1] || mdrunSpec]
              )
            }
            className="gmx-btn"
          >
            <Play className="w-3.5 h-3.5" style={{ color: "var(--ok)" }} />
            2. 仅运行 mdrun
          </button>
          <button
            type="button"
            onClick={() =>
              executeWithAudit(opts.title, getActiveSpecs(opts.mdpKind, opts.specs))
            }
            className="gmx-btn gmx-btn-primary ml-auto"
          >
            <Zap className="w-3.5 h-3.5" />
            连续运行 (grompp → mdrun)
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="gmx-panel">
      <div className="gmx-master-detail">
        {/* Left Navigation Rail (Master) - 支持一键折叠/展开，100% 避免挤压 */}
        <aside
          className={`gmx-master-rail p-2 flex flex-col gap-2.5 transition-all select-none ${
            railCollapsed ? "collapsed" : ""
          }`}
        >
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-1">
              {!railCollapsed && (
                <div className="flex items-center gap-1.5 truncate">
                  <span
                    className="text-[11px] font-semibold uppercase tracking-wide truncate"
                    style={{ color: "var(--text-muted)" }}
                  >
                    MD 12 步流程
                  </span>
                  <span
                    className="text-[10px] font-mono px-1 py-0.2 rounded"
                    style={{
                      backgroundColor: maxwarn === 0 ? "var(--ok-soft)" : "var(--warn-soft)",
                      color: maxwarn === 0 ? "var(--ok)" : "var(--warn)",
                    }}
                  >
                    mw={maxwarn}
                  </span>
                </div>
              )}
              <button
                type="button"
                onClick={() => setRailCollapsed((v) => !v)}
                title={railCollapsed ? "展开步骤导航栏" : "折叠步骤导航栏（让出 100% 宽度给右侧表单）"}
                className={`p-1 rounded hover:bg-[var(--bg-hover)] transition ${
                  railCollapsed ? "mx-auto" : "ml-auto"
                }`}
                style={{ color: "var(--text-secondary)" }}
              >
                {railCollapsed ? (
                  <PanelLeftOpen className="w-4 h-4" />
                ) : (
                  <PanelLeftClose className="w-4 h-4" />
                )}
              </button>
            </div>

            <div className="flex flex-row flex-wrap gap-1 [@container(min-width:760px)]:flex-col">
              {navItems.map((item) => {
                const active = activeNav === item.key;
                const ready = item.checkFile && !item.skipped && hasFile(item.checkFile);

                if (railCollapsed) {
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setActiveNav(item.key)}
                      title={`${item.badge}: ${item.label}`}
                      className="relative w-8 h-8 rounded-lg flex items-center justify-center font-mono text-[11px] font-semibold transition mx-auto my-0.5"
                      style={{
                        backgroundColor: active ? "var(--accent)" : "transparent",
                        color: active ? "var(--text-inverse)" : "var(--text-secondary)",
                      }}
                    >
                      {item.badge}
                      {ready && (
                        <span
                          className="absolute top-1 right-1 w-2 h-2 rounded-full border border-[var(--bg-subtle)]"
                          style={{ backgroundColor: "var(--ok)" }}
                        />
                      )}
                    </button>
                  );
                }

                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setActiveNav(item.key)}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-[12px] transition"
                    style={{
                      backgroundColor: active ? "var(--bg-active)" : "transparent",
                      color: active
                        ? "var(--accent)"
                        : item.skipped
                        ? "var(--text-muted)"
                        : "var(--text-primary)",
                      fontWeight: active ? 600 : 500,
                      textDecoration: item.skipped ? "line-through" : "none",
                    }}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="font-mono text-[10px] px-1.5 py-0.5 rounded shrink-0"
                        style={{
                          backgroundColor: active ? "var(--accent)" : "var(--bg-panel)",
                          color: active ? "var(--text-inverse)" : "var(--text-muted)",
                          border: active ? "none" : "1px solid var(--border-subtle)",
                        }}
                      >
                        {item.badge}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    {ready && (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--ok)" }} />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pipeline-wide quick actions */}
          <div className="mt-auto pt-2 space-y-1" style={{ borderTop: "1px solid var(--border-subtle)" }}>
            {railCollapsed ? (
              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={syncChainFilenames}
                  title="联动同步上下游文件名"
                  className="p-1.5 rounded hover:bg-[var(--bg-hover)]"
                >
                  <RefreshCw className="w-4 h-4" style={{ color: "var(--accent)" }} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const cmds = assembleFullPipeline();
                    onDryRunResult(cmds);
                    onLog("system", `已生成完整流水线 Dry-Run (${cmds.length} 条命令)`);
                  }}
                  title="Dry-Run 预览全流程"
                  className="p-1.5 rounded hover:bg-[var(--bg-hover)]"
                >
                  <Terminal className="w-4 h-4" style={{ color: "var(--text-secondary)" }} />
                </button>
                <button
                  type="button"
                  onClick={() => executeWithAudit("完整 MD 流水线", assembleFullPipeline())}
                  title="一键运行未跳过步骤"
                  className="p-1.5 rounded bg-[var(--accent)] text-white hover:opacity-90"
                >
                  <Play className="w-4 h-4 fill-current" />
                </button>
              </div>
            ) : (
              <>
                <button type="button" onClick={syncChainFilenames} className="gmx-btn gmx-btn-sm w-full justify-start">
                  <RefreshCw className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
                  联动同步上下游文件名
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const cmds = assembleFullPipeline();
                    onDryRunResult(cmds);
                    onLog("system", `已生成完整流水线 Dry-Run (${cmds.length} 条命令)`);
                  }}
                  className="gmx-btn gmx-btn-sm w-full justify-start"
                >
                  <Terminal className="w-3.5 h-3.5" style={{ color: "var(--text-secondary)" }} />
                  Dry-Run 预览全流程
                </button>
                <button
                  type="button"
                  onClick={() => executeWithAudit("完整 MD 流水线", assembleFullPipeline())}
                  className="gmx-btn gmx-btn-sm gmx-btn-primary w-full justify-center"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  一键运行未跳过步骤
                </button>
              </>
            )}
          </div>
        </aside>

        {/* Right Focused Detail Workspace (Detail) */}
        <section className="flex-1 min-w-0 overflow-y-auto p-4 md:p-5">
          {/* Global Settings */}
          {activeNav === "global" && (
            <div className="space-y-4">
              <div>
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <Sliders className="w-4 h-4" style={{ color: "var(--accent)" }} />
                  全局力场、跳过策略与计算硬件引擎
                </h2>
                <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
                  在此配置 GROMACS 路径、热力学默认参数、MPI/OpenMP 并行线程与拓扑复用策略
                </p>
              </div>

              <div className="gmx-section space-y-3">
                <div className="gmx-grid-2">
                  <FilePathInput label="GROMACS 二进制路径 (gmx / gmx.exe)" value={gmxBin} onChange={setGmxBin} extensions={["exe"]} workDir={workDir} />
                  <div>
                    <label className="gmx-label">安全 -maxwarn 阈值 (默认 0，超限触发审计)</label>
                    <input type="number" min={0} max={10} value={maxwarn} onChange={(e) => setMaxwarn(Number(e.target.value))} className="gmx-input font-mono" />
                  </div>
                </div>

                <div className="gmx-grid-4">
                  <div>
                    <label className="gmx-label">目标温度 (K)</label>
                    <input type="number" value={tempK} onChange={(e) => setTempK(Number(e.target.value))} className="gmx-input font-mono" />
                  </div>
                  <div>
                    <label className="gmx-label">目标压力 (bar)</label>
                    <input type="number" value={pressBar} onChange={(e) => setPressBar(Number(e.target.value))} className="gmx-input font-mono" />
                  </div>
                  <div>
                    <label className="gmx-label">步长 dt (ps)</label>
                    <input type="number" step={0.001} value={dtPs} onChange={(e) => setDtPs(Number(e.target.value))} className="gmx-input font-mono" />
                  </div>
                  <div>
                    <label className="gmx-label">生产步数 ({((nsteps * dtPs) / 1000).toFixed(2)} ns)</label>
                    <input type="number" value={nsteps} onChange={(e) => setNsteps(Number(e.target.value))} className="gmx-input font-mono" />
                  </div>
                </div>

                <div className="gmx-grid-4 items-end">
                  <div>
                    <label className="gmx-label">thread-MPI (-ntmpi)</label>
                    <input type="number" min={1} value={ntmpi} onChange={(e) => setNtmpi(Math.max(1, Number(e.target.value)))} className="gmx-input font-mono" />
                  </div>
                  <div>
                    <label className="gmx-label">OpenMP 线程 (-ntomp)</label>
                    <input type="number" min={1} value={ntomp} onChange={(e) => setNtomp(Math.max(1, Number(e.target.value)))} className="gmx-input font-mono" />
                  </div>
                  <label className="flex items-center gap-2 h-8 px-2.5 rounded-lg cursor-pointer text-xs" style={{ border: "1px solid var(--border-strong)", backgroundColor: "var(--bg-input)" }}>
                    <input type="checkbox" checked={useGpu} onChange={(e) => setUseGpu(e.target.checked)} className="accent-blue-600" />
                    <span>GPU (-nb/-pme gpu)</span>
                  </label>
                  <label className="flex items-center gap-2 h-8 px-2.5 rounded-lg cursor-pointer text-xs" style={{ border: "1px solid var(--border-strong)", backgroundColor: "var(--bg-input)" }}>
                    <input type="checkbox" disabled={!useGpu} checked={gpuUpdate} onChange={(e) => setGpuUpdate(e.target.checked)} className="accent-blue-600" />
                    <span>GPU 积分 (-update)</span>
                  </label>
                </div>
              </div>

              <div className="gmx-section space-y-3">
                <div className="text-xs font-semibold">复用已有拓扑 & 阶段跳过控制</div>
                <div className="flex flex-wrap gap-4 text-xs">
                  <label className="flex items-center gap-1.5 cursor-pointer font-medium" style={{ color: "var(--accent)" }}>
                    <input type="checkbox" checked={useExistingTop} onChange={(e) => setUseExistingTop(e.target.checked)} className="accent-blue-600" />
                    <span>复用已有 .gro + .top (跳过 Step 1)</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={skipEditconf} onChange={(e) => setSkipEditconf(e.target.checked)} className="accent-blue-600" />
                    <span>跳过 editconf</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={skipSolvate} onChange={(e) => setSkipSolvate(e.target.checked)} className="accent-blue-600" />
                    <span>跳过 solvate</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={skipGenion} onChange={(e) => setSkipGenion(e.target.checked)} className="accent-blue-600" />
                    <span>跳过 genion</span>
                  </label>
                </div>

                {useExistingTop && (
                  <div className="gmx-grid-2 pt-2" style={{ borderTop: "1px solid var(--border-subtle)" }}>
                    <FilePathInput label="已有体系结构 (.gro)" value={existingGro} onChange={setExistingGro} extensions={["gro"]} workDir={workDir} existingFiles={overview?.gro_files} />
                    <FilePathInput label="已有体系拓扑 (.top)" value={existingTop} onChange={setExistingTop} extensions={["top"]} workDir={workDir} existingFiles={overview?.top_files} />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Step 1: pdb2gmx */}
          {activeNav === "pdb2gmx" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">Step 1 · 拓扑与氢原子生成 (gmx pdb2gmx)</h2>
                  <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
                    由原始 PDB 生成 GROMACS 坐标、拓扑与位置约束；若已有拓扑可勾选复用
                  </p>
                </div>
                <label className="flex items-center gap-1.5 text-xs cursor-pointer font-medium" style={{ color: "var(--accent)" }}>
                  <input type="checkbox" checked={useExistingTop} onChange={(e) => setUseExistingTop(e.target.checked)} className="accent-blue-600" />
                  <span>已有拓扑（跳过此步）</span>
                </label>
              </div>

              {useExistingTop ? (
                <div className="gmx-section space-y-3">
                  <div className="text-xs font-medium" style={{ color: "var(--accent)" }}>
                    已启用拓扑复用模式（支持有机体系如 FClFCl / 小分子复合物）
                  </div>
                  <div className="gmx-grid-2">
                    <FilePathInput label="已有结构文件 (.gro)" value={existingGro} onChange={setExistingGro} extensions={["gro"]} workDir={workDir} existingFiles={overview?.gro_files} />
                    <FilePathInput label="已有拓扑文件 (.top)" value={existingTop} onChange={setExistingTop} extensions={["top"]} workDir={workDir} existingFiles={overview?.top_files} />
                  </div>
                </div>
              ) : (
                <>
                  <div className="gmx-section space-y-3">
                    <div className="gmx-grid-2">
                      <FilePathInput label="输入原始结构 (.pdb)" flagHint="-f" value={s1InPdb} onChange={setS1InPdb} extensions={["pdb"]} workDir={workDir} existingFiles={overview?.pdb_files} />
                      <FilePathInput label="输出结构 (.gro)" flagHint="-o" value={s1OutGro} onChange={setS1OutGro} extensions={["gro"]} workDir={workDir} existingFiles={overview?.gro_files} />
                      <FilePathInput label="输出拓扑 (.top)" flagHint="-p" value={s1OutTop} onChange={setS1OutTop} extensions={["top"]} workDir={workDir} existingFiles={overview?.top_files} />
                      <FilePathInput label="输出位置约束 (.itp)" flagHint="-i" value={s1OutPosre} onChange={setS1OutPosre} extensions={["itp"]} workDir={workDir} />
                    </div>
                    <div className="gmx-grid-3 items-end">
                      <div>
                        <label className="gmx-label">力场 (-ff)</label>
                        <select value={forceField} onChange={(e) => setForceField(e.target.value)} className="gmx-select">
                          <option value="amber99sb-ildn">amber99sb-ildn</option>
                          <option value="amber14sb">amber14sb</option>
                          <option value="charmm36-jul2022">charmm36-jul2022</option>
                          <option value="oplsaa">oplsaa</option>
                          <option value="gromos54a7">gromos54a7</option>
                        </select>
                      </div>
                      <div>
                        <label className="gmx-label">水模型 (-water)</label>
                        <select value={waterModel} onChange={(e) => setWaterModel(e.target.value)} className="gmx-select">
                          <option value="tip3p">tip3p</option>
                          <option value="spce">spce</option>
                          <option value="spc">spc</option>
                          <option value="tip4p">tip4p</option>
                          <option value="none">none</option>
                        </select>
                      </div>
                      <label className="flex items-center gap-2 h-8 px-2.5 rounded-lg cursor-pointer text-xs" style={{ border: "1px solid var(--border-strong)", backgroundColor: "var(--bg-input)" }}>
                        <input type="checkbox" checked={s1IgnH} onChange={(e) => setS1IgnH(e.target.checked)} className="accent-blue-600" />
                        <span>忽略原氢原子 (-ignh)</span>
                      </label>
                    </div>
                  </div>
                  {renderEditableCmdBox("pdb2gmx", [buildStep1Spec()], "Step 1: pdb2gmx")}
                  <div className="flex justify-end">
                    <button type="button" onClick={() => executeWithAudit("Step 1: pdb2gmx", getActiveSpecs("pdb2gmx", [buildStep1Spec()]))} className="gmx-btn gmx-btn-primary">
                      <Play className="w-3.5 h-3.5" />
                      运行 Step 1 (pdb2gmx)
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Step 2: editconf */}
          {activeNav === "editconf" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">Step 2 · 构建周期性模拟盒子 (gmx editconf)</h2>
                  <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
                    定义模拟盒几何形状、边距或显式长宽高，并将溶质居中
                  </p>
                </div>
                <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                  <input type="checkbox" checked={skipEditconf} onChange={(e) => setSkipEditconf(e.target.checked)} className="accent-blue-600" />
                  <span>跳过此步</span>
                </label>
              </div>
              <div className="gmx-section space-y-3">
                <div className="gmx-grid-2">
                  <FilePathInput label="输入结构 (.gro)" flagHint="-f" value={s2InGro} onChange={setS2InGro} extensions={["gro", "pdb"]} workDir={workDir} existingFiles={overview?.gro_files} />
                  <FilePathInput label="输出盒子结构 (.gro)" flagHint="-o" value={s2OutGro} onChange={setS2OutGro} extensions={["gro"]} workDir={workDir} existingFiles={overview?.gro_files} />
                </div>
                <div className="gmx-grid-4 items-end">
                  <div>
                    <label className="gmx-label">盒子类型 (-bt)</label>
                    <select value={s2BoxType} onChange={(e) => setS2BoxType(e.target.value)} className="gmx-select">
                      <option value="cubic">cubic (正方体)</option>
                      <option value="triclinic">triclinic (三斜)</option>
                      <option value="dodecahedron">dodecahedron (十二面体)</option>
                      <option value="octahedron">octahedron (八面体)</option>
                    </select>
                  </div>
                  <div>
                    <label className="gmx-label">尺寸方式</label>
                    <select value={s2BoxMode} onChange={(e) => setS2BoxMode(e.target.value as "margin" | "explicit")} className="gmx-select">
                      <option value="margin">按边界距离 (-d)</option>
                      <option value="explicit">显式长宽高 (-box)</option>
                    </select>
                  </div>
                  {s2BoxMode === "margin" ? (
                    <div>
                      <label className="gmx-label">边界距离 -d (nm)</label>
                      <input type="number" step={0.1} value={s2Margin} onChange={(e) => setS2Margin(Number(e.target.value))} className="gmx-input font-mono" />
                    </div>
                  ) : (
                    <div>
                      <label className="gmx-label">X / Y / Z (nm)</label>
                      <div className="grid grid-cols-3 gap-1">
                        <input type="number" step={0.5} value={s2BoxX} onChange={(e) => setS2BoxX(Number(e.target.value))} className="gmx-input font-mono px-1.5" />
                        <input type="number" step={0.5} value={s2BoxY} onChange={(e) => setS2BoxY(Number(e.target.value))} className="gmx-input font-mono px-1.5" />
                        <input type="number" step={0.5} value={s2BoxZ} onChange={(e) => setS2BoxZ(Number(e.target.value))} className="gmx-input font-mono px-1.5" />
                      </div>
                    </div>
                  )}
                  <div className="flex items-center gap-3 h-8 text-xs">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={s2Center} onChange={(e) => setS2Center(e.target.checked)} className="accent-blue-600" />
                      <span>居中 (-c)</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={s2Princ} onChange={(e) => setS2Princ(e.target.checked)} className="accent-blue-600" />
                      <span>主轴</span>
                    </label>
                  </div>
                </div>
              </div>
              {renderEditableCmdBox("editconf", [buildStep2Spec()], "Step 2: editconf")}
              <div className="flex justify-end">
                <button type="button" disabled={skipEditconf} onClick={() => executeWithAudit("Step 2: editconf", getActiveSpecs("editconf", [buildStep2Spec()]))} className="gmx-btn gmx-btn-primary">
                  <Play className="w-3.5 h-3.5" />
                  运行 Step 2 (editconf)
                </button>
              </div>
            </div>
          )}

          {/* Step 3: solvate */}
          {activeNav === "solvate" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">Step 3 · 溶剂填充 (gmx solvate)</h2>
                  <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
                    向模拟盒填充水或有机溶剂并自动更新拓扑分子数
                  </p>
                </div>
                <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                  <input type="checkbox" checked={skipSolvate} onChange={(e) => setSkipSolvate(e.target.checked)} className="accent-blue-600" />
                  <span>跳过此步</span>
                </label>
              </div>
              <div className="gmx-section">
                <div className="gmx-grid-2">
                  <FilePathInput label="输入溶质盒子 (.gro)" flagHint="-cp" value={s3InGro} onChange={setS3InGro} extensions={["gro"]} workDir={workDir} existingFiles={overview?.gro_files} />
                  <FilePathInput label="溶剂构象库 (-cs)" flagHint="-cs" value={s3SolventCs} onChange={setS3SolventCs} extensions={["gro"]} workDir={workDir} />
                  <FilePathInput label="输出溶剂化结构 (.gro)" flagHint="-o" value={s3OutGro} onChange={setS3OutGro} extensions={["gro"]} workDir={workDir} existingFiles={overview?.gro_files} />
                  <FilePathInput label="同步更新拓扑 (.top)" flagHint="-p" value={s3Top} onChange={setS3Top} extensions={["top"]} workDir={workDir} existingFiles={overview?.top_files} />
                </div>
              </div>
              {renderEditableCmdBox("solvate", [buildStep3Spec()], "Step 3: solvate")}
              <div className="flex justify-end">
                <button type="button" disabled={skipSolvate} onClick={() => executeWithAudit("Step 3: solvate", getActiveSpecs("solvate", [buildStep3Spec()]))} className="gmx-btn gmx-btn-primary">
                  <Play className="w-3.5 h-3.5" />
                  运行 Step 3 (solvate)
                </button>
              </div>
            </div>
          )}

          {/* Step 4: genion */}
          {activeNav === "genion" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">Step 4 · 添加抗衡离子与生理盐 (grompp + genion)</h2>
                  <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
                    自动中和体系净电荷并设置目标摩尔盐浓度
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => handleGenerateMdp("ions", s4Mdp)} className="gmx-btn gmx-btn-sm">
                    <Sparkles className="w-3.5 h-3.5" style={{ color: "var(--warn)" }} />
                    生成 ions.mdp
                  </button>
                  <button type="button" onClick={() => onOpenEditorFile?.(s4Mdp)} className="gmx-btn gmx-btn-sm">
                    <Edit3 className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
                    编辑 MDP
                  </button>
                  <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                    <input type="checkbox" checked={skipGenion} onChange={(e) => setSkipGenion(e.target.checked)} className="accent-blue-600" />
                    <span>跳过</span>
                  </label>
                </div>
              </div>
              <div className="gmx-section space-y-3">
                <div className="gmx-grid-2">
                  <FilePathInput label="离子参数文件 (.mdp)" flagHint="-f" value={s4Mdp} onChange={setS4Mdp} extensions={["mdp"]} workDir={workDir} existingFiles={overview?.mdp_files} />
                  <FilePathInput label="输入溶剂化结构 (.gro)" flagHint="-c" value={s4InGro} onChange={setS4InGro} extensions={["gro"]} workDir={workDir} existingFiles={overview?.gro_files} />
                  <FilePathInput label="拓扑文件 (.top)" flagHint="-p" value={s4Top} onChange={setS4Top} extensions={["top"]} workDir={workDir} existingFiles={overview?.top_files} />
                  <FilePathInput label="输出加离子后结构 (.gro)" flagHint="-o" value={s4OutGro} onChange={setS4OutGro} extensions={["gro"]} workDir={workDir} existingFiles={overview?.gro_files} />
                </div>
                <div className="gmx-grid-4 items-end">
                  <div>
                    <label className="gmx-label">临时 TPR</label>
                    <input value={s4TmpTpr} onChange={(e) => setS4TmpTpr(e.target.value)} className="gmx-input font-mono" />
                  </div>
                  <div>
                    <label className="gmx-label">阳/阴离子 (-pname/-nname)</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input value={s4Pname} onChange={(e) => setS4Pname(e.target.value)} className="gmx-input font-mono" />
                      <input value={s4Nname} onChange={(e) => setS4Nname(e.target.value)} className="gmx-input font-mono" />
                    </div>
                  </div>
                  <div>
                    <label className="gmx-label">盐浓度 (M) / 替换组</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input type="number" step={0.05} min={0} value={s4Conc} onChange={(e) => setS4Conc(Number(e.target.value))} className="gmx-input font-mono" />
                      <input value={s4ReplaceGroup} onChange={(e) => setS4ReplaceGroup(e.target.value)} className="gmx-input font-mono" />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 h-8 px-2.5 rounded-lg cursor-pointer text-xs" style={{ border: "1px solid var(--border-strong)", backgroundColor: "var(--bg-input)" }}>
                    <input type="checkbox" checked={s4Neutral} onChange={(e) => setS4Neutral(e.target.checked)} className="accent-blue-600" />
                    <span>电中性 (-neutral)</span>
                  </label>
                </div>
              </div>
              {renderEditableCmdBox("genion", buildStep4Specs(), "Step 4: genion")}
              <div className="flex justify-end">
                <button type="button" disabled={skipGenion} onClick={() => executeWithAudit("Step 4: genion", getActiveSpecs("genion", buildStep4Specs()))} className="gmx-btn gmx-btn-primary">
                  <Play className="w-3.5 h-3.5" />
                  运行 Step 4 (grompp + genion)
                </button>
              </div>
            </div>
          )}

          {/* Step 5–12 */}
          {activeNav === "em" &&
            renderSimStage({
              title: "Step 5–6 · 能量最小化 (Energy Minimization)",
              subtitle: "消除初始结构原子重叠与高能坏接触，确保最大力 Fmax 收敛",
              mdpKind: "em",
              mdp: emMdp, setMdp: setEmMdp, inGro: emInGro, setInGro: setEmInGro,
              top: emTop, setTop: setEmTop, tpr: emTpr, setTpr: setEmTpr,
              prefix: emPrefix, setPrefix: setEmPrefix, restartCpt: emRestartCpt, setRestartCpt: setEmRestartCpt,
              specs: buildEmSpecs(),
            })}

          {activeNav === "nvt" &&
            renderSimStage({
              title: "Step 7–8 · NVT 恒温平衡 (NVT Equilibration)",
              subtitle: `在固定体积下耦合至目标温度 ${tempK} K（建议施加位置约束 -r）`,
              mdpKind: "nvt",
              mdp: nvtMdp, setMdp: setNvtMdp, inGro: nvtInGro, setInGro: setNvtInGro,
              refGro: nvtRefGro, setRefGro: setNvtRefGro,
              top: nvtTop, setTop: setNvtTop, tpr: nvtTpr, setTpr: setNvtTpr,
              prefix: nvtPrefix, setPrefix: setNvtPrefix, restartCpt: nvtRestartCpt, setRestartCpt: setNvtRestartCpt,
              specs: buildNvtSpecs(),
            })}

          {activeNav === "npt" &&
            renderSimStage({
              title: "Step 9–10 · NPT 恒压平衡 (NPT Equilibration)",
              subtitle: `承接 NVT 检查点在 ${pressBar} bar 下弛豫盒子密度与压力`,
              mdpKind: "npt",
              mdp: nptMdp, setMdp: setNptMdp, inGro: nptInGro, setInGro: setNptInGro,
              refGro: nptRefGro, setRefGro: setNptRefGro, inCpt: nptInCpt, setInCpt: setNptInCpt,
              top: nptTop, setTop: setNptTop, tpr: nptTpr, setTpr: setNptTpr,
              prefix: nptPrefix, setPrefix: setNptPrefix, restartCpt: nptRestartCpt, setRestartCpt: setNptRestartCpt,
              specs: buildNptSpecs(),
            })}

          {activeNav === "md" &&
            renderSimStage({
              title: "Step 11–12 · 生产动力学模拟 (Production MD)",
              subtitle: `释放位置约束，采集生产轨迹（当前配置 ${((nsteps * dtPs) / 1000).toFixed(2)} ns）`,
              mdpKind: "md",
              mdp: mdMdp, setMdp: setMdMdp, inGro: mdInGro, setInGro: setMdInGro,
              inCpt: mdInCpt, setInCpt: setMdInCpt,
              top: mdTop, setTop: setMdTop, tpr: mdTpr, setTpr: setMdTpr,
              prefix: mdPrefix, setPrefix: setMdPrefix, restartCpt: mdRestartCpt, setRestartCpt: setMdRestartCpt,
              specs: buildMdSpecs(),
            })}

          {/* SA Evaporation */}
          {activeNav === "evap" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold flex items-center gap-2">
                    <Droplets className="w-4 h-4" style={{ color: "var(--accent)" }} />
                    SA 溶剂/添加剂退火蒸发成膜循环
                  </h2>
                  <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
                    内置防覆盖保护（自动生成 .bak 并禁止原地覆写），支持按真实空间 Z 轴删除并同步拓扑
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-md font-mono text-xs" style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}>
                  Next Loop #{overview?.next_sa_loop ?? saCurrentLoop} / {saTotalLoops}
                </span>
              </div>

              <div className="gmx-section space-y-3">
                <div className="gmx-grid-3">
                  <FilePathInput label="当前输入结构 (.gro)" value={saInGro} onChange={setSaInGro} extensions={["gro"]} workDir={workDir} existingFiles={overview?.gro_files} />
                  <FilePathInput label="当前输入拓扑 (.top)" value={saInTop} onChange={setSaInTop} extensions={["top"]} workDir={workDir} existingFiles={overview?.top_files} />
                  <FilePathInput label="蒸发后平衡 MDP (.mdp)" value={saMdp} onChange={setSaMdp} extensions={["mdp"]} workDir={workDir} existingFiles={overview?.mdp_files} />
                </div>
                <div className="gmx-grid-4">
                  <div>
                    <label className="gmx-label">目标溶剂残基名 (如 SOL / DIO)</label>
                    <input value={saResname} onChange={(e) => setSaResname(e.target.value)} className="gmx-input font-mono" />
                  </div>
                  <div>
                    <label className="gmx-label">单轮删除分子数</label>
                    <input type="number" value={saDeleteCount} onChange={(e) => setSaDeleteCount(Number(e.target.value))} className="gmx-input font-mono" />
                  </div>
                  <div>
                    <label className="gmx-label">目标总轮数</label>
                    <input type="number" value={saTotalLoops} onChange={(e) => setSaTotalLoops(Number(e.target.value))} className="gmx-input font-mono" />
                  </div>
                  <div>
                    <label className="gmx-label">空间策略</label>
                    <select value={saStrategy} onChange={(e) => setSaStrategy(e.target.value as SolventDeleteStrategy)} className="gmx-select">
                      <option value="z_top">z_top · 表面最高 Z 蒸发</option>
                      <option value="z_bottom">z_bottom · 底部最低 Z</option>
                      <option value="bottom">bottom · 文件末尾</option>
                      <option value="top">top · 文件首部</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => handleSaSingleEvaporate(false)} className="gmx-btn">
                  <Droplets className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
                  仅执行单轮溶剂删除与拓扑同步
                </button>
                <button type="button" onClick={() => handleSaSingleEvaporate(true)} className="gmx-btn gmx-btn-primary">
                  <Flame className="w-3.5 h-3.5" />
                  执行单轮 SA 闭环 (删溶剂 → grompp → mdrun)
                </button>
              </div>
            </div>
          )}

          {/* Annealing */}
          {activeNav === "anneal" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold flex items-center gap-2">
                    <Flame className="w-4 h-4" style={{ color: "var(--warn)" }} />
                    升降温退火模拟 (Annealing)
                  </h2>
                  <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
                    编辑时间-温度控制曲线，写入 anneal.mdp 并执行 grompp + mdrun
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setAnnealPoints((prev) => [
                      ...prev,
                      {
                        timePs: (prev[prev.length - 1]?.timePs ?? 1000) + 500,
                        tempK: prev[prev.length - 1]?.tempK ?? 300,
                      },
                    ])
                  }
                  className="gmx-btn gmx-btn-sm"
                >
                  <Plus className="w-3.5 h-3.5" />
                  添加控制点
                </button>
              </div>

              <div className="gmx-section space-y-3">
                <div className="gmx-grid-2">
                  <FilePathInput label="输入结构 (.gro)" flagHint="-c" value={annealInGro} onChange={setAnnealInGro} extensions={["gro"]} workDir={workDir} existingFiles={overview?.gro_files} />
                  <FilePathInput label="拓扑文件 (.top)" flagHint="-p" value={annealTop} onChange={setAnnealTop} extensions={["top"]} workDir={workDir} existingFiles={overview?.top_files} />
                  <FilePathInput label="退火参数 (.mdp)" flagHint="-f" value={annealMdpFile} onChange={setAnnealMdpFile} extensions={["mdp"]} workDir={workDir} existingFiles={overview?.mdp_files} />
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="gmx-label">输出 TPR</label>
                      <input value={annealTpr} onChange={(e) => setAnnealTpr(e.target.value)} className="gmx-input font-mono" />
                    </div>
                    <div>
                      <label className="gmx-label">输出前缀</label>
                      <input value={annealPrefix} onChange={(e) => setAnnealPrefix(e.target.value)} className="gmx-input font-mono" />
                    </div>
                  </div>
                </div>

                <table className="w-full text-xs font-mono text-left">
                  <thead>
                    <tr style={{ borderBottom: "1px solid var(--border-subtle)", color: "var(--text-muted)" }}>
                      <th className="py-1.5 px-2">阶段</th>
                      <th className="py-1.5 px-2">累积时间 (ps)</th>
                      <th className="py-1.5 px-2">目标温度 (K)</th>
                      <th className="py-1.5 px-2 text-right">删除</th>
                    </tr>
                  </thead>
                  <tbody>
                    {annealPoints.map((pt, idx) => (
                      <tr key={idx} style={{ borderBottom: "1px solid var(--border-subtle)" }}>
                        <td className="py-1.5 px-2">#{idx + 1}</td>
                        <td className="py-1.5 px-2">
                          <input
                            type="number"
                            value={pt.timePs}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              setAnnealPoints((prev) => prev.map((p, i) => (i === idx ? { ...p, timePs: v } : p)));
                            }}
                            className="gmx-input h-7 w-28"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="number"
                            value={pt.tempK}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              setAnnealPoints((prev) => prev.map((p, i) => (i === idx ? { ...p, tempK: v } : p)));
                            }}
                            className="gmx-input h-7 w-28"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          {annealPoints.length > 2 && (
                            <button
                              type="button"
                              onClick={() => setAnnealPoints((prev) => prev.filter((_, i) => i !== idx))}
                              className="gmx-btn gmx-btn-sm px-1.5"
                              style={{ color: "var(--danger)" }}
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

              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => handleGenerateMdp("anneal", annealMdpFile)} className="gmx-btn">
                  <Sparkles className="w-3.5 h-3.5" style={{ color: "var(--warn)" }} />
                  生成并写入 {annealMdpFile}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    executeWithAudit("退火模拟", [
                      {
                        program: gmxBin,
                        args: ["grompp", "-f", annealMdpFile, "-c", annealInGro, "-p", annealTop, "-o", annealTpr, "-maxwarn", String(maxwarn)],
                        stdin: null,
                        description: "grompp (anneal)",
                      },
                      {
                        program: gmxBin,
                        args: ["mdrun", "-v", "-s", annealTpr, "-deffnm", annealPrefix, ...mdrunHardwareArgs(false)],
                        stdin: null,
                        description: "mdrun (anneal)",
                      },
                    ])
                  }
                  className="gmx-btn gmx-btn-primary"
                >
                  <Play className="w-3.5 h-3.5" />
                  运行退火模拟 (grompp → mdrun)
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

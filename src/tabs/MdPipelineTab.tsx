import React, { useMemo, useState } from "react";
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Droplets,
  Edit3,
  FileCode,
  Flame,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Save,
  Sliders,
  Sparkles,
  Terminal,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import type {
  CommandSpec,
  Language,
  SolventDeleteStrategy,
  WorkspaceOverview,
} from "../types/gromacs";
import {
  buildMdpFile,
  deleteSolventSa,
  readFile,
  writeFile,
} from "../services/tauriBridge";
import { FilePathInput } from "../components/FilePathInput";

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

type SubTab = "workflow" | "global" | "evap" | "anneal";
type StageKey =
  | "pdb2gmx"
  | "editconf"
  | "solvate"
  | "genion"
  | "em"
  | "nvt"
  | "npt"
  | "md";

interface AnnealPoint {
  timePs: number;
  tempK: number;
}

function joinPath(dir: string, file: string): string {
  if (!file) return dir;
  if (/^[a-zA-Z]:[\\/]/.test(file) || file.startsWith("/")) return file;
  const cleanDir = dir.replace(/[\\/]+$/, "");
  return `${cleanDir}/${file}`;
}

function formatCmdPreview(spec: CommandSpec): string {
  const cmd = `${spec.program} ${spec.args.join(" ")}`;
  return spec.stdin ? `echo "${spec.stdin.trim()}" | ${cmd}` : cmd;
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
  const [subTab, setSubTab] = useState<SubTab>("workflow");
  const [expandedStages, setExpandedStages] = useState<Record<StageKey, boolean>>({
    pdb2gmx: true,
    editconf: false,
    solvate: false,
    genion: false,
    em: true,
    nvt: false,
    npt: false,
    md: false,
  });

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
  const [nsteps, setNsteps] = useState(5000000); // 10 ns
  const [ntmpi, setNtmpi] = useState(1);
  const [ntomp, setNtomp] = useState(8);
  const [useGpu, setUseGpu] = useState(true);
  const [gpuUpdate, setGpuUpdate] = useState(true);

  // ── 2. 拓扑复用与跳过开关 ───────────────────────────────────────────────
  const [useExistingTop, setUseExistingTop] = useState(false);
  const [existingGro, setExistingGro] = useState("processed.gro");
  const [existingTop, setExistingTop] = useState("topol.top");
  const [skipEditconf, setSkipEditconf] = useState(false);
  const [skipSolvate, setSkipSolvate] = useState(false);
  const [skipGenion, setSkipGenion] = useState(false);

  // ── 3. Step 1: pdb2gmx ────────────────────────────────────────────────
  const [s1InPdb, setS1InPdb] = useState("protein.pdb");
  const [s1OutGro, setS1OutGro] = useState("processed.gro");
  const [s1OutTop, setS1OutTop] = useState("topol.top");
  const [s1OutPosre, setS1OutPosre] = useState("posre.itp");
  const [s1IgnH, setS1IgnH] = useState(true);

  // ── 4. Step 2: editconf ───────────────────────────────────────────────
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

  // ── 5. Step 3: solvate ────────────────────────────────────────────────
  const [s3InGro, setS3InGro] = useState("newbox.gro");
  const [s3SolventCs, setS3SolventCs] = useState("spc216.gro");
  const [s3Top, setS3Top] = useState("topol.top");
  const [s3OutGro, setS3OutGro] = useState("solv.gro");

  // ── 6. Step 4: genion ─────────────────────────────────────────────────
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

  // ── 7. Step 5 & 6: EM ─────────────────────────────────────────────────
  const [emMdp, setEmMdp] = useState("em.mdp");
  const [emInGro, setEmInGro] = useState("ions.gro");
  const [emTop, setEmTop] = useState("topol.top");
  const [emTpr, setEmTpr] = useState("em.tpr");
  const [emPrefix, setEmPrefix] = useState("em");
  const [emRestartCpt, setEmRestartCpt] = useState(false);

  // ── 8. Step 7 & 8: NVT ────────────────────────────────────────────────
  const [nvtMdp, setNvtMdp] = useState("nvt.mdp");
  const [nvtInGro, setNvtInGro] = useState("em.gro");
  const [nvtRefGro, setNvtRefGro] = useState("em.gro");
  const [nvtTop, setNvtTop] = useState("topol.top");
  const [nvtTpr, setNvtTpr] = useState("nvt.tpr");
  const [nvtPrefix, setNvtPrefix] = useState("nvt");
  const [nvtRestartCpt, setNvtRestartCpt] = useState(false);

  // ── 9. Step 9 & 10: NPT ───────────────────────────────────────────────
  const [nptMdp, setNptMdp] = useState("npt.mdp");
  const [nptInGro, setNptInGro] = useState("nvt.gro");
  const [nptRefGro, setNptRefGro] = useState("nvt.gro");
  const [nptInCpt, setNptInCpt] = useState("nvt.cpt");
  const [nptTop, setNptTop] = useState("topol.top");
  const [nptTpr, setNptTpr] = useState("npt.tpr");
  const [nptPrefix, setNptPrefix] = useState("npt");
  const [nptRestartCpt, setNptRestartCpt] = useState(false);

  // ── 10. Step 11 & 12: Production MD ───────────────────────────────────
  const [mdMdp, setMdMdp] = useState("md.mdp");
  const [mdInGro, setMdInGro] = useState("npt.gro");
  const [mdInCpt, setMdInCpt] = useState("npt.cpt");
  const [mdTop, setMdTop] = useState("topol.top");
  const [mdTpr, setMdTpr] = useState("md.tpr");
  const [mdPrefix, setMdPrefix] = useState("md");
  const [mdRestartCpt, setMdRestartCpt] = useState(false);

  // ── 11. SA 溶剂蒸发循环 ───────────────────────────────────────────────
  const [saResname, setSaResname] = useState("SOL");
  const [saDeleteCount, setSaDeleteCount] = useState(100);
  const [saStrategy, setSaStrategy] = useState<SolventDeleteStrategy>("z_top");
  const [saInGro, setSaInGro] = useState("npt.gro");
  const [saInTop, setSaInTop] = useState("topol.top");
  const [saMdp, setSaMdp] = useState("npt.mdp");
  const [saTotalLoops, setSaTotalLoops] = useState(50);
  const [saCurrentLoop, setSaCurrentLoop] = useState(overview?.next_sa_loop ?? 1);

  // ── 12. 升降温退火模拟 ────────────────────────────────────────────────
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
  const [annealMdpText, setAnnealMdpText] = useState("");

  // ── 13. MDP 在线编辑器弹窗状态 ────────────────────────────────────────
  const [mdpEditorOpen, setMdpEditorOpen] = useState(false);
  const [mdpEditorFile, setMdpEditorFile] = useState("em.mdp");
  const [mdpEditorContent, setMdpEditorContent] = useState("");

  // ── 工作区文件集合（用于就绪状态高亮） ────────────────────────────────
  const allWorkspaceFiles = useMemo(() => {
    if (!overview) return [];
    return [
      ...overview.gro_files,
      ...overview.top_files,
      ...overview.mdp_files,
      ...overview.ndx_files,
      ...overview.log_files,
    ];
  }, [overview]);

  const hasFile = (name: string) => {
    const base = name.split(/[/\\]/).pop() || name;
    return allWorkspaceFiles.includes(base);
  };

  // ── 上下游文件名一键联动同步 ──────────────────────────────────────────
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
    onLog("system", "已按当前跳过策略自动串联 Step 1–12 上下游输入输出文件名");
  };

  // ── 构造各类 GROMACS 命令 ─────────────────────────────────────────────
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
      "pdb2gmx",
      "-f",
      s1InPdb,
      "-o",
      s1OutGro,
      "-p",
      s1OutTop,
      "-i",
      s1OutPosre,
      "-ff",
      forceField,
      "-water",
      waterModel,
      ...(s1IgnH ? ["-ignh"] : []),
    ],
    stdin: null,
    description: "Step 1: pdb2gmx 生成拓扑与氢原子",
  });

  const buildStep2Spec = (): CommandSpec => ({
    program: gmxBin,
    args: [
      "editconf",
      "-f",
      s2InGro,
      "-o",
      s2OutGro,
      "-bt",
      s2BoxType,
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
      args: [
        "grompp",
        "-f",
        s4Mdp,
        "-c",
        s4InGro,
        "-p",
        s4Top,
        "-o",
        s4TmpTpr,
        "-maxwarn",
        String(maxwarn),
      ],
      stdin: null,
      description: "Step 4a: grompp 准备加离子 tpr",
    },
    {
      program: gmxBin,
      args: [
        "genion",
        "-s",
        s4TmpTpr,
        "-o",
        s4OutGro,
        "-p",
        s4Top,
        "-pname",
        s4Pname,
        "-nname",
        s4Nname,
        ...(s4Conc > 0 ? ["-conc", String(s4Conc)] : []),
        ...(s4Neutral ? ["-neutral"] : []),
      ],
      stdin: `${s4ReplaceGroup}\n`,
      description: "Step 4b: genion 添加抗衡离子与生理盐",
    },
  ];

  const buildEmSpecs = (): [CommandSpec, CommandSpec] => [
    {
      program: gmxBin,
      args: [
        "grompp",
        "-f",
        emMdp,
        "-c",
        emInGro,
        "-p",
        emTop,
        "-o",
        emTpr,
        "-maxwarn",
        String(maxwarn),
      ],
      stdin: null,
      description: "Step 5: grompp (EM)",
    },
    {
      program: gmxBin,
      args: [
        "mdrun",
        "-v",
        "-s",
        emTpr,
        "-deffnm",
        emPrefix,
        ...mdrunHardwareArgs(true),
        ...(emRestartCpt ? ["-cpi", `${emPrefix}.cpt`] : []),
      ],
      stdin: null,
      description: "Step 6: mdrun 能量最小化 (EM)",
    },
  ];

  const buildNvtSpecs = (): [CommandSpec, CommandSpec] => [
    {
      program: gmxBin,
      args: [
        "grompp",
        "-f",
        nvtMdp,
        "-c",
        nvtInGro,
        ...(nvtRefGro.trim() ? ["-r", nvtRefGro] : []),
        "-p",
        nvtTop,
        "-o",
        nvtTpr,
        "-maxwarn",
        String(maxwarn),
      ],
      stdin: null,
      description: "Step 7: grompp (NVT)",
    },
    {
      program: gmxBin,
      args: [
        "mdrun",
        "-v",
        "-s",
        nvtTpr,
        "-deffnm",
        nvtPrefix,
        ...mdrunHardwareArgs(false),
        ...(nvtRestartCpt ? ["-cpi", `${nvtPrefix}.cpt`] : []),
      ],
      stdin: null,
      description: "Step 8: mdrun 恒温平衡 (NVT)",
    },
  ];

  const buildNptSpecs = (): [CommandSpec, CommandSpec] => [
    {
      program: gmxBin,
      args: [
        "grompp",
        "-f",
        nptMdp,
        "-c",
        nptInGro,
        ...(nptRefGro.trim() ? ["-r", nptRefGro] : []),
        ...(nptInCpt.trim() ? ["-t", nptInCpt] : []),
        "-p",
        nptTop,
        "-o",
        nptTpr,
        "-maxwarn",
        String(maxwarn),
      ],
      stdin: null,
      description: "Step 9: grompp (NPT)",
    },
    {
      program: gmxBin,
      args: [
        "mdrun",
        "-v",
        "-s",
        nptTpr,
        "-deffnm",
        nptPrefix,
        ...mdrunHardwareArgs(false),
        ...(nptRestartCpt ? ["-cpi", `${nptPrefix}.cpt`] : []),
      ],
      stdin: null,
      description: "Step 10: mdrun 恒压平衡 (NPT)",
    },
  ];

  const buildMdSpecs = (): [CommandSpec, CommandSpec] => [
    {
      program: gmxBin,
      args: [
        "grompp",
        "-f",
        mdMdp,
        "-c",
        mdInGro,
        ...(mdInCpt.trim() ? ["-t", mdInCpt] : []),
        "-p",
        mdTop,
        "-o",
        mdTpr,
        "-maxwarn",
        String(maxwarn),
      ],
      stdin: null,
      description: "Step 11: grompp (Production MD)",
    },
    {
      program: gmxBin,
      args: [
        "mdrun",
        "-v",
        "-s",
        mdTpr,
        "-deffnm",
        mdPrefix,
        ...mdrunHardwareArgs(false),
        ...(mdRestartCpt ? ["-cpi", `${mdPrefix}.cpt`] : []),
      ],
      stdin: null,
      description: "Step 12: mdrun 生产模拟 (Production MD)",
    },
  ];

  // 汇总当前表单配置构成的完整流水线
  const assembleFullPipeline = (): CommandSpec[] => {
    const list: CommandSpec[] = [];
    if (!useExistingTop) list.push(buildStep1Spec());
    if (!skipEditconf) list.push(buildStep2Spec());
    if (!skipSolvate) list.push(buildStep3Spec());
    if (!skipGenion) list.push(...buildStep4Specs());
    list.push(...buildEmSpecs());
    list.push(...buildNvtSpecs());
    list.push(...buildNptSpecs());
    list.push(...buildMdSpecs());
    return list;
  };

  // 执行单步或多步（带 maxwarn 审计拦截）
  const executeWithAudit = (label: string, specs: CommandSpec[]) => {
    const hasMaxwarn =
      maxwarn > 0 && specs.some((s) => s.args.includes("-maxwarn"));
    const doRun = () => {
      onExecuteCommands(specs);
      onLog("system", `提交执行: ${label} (${specs.length} 条命令)`);
    };
    if (hasMaxwarn) {
      onRequestMaxwarnAudit(maxwarn, doRun);
    } else {
      doRun();
    }
  };

  // ── 生成默认 MDP 并写入工作目录 ───────────────────────────────────────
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
          ? Math.round(
              ((annealPoints[annealPoints.length - 1]?.timePs ?? 1000) / dtPs)
            )
          : nsteps;

      const content = await buildMdpFile({
        kind: kind === "ions" ? "em" : kind,
        tempK: kind === "anneal" ? annealPoints[0]?.tempK ?? tempK : tempK,
        nsteps: nstepsByKind,
        dt: dtPs,
        tauT: 0.1,
        annealTimes:
          kind === "anneal"
            ? annealPoints.map((p) => p.timePs).join(" ")
            : undefined,
        annealTemps:
          kind === "anneal"
            ? annealPoints.map((p) => p.tempK).join(" ")
            : undefined,
      });

      const fullPath = joinPath(workDir, targetFilename);
      await writeFile(fullPath, content);
      if (kind === "anneal") setAnnealMdpText(content);
      onLog("stdout", `已生成并写入 MDP 模板: ${fullPath}`);
      onRefreshPreview();
    } catch (err) {
      onLog("stderr", `生成 MDP 失败 (${targetFilename}): ${err}`);
    }
  };

  // 打开 MDP 在线编辑器
  const handleOpenMdpEditor = async (filename: string, kind: "em" | "nvt" | "npt" | "md" | "ions") => {
    setMdpEditorFile(filename);
    try {
      const fullPath = joinPath(workDir, filename);
      const existing = await readFile(fullPath);
      if (existing && existing.trim().length > 0) {
        setMdpEditorContent(existing);
      } else {
        const generated = await buildMdpFile({
          kind: kind === "ions" ? "em" : kind,
          tempK,
          nsteps: kind === "md" ? nsteps : 50000,
          dt: dtPs,
          tauT: 0.1,
        });
        setMdpEditorContent(generated);
      }
    } catch {
      const generated = await buildMdpFile({
        kind: kind === "ions" ? "em" : kind,
        tempK,
        nsteps: kind === "md" ? nsteps : 50000,
        dt: dtPs,
        tauT: 0.1,
      });
      setMdpEditorContent(generated);
    }
    setMdpEditorOpen(true);
  };

  const handleSaveMdpEditor = async () => {
    try {
      const fullPath = joinPath(workDir, mdpEditorFile);
      await writeFile(fullPath, mdpEditorContent);
      onLog("stdout", `已保存 MDP 文件: ${fullPath}`);
      setMdpEditorOpen(false);
      onRefreshPreview();
    } catch (err) {
      onLog("stderr", `保存 MDP 失败: ${err}`);
    }
  };

  // ── SA 溶剂蒸发：单轮删溶剂 & 单轮完整闭环 ─────────────────────────────
  const handleSaSingleEvaporate = async (andRunMd = false) => {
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
        `SA Loop #${nextLoop} 溶剂删除完成 (${res.strategy}): 移除 ${res.removed_molecules} 个 ${saResname}，剩余 ${res.remaining_solvent_molecules} → ${outGroName}`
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
            args: [
              "grompp",
              "-f",
              saMdp,
              "-c",
              outGroName,
              "-p",
              outTopName,
              "-o",
              tprName,
              "-maxwarn",
              String(maxwarn),
            ],
            stdin: null,
            description: `SA Loop #${nextLoop} grompp`,
          },
          {
            program: gmxBin,
            args: [
              "mdrun",
              "-v",
              "-s",
              tprName,
              "-deffnm",
              prefix,
              ...mdrunHardwareArgs(false),
            ],
            stdin: null,
            description: `SA Loop #${nextLoop} mdrun`,
          },
        ]);
      }
    } catch (err) {
      onLog("stderr", `SA 溶剂蒸发失败: ${err}`);
    }
  };

  // ── 顶部 8 阶段交互导航栏数据 ──────────────────────────────────────────
  const stageMeta: Array<{
    key: StageKey;
    num: number;
    title: string;
    short: string;
    checkFile: string;
    skipped?: boolean;
  }> = [
    { key: "pdb2gmx", num: 1, title: "拓扑生成 (pdb2gmx)", short: "1. pdb2gmx", checkFile: s1OutGro, skipped: useExistingTop },
    { key: "editconf", num: 2, title: "盒子构建 (editconf)", short: "2. editconf", checkFile: s2OutGro, skipped: skipEditconf },
    { key: "solvate", num: 3, title: "填充溶剂 (solvate)", short: "3. solvate", checkFile: s3OutGro, skipped: skipSolvate },
    { key: "genion", num: 4, title: "添加离子 (genion)", short: "4. genion", checkFile: s4OutGro, skipped: skipGenion },
    { key: "em", num: 5, title: "能量最小化 (EM)", short: "5. EM", checkFile: `${emPrefix}.gro` },
    { key: "nvt", num: 6, title: "恒温平衡 (NVT)", short: "6. NVT", checkFile: `${nvtPrefix}.gro` },
    { key: "npt", num: 7, title: "恒压平衡 (NPT)", short: "7. NPT", checkFile: `${nptPrefix}.gro` },
    { key: "md", num: 8, title: "生产模拟 (MD)", short: "8. Prod MD", checkFile: `${mdPrefix}.gro` },
  ];

  const jumpToStage = (key: StageKey) => {
    setSubTab("workflow");
    setExpandedStages((prev) => ({ ...prev, [key]: true }));
    setTimeout(() => {
      document.getElementById(`md-stage-${key}`)?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }, 30);
  };

  const toggleStage = (key: StageKey) => {
    setExpandedStages((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const setAllExpanded = (val: boolean) => {
    setExpandedStages({
      pdb2gmx: val,
      editconf: val,
      solvate: val,
      genion: val,
      em: val,
      nvt: val,
      npt: val,
      md: val,
    });
  };

  // 全流程 Dry-Run & Run
  const handleFullDryRun = () => {
    const cmds = assembleFullPipeline();
    onDryRunResult(cmds);
    onLog("system", `已按当前所有步骤表单参数生成完整流水线预览 (${cmds.length} 条命令)`);
  };

  const handleFullRun = () => {
    const cmds = assembleFullPipeline();
    executeWithAudit("完整 MD 流水线", cmds);
  };

  // 用于在卡片顶部渲染统一折叠头
  const renderStageCard = (
    key: StageKey,
    badgeColor: string,
    stepTag: string,
    title: string,
    summaryRight: string,
    skipped: boolean,
    readyFile: string,
    children: React.ReactNode
  ) => {
    const isOpen = expandedStages[key];
    const isReady = hasFile(readyFile);

    return (
      <div
        id={`md-stage-${key}`}
        className={`rounded-xl border transition ${
          skipped
            ? "border-slate-800/60 bg-slate-900/30 opacity-65"
            : isOpen
            ? "border-slate-700 bg-slate-900/80 shadow-md"
            : "border-slate-800 bg-slate-900/50 hover:border-slate-700"
        }`}
      >
        <button
          type="button"
          onClick={() => toggleStage(key)}
          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left"
        >
          <div className="flex items-center gap-2 min-w-0">
            {isOpen ? (
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
            )}
            <span className={`w-2 h-2 rounded-full shrink-0 ${badgeColor}`} />
            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[10px] shrink-0">
              {stepTag}
            </span>
            <span className="font-semibold text-slate-100 truncate">{title}</span>
            {skipped && (
              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 text-[10px]">
                已跳过
              </span>
            )}
            {!skipped && isReady && (
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] flex items-center gap-0.5">
                <CheckCircle2 className="w-3 h-3" />
                输出已存在
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] text-slate-400 truncate shrink-0 max-w-[40%]">
            {summaryRight}
          </span>
        </button>

        {isOpen && (
          <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-800/80 space-y-3">
            {children}
          </div>
        )}
      </div>
    );
  };

  // 渲染命令预览条
  const renderCmdPreview = (specs: CommandSpec[]) => (
    <div className="rounded-lg bg-slate-950/90 border border-slate-800 px-2.5 py-2 font-mono text-[10.5px] text-slate-300 space-y-1">
      <div className="flex items-center justify-between text-[10px] text-slate-500">
        <span className="flex items-center gap-1">
          <Terminal className="w-3 h-3 text-sky-400" />
          实时命令预览
        </span>
        <button
          type="button"
          onClick={() => {
            const txt = specs.map(formatCmdPreview).join("\n");
            navigator.clipboard?.writeText(txt);
            onLog("system", "已复制命令行到剪贴板");
          }}
          className="hover:text-sky-300 flex items-center gap-1 transition"
        >
          <Copy className="w-3 h-3" />
          复制
        </button>
      </div>
      {specs.map((s, idx) => (
        <div key={idx} className="text-sky-200/90 break-all leading-relaxed">
          $ {formatCmdPreview(s)}
        </div>
      ))}
    </div>
  );

  // 渲染 EM/NVT/NPT/MD 通用两阶段卡片内容
  const renderSimulationStageBody = (opts: {
    stageName: string;
    mdpKind: "em" | "nvt" | "npt" | "md";
    accentBtnClass: string;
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
      <>
        {/* 第一部分：grompp 输入与输出 */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-sky-300">
              A. 预处理打包 (gmx grompp)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleGenerateMdp(opts.mdpKind, opts.mdp)}
                className="px-2 py-1 rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-[11px] flex items-center gap-1 transition"
              >
                <Sparkles className="w-3 h-3" />
                生成默认 {opts.mdpKind}.mdp
              </button>
              <button
                type="button"
                onClick={() => handleOpenMdpEditor(opts.mdp, opts.mdpKind)}
                className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] flex items-center gap-1 transition"
              >
                <Edit3 className="w-3 h-3 text-amber-400" />
                查看 / 编辑 MDP
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <FilePathInput
              label="参数文件 (.mdp)"
              flagHint="-f"
              value={opts.mdp}
              onChange={opts.setMdp}
              filterName="MDP File"
              extensions={["mdp"]}
              workDir={workDir}
              existingFiles={overview?.mdp_files}
            />
            <FilePathInput
              label="输入结构 (.gro / .pdb)"
              flagHint="-c"
              value={opts.inGro}
              onChange={opts.setInGro}
              filterName="Structure File"
              extensions={["gro", "pdb"]}
              workDir={workDir}
              existingFiles={overview?.gro_files}
            />
            <FilePathInput
              label="拓扑文件 (.top)"
              flagHint="-p"
              value={opts.top}
              onChange={opts.setTop}
              filterName="Topology File"
              extensions={["top"]}
              workDir={workDir}
              existingFiles={overview?.top_files}
            />
            <FilePathInput
              label="输出二进制运行文件 (.tpr)"
              flagHint="-o"
              value={opts.tpr}
              onChange={opts.setTpr}
              filterName="TPR File"
              extensions={["tpr"]}
              workDir={workDir}
            />
            {opts.setRefGro && (
              <FilePathInput
                label="位置约束参考结构 (可选)"
                flagHint="-r"
                value={opts.refGro ?? ""}
                onChange={opts.setRefGro}
                placeholder="留空则不传 -r"
                filterName="Structure File"
                extensions={["gro", "pdb"]}
                workDir={workDir}
                existingFiles={overview?.gro_files}
              />
            )}
            {opts.setInCpt && (
              <FilePathInput
                label="上阶段检查点文件 (可选)"
                flagHint="-t"
                value={opts.inCpt ?? ""}
                onChange={opts.setInCpt}
                placeholder="留空则不传 -t"
                filterName="Checkpoint File"
                extensions={["cpt"]}
                workDir={workDir}
              />
            )}
          </div>
        </div>

        {/* 第二部分：mdrun 执行与输出控制 */}
        <div className="space-y-2 pt-2 border-t border-slate-800/70">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-[11px] font-semibold text-emerald-300">
              B. 引擎计算 (gmx mdrun)
            </span>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={opts.restartCpt}
                onChange={(e) => opts.setRestartCpt(e.target.checked)}
                className="accent-sky-500"
              />
              <span>断点续跑 (附加 -cpi {opts.prefix}.cpt)</span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 items-end">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <code className="px-1 rounded bg-slate-800 text-sky-300 text-[10px]">
                  -deffnm
                </code>
                输出文件前缀
              </span>
              <input
                type="text"
                value={opts.prefix}
                onChange={(e) => opts.setPrefix(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-[11px] text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </label>

            <div className="md:col-span-2 rounded-lg bg-slate-950/60 border border-slate-800/80 px-2.5 py-1.5 text-[11px] font-mono text-slate-400 flex flex-wrap gap-x-3 gap-y-1">
              <span>
                输出结构:{" "}
                <strong className="text-slate-200">{opts.prefix}.gro</strong>
              </span>
              <span>
                能量: <strong className="text-slate-200">{opts.prefix}.edr</strong>
              </span>
              <span>
                日志: <strong className="text-slate-200">{opts.prefix}.log</strong>
              </span>
              {opts.mdpKind !== "em" && (
                <span>
                  轨迹:{" "}
                  <strong className="text-slate-200">{opts.prefix}.xtc</strong>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* 命令预览 */}
        {renderCmdPreview(opts.specs)}

        {/* 操作按钮组 */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() =>
              executeWithAudit(`${opts.stageName} grompp`, [gromppSpec])
            }
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium flex items-center gap-1.5 transition"
          >
            <FileCode className="w-3.5 h-3.5 text-sky-400" />
            1. 仅运行 grompp
          </button>
          <button
            type="button"
            onClick={() =>
              executeWithAudit(`${opts.stageName} mdrun`, [mdrunSpec])
            }
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium flex items-center gap-1.5 transition"
          >
            <Play className="w-3.5 h-3.5 text-emerald-400" />
            2. 仅运行 mdrun
          </button>
          <button
            type="button"
            onClick={() => executeWithAudit(opts.stageName, opts.specs)}
            className={`ml-auto px-4 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition ${opts.accentBtnClass}`}
          >
            <Zap className="w-3.5 h-3.5" />
            连续运行 {opts.stageName} (grompp → mdrun)
          </button>
        </div>
      </>
    );
  };

  return (
    <div className="space-y-4 text-xs">
      {/* ── 顶部 8 阶段交互式状态导航栏 ──────────────────────────────────── */}
      <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-900/80 space-y-2.5">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2 text-slate-200 font-semibold">
            <Layers className="w-4 h-4 text-sky-400" />
            <span>
              {lang === "zh"
                ? "GROMACS 全流程工作台（点击阶段快速定位与展开）"
                : "GROMACS Full MD Workbench (Click stage to jump)"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={syncChainFilenames}
              title="按当前跳过设置自动把上一步输出文件同步到下一步输入"
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] flex items-center gap-1 transition"
            >
              <RefreshCw className="w-3 h-3 text-sky-400" />
              联动同步文件名
            </button>
            <span
              className={`px-2 py-1 rounded-lg text-[11px] font-mono border ${
                maxwarn === 0
                  ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                  : "bg-amber-500/15 border-amber-500/30 text-amber-300"
              }`}
            >
              -maxwarn {maxwarn} {maxwarn === 0 ? "🛡️ 严格模式" : "⚠️ 审计模式"}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 text-[11px] font-mono">
          {stageMeta.map((st, i) => {
            const ready = !st.skipped && hasFile(st.checkFile);
            return (
              <React.Fragment key={st.key}>
                <button
                  type="button"
                  onClick={() => jumpToStage(st.key)}
                  className={`px-2.5 py-1.5 rounded-lg border transition flex items-center gap-1.5 ${
                    st.skipped
                      ? "bg-slate-950/40 border-slate-800/60 text-slate-500 line-through"
                      : ready
                      ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/20"
                      : expandedStages[st.key] && subTab === "workflow"
                      ? "bg-sky-500/15 border-sky-500/50 text-sky-200"
                      : "bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-600"
                  }`}
                >
                  {ready && (
                    <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                  )}
                  <span>{st.short}</span>
                </button>
                {i < stageMeta.length - 1 && (
                  <ChevronRight className="w-3 h-3 text-slate-600 shrink-0" />
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* ── 子视图切换标签栏 ─────────────────────────────────────────────── */}
      <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-800 pb-2">
        <div className="flex items-center gap-1 flex-wrap">
          {(
            [
              {
                id: "workflow",
                label: lang === "zh" ? "标准 MD 12 步实操" : "MD 12-Step Pipeline",
                icon: Activity,
              },
              {
                id: "global",
                label: lang === "zh" ? "全局力场与硬件引擎" : "Global & Engine",
                icon: Sliders,
              },
              {
                id: "evap",
                label: lang === "zh" ? "SA 溶剂蒸发成膜" : "SA Evaporation",
                icon: Droplets,
              },
              {
                id: "anneal",
                label: lang === "zh" ? "升降温退火模拟" : "Annealing",
                icon: Flame,
              },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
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

        {subTab === "workflow" && (
          <div className="flex items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => setAllExpanded(true)}
              className="px-2 py-1 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-300 transition"
            >
              全部展开
            </button>
            <button
              type="button"
              onClick={() => setAllExpanded(false)}
              className="px-2 py-1 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-300 transition"
            >
              全部折叠
            </button>
          </div>
        )}
      </div>

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* TAB 1: 标准 MD 12 步实操工作台（每一步都是真实可编辑文件 I/O）       */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {subTab === "workflow" && (
        <div className="space-y-3">
          {/* 快捷流程开关条 */}
          <div className="p-3 rounded-xl border border-slate-800 bg-slate-900/60 space-y-2.5">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-slate-200">
              <label className="flex items-center gap-1.5 cursor-pointer font-medium text-sky-300">
                <input
                  type="checkbox"
                  checked={useExistingTop}
                  onChange={(e) => setUseExistingTop(e.target.checked)}
                  className="accent-sky-500"
                />
                <span>复用已有 .gro + .top（跳过 Step 1 pdb2gmx）</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
                <input
                  type="checkbox"
                  checked={skipEditconf}
                  onChange={(e) => setSkipEditconf(e.target.checked)}
                  className="accent-sky-500"
                />
                <span>跳过 Step 2 editconf</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
                <input
                  type="checkbox"
                  checked={skipSolvate}
                  onChange={(e) => setSkipSolvate(e.target.checked)}
                  className="accent-sky-500"
                />
                <span>跳过 Step 3 solvate</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
                <input
                  type="checkbox"
                  checked={skipGenion}
                  onChange={(e) => setSkipGenion(e.target.checked)}
                  className="accent-sky-500"
                />
                <span>跳过 Step 4 genion</span>
              </label>
            </div>

            {useExistingTop && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
                <FilePathInput
                  label="已有初始结构文件 (.gro)"
                  value={existingGro}
                  onChange={setExistingGro}
                  filterName="GRO File"
                  extensions={["gro"]}
                  workDir={workDir}
                  existingFiles={overview?.gro_files}
                />
                <FilePathInput
                  label="已有拓扑文件 (.top)"
                  value={existingTop}
                  onChange={setExistingTop}
                  filterName="Topology File"
                  extensions={["top"]}
                  workDir={workDir}
                  existingFiles={overview?.top_files}
                />
              </div>
            )}
          </div>

          {/* ── 阶段 A: 结构准备 (Step 1 – 4) ── */}
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-1 pt-1">
            阶段 A · 体系构建与结构准备 (Step 1 – 4)
          </div>

          {/* Step 1: pdb2gmx */}
          {renderStageCard(
            "pdb2gmx",
            "bg-cyan-400",
            "Step 1",
            "拓扑与氢原子生成 (gmx pdb2gmx)",
            `${s1InPdb} → ${s1OutGro} + ${s1OutTop}`,
            useExistingTop,
            s1OutGro,
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <FilePathInput
                  label="输入原始结构 (.pdb)"
                  flagHint="-f"
                  value={s1InPdb}
                  onChange={setS1InPdb}
                  filterName="PDB File"
                  extensions={["pdb"]}
                  workDir={workDir}
                />
                <FilePathInput
                  label="输出结构 (.gro)"
                  flagHint="-o"
                  value={s1OutGro}
                  onChange={setS1OutGro}
                  filterName="GRO File"
                  extensions={["gro"]}
                  workDir={workDir}
                  existingFiles={overview?.gro_files}
                />
                <FilePathInput
                  label="输出拓扑 (.top)"
                  flagHint="-p"
                  value={s1OutTop}
                  onChange={setS1OutTop}
                  filterName="Topology File"
                  extensions={["top"]}
                  workDir={workDir}
                  existingFiles={overview?.top_files}
                />
                <FilePathInput
                  label="输出位置约束 (.itp)"
                  flagHint="-i"
                  value={s1OutPosre}
                  onChange={setS1OutPosre}
                  filterName="ITP File"
                  extensions={["itp"]}
                  workDir={workDir}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">力场 (-ff)</span>
                  <select
                    value={forceField}
                    onChange={(e) => setForceField(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
                  >
                    <option value="amber99sb-ildn">amber99sb-ildn</option>
                    <option value="amber14sb">amber14sb</option>
                    <option value="charmm36-jul2022">charmm36-jul2022</option>
                    <option value="oplsaa">oplsaa</option>
                    <option value="gromos54a7">gromos54a7</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">水模型 (-water)</span>
                  <select
                    value={waterModel}
                    onChange={(e) => setWaterModel(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
                  >
                    <option value="tip3p">tip3p</option>
                    <option value="spce">spce</option>
                    <option value="spc">spc</option>
                    <option value="tip4p">tip4p</option>
                    <option value="none">none</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-950 border border-slate-700 cursor-pointer text-slate-200">
                  <input
                    type="checkbox"
                    checked={s1IgnH}
                    onChange={(e) => setS1IgnH(e.target.checked)}
                    className="accent-sky-500"
                  />
                  <span>忽略原氢原子 (-ignh)</span>
                </label>
              </div>

              {renderCmdPreview([buildStep1Spec()])}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={useExistingTop}
                  onClick={() =>
                    executeWithAudit("Step 1: pdb2gmx", [buildStep1Spec()])
                  }
                  className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold flex items-center gap-1.5 disabled:opacity-40 transition"
                >
                  <Play className="w-3.5 h-3.5" />
                  运行 Step 1 (pdb2gmx)
                </button>
              </div>
            </>
          )}

          {/* Step 2: editconf */}
          {renderStageCard(
            "editconf",
            "bg-teal-400",
            "Step 2",
            "构建模拟盒子 (gmx editconf)",
            `${s2InGro} → ${s2OutGro} (${s2BoxType})`,
            skipEditconf,
            s2OutGro,
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <FilePathInput
                  label="输入结构 (.gro)"
                  flagHint="-f"
                  value={s2InGro}
                  onChange={setS2InGro}
                  filterName="GRO File"
                  extensions={["gro", "pdb"]}
                  workDir={workDir}
                  existingFiles={overview?.gro_files}
                />
                <FilePathInput
                  label="输出盒子结构 (.gro)"
                  flagHint="-o"
                  value={s2OutGro}
                  onChange={setS2OutGro}
                  filterName="GRO File"
                  extensions={["gro"]}
                  workDir={workDir}
                  existingFiles={overview?.gro_files}
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-end">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">盒子类型 (-bt)</span>
                  <select
                    value={s2BoxType}
                    onChange={(e) => setS2BoxType(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
                  >
                    <option value="cubic">cubic (正方体)</option>
                    <option value="triclinic">triclinic (三斜)</option>
                    <option value="dodecahedron">dodecahedron (十二面体)</option>
                    <option value="octahedron">octahedron (八面体)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">尺寸定义方式</span>
                  <select
                    value={s2BoxMode}
                    onChange={(e) =>
                      setS2BoxMode(e.target.value as "margin" | "explicit")
                    }
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
                  >
                    <option value="margin">按边界距离 (-d)</option>
                    <option value="explicit">按显式长宽高 (-box)</option>
                  </select>
                </label>

                {s2BoxMode === "margin" ? (
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">
                      边界距离 -d (nm)
                    </span>
                    <input
                      type="number"
                      step={0.1}
                      value={s2Margin}
                      onChange={(e) => setS2Margin(Number(e.target.value))}
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
                    />
                  </label>
                ) : (
                  <div className="space-y-1 col-span-2 sm:col-span-1">
                    <span className="text-[11px] text-slate-400">
                      Box X / Y / Z (nm)
                    </span>
                    <div className="grid grid-cols-3 gap-1">
                      <input
                        type="number"
                        step={0.5}
                        value={s2BoxX}
                        onChange={(e) => setS2BoxX(Number(e.target.value))}
                        className="rounded bg-slate-950 border border-slate-700 px-1.5 py-1.5 font-mono text-slate-100"
                      />
                      <input
                        type="number"
                        step={0.5}
                        value={s2BoxY}
                        onChange={(e) => setS2BoxY(Number(e.target.value))}
                        className="rounded bg-slate-950 border border-slate-700 px-1.5 py-1.5 font-mono text-slate-100"
                      />
                      <input
                        type="number"
                        step={0.5}
                        value={s2BoxZ}
                        onChange={(e) => setS2BoxZ(Number(e.target.value))}
                        className="rounded bg-slate-950 border border-slate-700 px-1.5 py-1.5 font-mono text-slate-100"
                      />
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-3 pb-1.5">
                  <label className="flex items-center gap-1.5 cursor-pointer text-slate-200">
                    <input
                      type="checkbox"
                      checked={s2Center}
                      onChange={(e) => setS2Center(e.target.checked)}
                      className="accent-sky-500"
                    />
                    <span>居中 (-c)</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer text-slate-200">
                    <input
                      type="checkbox"
                      checked={s2Princ}
                      onChange={(e) => setS2Princ(e.target.checked)}
                      className="accent-sky-500"
                    />
                    <span>主轴 (-princ)</span>
                  </label>
                </div>
              </div>

              {renderCmdPreview([buildStep2Spec()])}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={skipEditconf}
                  onClick={() =>
                    executeWithAudit("Step 2: editconf", [buildStep2Spec()])
                  }
                  className="px-4 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold flex items-center gap-1.5 disabled:opacity-40 transition"
                >
                  <Play className="w-3.5 h-3.5" />
                  运行 Step 2 (editconf)
                </button>
              </div>
            </>
          )}

          {/* Step 3: solvate */}
          {renderStageCard(
            "solvate",
            "bg-blue-400",
            "Step 3",
            "溶剂填充 (gmx solvate)",
            `${s3InGro} → ${s3OutGro}`,
            skipSolvate,
            s3OutGro,
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <FilePathInput
                  label="输入溶质盒子 (.gro)"
                  flagHint="-cp"
                  value={s3InGro}
                  onChange={setS3InGro}
                  filterName="GRO File"
                  extensions={["gro"]}
                  workDir={workDir}
                  existingFiles={overview?.gro_files}
                />
                <FilePathInput
                  label="溶剂构象库 (-cs)"
                  flagHint="-cs"
                  value={s3SolventCs}
                  onChange={setS3SolventCs}
                  filterName="GRO File"
                  extensions={["gro"]}
                  workDir={workDir}
                />
                <FilePathInput
                  label="输出溶剂化结构 (.gro)"
                  flagHint="-o"
                  value={s3OutGro}
                  onChange={setS3OutGro}
                  filterName="GRO File"
                  extensions={["gro"]}
                  workDir={workDir}
                  existingFiles={overview?.gro_files}
                />
                <FilePathInput
                  label="同步更新拓扑 (.top)"
                  flagHint="-p"
                  value={s3Top}
                  onChange={setS3Top}
                  filterName="Topology File"
                  extensions={["top"]}
                  workDir={workDir}
                  existingFiles={overview?.top_files}
                />
              </div>

              {renderCmdPreview([buildStep3Spec()])}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={skipSolvate}
                  onClick={() =>
                    executeWithAudit("Step 3: solvate", [buildStep3Spec()])
                  }
                  className="px-4 py-1.5 rounded-lg bg-blue-500 hover:bg-blue-400 text-slate-950 font-semibold flex items-center gap-1.5 disabled:opacity-40 transition"
                >
                  <Play className="w-3.5 h-3.5" />
                  运行 Step 3 (solvate)
                </button>
              </div>
            </>
          )}

          {/* Step 4: genion */}
          {renderStageCard(
            "genion",
            "bg-violet-400",
            "Step 4",
            "离子中和与盐浓度配置 (grompp + genion)",
            `${s4InGro} → ${s4OutGro} (${s4Pname}/${s4Nname} ${s4Conc}M)`,
            skipGenion,
            s4OutGro,
            <>
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => handleGenerateMdp("ions", s4Mdp)}
                  className="px-2 py-1 rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-[11px] flex items-center gap-1 transition"
                >
                  <Sparkles className="w-3 h-3" />
                  生成默认 ions.mdp
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenMdpEditor(s4Mdp, "ions")}
                  className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] flex items-center gap-1 transition"
                >
                  <Edit3 className="w-3 h-3 text-amber-400" />
                  编辑 MDP
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <FilePathInput
                  label="离子参数文件 (.mdp)"
                  flagHint="-f"
                  value={s4Mdp}
                  onChange={setS4Mdp}
                  filterName="MDP File"
                  extensions={["mdp"]}
                  workDir={workDir}
                  existingFiles={overview?.mdp_files}
                />
                <FilePathInput
                  label="输入溶剂化结构 (.gro)"
                  flagHint="-c"
                  value={s4InGro}
                  onChange={setS4InGro}
                  filterName="GRO File"
                  extensions={["gro"]}
                  workDir={workDir}
                  existingFiles={overview?.gro_files}
                />
                <FilePathInput
                  label="拓扑文件 (.top)"
                  flagHint="-p"
                  value={s4Top}
                  onChange={setS4Top}
                  filterName="Topology File"
                  extensions={["top"]}
                  workDir={workDir}
                  existingFiles={overview?.top_files}
                />
                <FilePathInput
                  label="输出加离子后结构 (.gro)"
                  flagHint="-o"
                  value={s4OutGro}
                  onChange={setS4OutGro}
                  filterName="GRO File"
                  extensions={["gro"]}
                  workDir={workDir}
                  existingFiles={overview?.gro_files}
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-end">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">临时 TPR</span>
                  <input
                    value={s4TmpTpr}
                    onChange={(e) => setS4TmpTpr(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2 py-1.5 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">阳离子 (-pname)</span>
                  <input
                    value={s4Pname}
                    onChange={(e) => setS4Pname(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2 py-1.5 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">阴离子 (-nname)</span>
                  <input
                    value={s4Nname}
                    onChange={(e) => setS4Nname(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2 py-1.5 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">盐浓度 (M)</span>
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    value={s4Conc}
                    onChange={(e) => setS4Conc(Number(e.target.value))}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2 py-1.5 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">替换组 (stdin)</span>
                  <input
                    value={s4ReplaceGroup}
                    onChange={(e) => setS4ReplaceGroup(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2 py-1.5 font-mono text-slate-100"
                  />
                </label>
              </div>

              <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={s4Neutral}
                  onChange={(e) => setS4Neutral(e.target.checked)}
                  className="accent-sky-500"
                />
                <span>自动中和净电荷 (-neutral)</span>
              </label>

              {renderCmdPreview(buildStep4Specs())}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={skipGenion}
                  onClick={() =>
                    executeWithAudit("Step 4: genion", buildStep4Specs())
                  }
                  className="px-4 py-1.5 rounded-lg bg-violet-500 hover:bg-violet-400 text-slate-950 font-semibold flex items-center gap-1.5 disabled:opacity-40 transition"
                >
                  <Play className="w-3.5 h-3.5" />
                  运行 Step 4 (grompp + genion)
                </button>
              </div>
            </>
          )}

          {/* ── 阶段 B: 最小化、平衡与生产模拟 (Step 5 – 12) ── */}
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-1 pt-2">
            阶段 B · 能量最小化、平衡与生产动力学 (Step 5 – 12)
          </div>

          {/* Step 5 & 6: EM */}
          {renderStageCard(
            "em",
            "bg-amber-400",
            "Step 5–6",
            "能量最小化 (Energy Minimization)",
            `${emInGro} + ${emMdp} → ${emPrefix}.gro`,
            false,
            `${emPrefix}.gro`,
            renderSimulationStageBody({
              stageName: "EM 能量最小化",
              mdpKind: "em",
              accentBtnClass: "bg-amber-500 hover:bg-amber-400 text-slate-950",
              mdp: emMdp,
              setMdp: setEmMdp,
              inGro: emInGro,
              setInGro: setEmInGro,
              top: emTop,
              setTop: setEmTop,
              tpr: emTpr,
              setTpr: setEmTpr,
              prefix: emPrefix,
              setPrefix: setEmPrefix,
              restartCpt: emRestartCpt,
              setRestartCpt: setEmRestartCpt,
              specs: buildEmSpecs(),
            })
          )}

          {/* Step 7 & 8: NVT */}
          {renderStageCard(
            "nvt",
            "bg-sky-400",
            "Step 7–8",
            "NVT 恒温平衡 (NVT Equilibration)",
            `${nvtInGro} + ${nvtMdp} → ${nvtPrefix}.gro (${tempK} K)`,
            false,
            `${nvtPrefix}.gro`,
            renderSimulationStageBody({
              stageName: "NVT 恒温平衡",
              mdpKind: "nvt",
              accentBtnClass: "bg-sky-500 hover:bg-sky-400 text-slate-950",
              mdp: nvtMdp,
              setMdp: setNvtMdp,
              inGro: nvtInGro,
              setInGro: setNvtInGro,
              refGro: nvtRefGro,
              setRefGro: setNvtRefGro,
              top: nvtTop,
              setTop: setNvtTop,
              tpr: nvtTpr,
              setTpr: setNvtTpr,
              prefix: nvtPrefix,
              setPrefix: setNvtPrefix,
              restartCpt: nvtRestartCpt,
              setRestartCpt: setNvtRestartCpt,
              specs: buildNvtSpecs(),
            })
          )}

          {/* Step 9 & 10: NPT */}
          {renderStageCard(
            "npt",
            "bg-indigo-400",
            "Step 9–10",
            "NPT 恒压平衡 (NPT Equilibration)",
            `${nptInGro} + ${nptMdp} → ${nptPrefix}.gro (${pressBar} bar)`,
            false,
            `${nptPrefix}.gro`,
            renderSimulationStageBody({
              stageName: "NPT 恒压平衡",
              mdpKind: "npt",
              accentBtnClass: "bg-indigo-500 hover:bg-indigo-400 text-slate-950",
              mdp: nptMdp,
              setMdp: setNptMdp,
              inGro: nptInGro,
              setInGro: setNptInGro,
              refGro: nptRefGro,
              setRefGro: setNptRefGro,
              inCpt: nptInCpt,
              setInCpt: setNptInCpt,
              top: nptTop,
              setTop: setNptTop,
              tpr: nptTpr,
              setTpr: setNptTpr,
              prefix: nptPrefix,
              setPrefix: setNptPrefix,
              restartCpt: nptRestartCpt,
              setRestartCpt: setNptRestartCpt,
              specs: buildNptSpecs(),
            })
          )}

          {/* Step 11 & 12: Production MD */}
          {renderStageCard(
            "md",
            "bg-emerald-400",
            "Step 11–12",
            "生产模拟 (Production MD)",
            `${mdInGro} + ${mdMdp} → ${mdPrefix}.xtc (${((nsteps * dtPs) / 1000).toFixed(1)} ns)`,
            false,
            `${mdPrefix}.gro`,
            renderSimulationStageBody({
              stageName: "Production MD",
              mdpKind: "md",
              accentBtnClass: "bg-emerald-500 hover:bg-emerald-400 text-slate-950",
              mdp: mdMdp,
              setMdp: setMdMdp,
              inGro: mdInGro,
              setInGro: setMdInGro,
              inCpt: mdInCpt,
              setInCpt: setMdInCpt,
              top: mdTop,
              setTop: setMdTop,
              tpr: mdTpr,
              setTpr: setMdTpr,
              prefix: mdPrefix,
              setPrefix: setMdPrefix,
              restartCpt: mdRestartCpt,
              setRestartCpt: setMdRestartCpt,
              specs: buildMdSpecs(),
            })
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* TAB 2: 全局物理参数与计算引擎配置                                    */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {subTab === "global" && (
        <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/60 space-y-4">
          <div className="font-semibold text-slate-100">
            {lang === "zh"
              ? "全局热力学参数、GROMACS 路径与并行硬件引擎"
              : "Global Thermodynamic & Compute Engine Params"}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <FilePathInput
              label="GROMACS 可执行文件路径 (gmx / gmx.exe)"
              value={gmxBin}
              onChange={setGmxBin}
              placeholder="gmx 或 D:/YDW/GROMACS-Studio/gromacs/.../gmx.exe"
              filterName="Executable"
              extensions={["exe"]}
              workDir={workDir}
            />
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">
                安全 -maxwarn 阈值（默认 0，超限需写审计理由）
              </span>
              <input
                type="number"
                min={0}
                max={10}
                value={maxwarn}
                onChange={(e) => setMaxwarn(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-amber-300"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">目标温度 (K)</span>
              <input
                type="number"
                value={tempK}
                onChange={(e) => setTempK(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">目标压力 (bar)</span>
              <input
                type="number"
                value={pressBar}
                onChange={(e) => setPressBar(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">积分步长 dt (ps)</span>
              <input
                type="number"
                step={0.001}
                value={dtPs}
                onChange={(e) => setDtPs(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">
                生产步数 ({((nsteps * dtPs) / 1000).toFixed(2)} ns)
              </span>
              <input
                type="number"
                value={nsteps}
                onChange={(e) => setNsteps(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-800/80">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">
                thread-MPI 进程数 (-ntmpi)
              </span>
              <input
                type="number"
                min={1}
                value={ntmpi}
                onChange={(e) => setNtmpi(Math.max(1, Number(e.target.value)))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">
                OpenMP 线程数 (-ntomp)
              </span>
              <input
                type="number"
                min={1}
                value={ntomp}
                onChange={(e) => setNtomp(Math.max(1, Number(e.target.value)))}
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
                <span className="text-emerald-300 font-medium">
                  GPU 加速 (-nb/-pme gpu)
                </span>
              </label>
            </div>

            <div className="flex flex-col justify-end">
              <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-950 border border-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!useGpu}
                  checked={gpuUpdate}
                  onChange={(e) => setGpuUpdate(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span className="text-slate-200 font-medium">
                  GPU 积分 (-update gpu)
                </span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* TAB 3: SA 溶剂蒸发成膜循环                                          */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {subTab === "evap" && (
        <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/60 space-y-3.5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <div className="font-semibold text-slate-100 flex items-center gap-2">
                <Droplets className="w-4 h-4 text-sky-400" />
                <span>SA 溶剂/添加剂退火蒸发成膜循环</span>
              </div>
              <div className="text-[11px] text-slate-400">
                内置防覆盖保护（自动禁止原地覆盖并生成 .bak），支持删除溶剂后立即接续 grompp + mdrun 平衡
              </div>
            </div>
            <span className="px-2.5 py-1 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-mono text-xs">
              Next Loop #{overview?.next_sa_loop ?? saCurrentLoop} / {saTotalLoops}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <FilePathInput
              label="当前输入结构 (.gro)"
              value={saInGro}
              onChange={setSaInGro}
              filterName="GRO File"
              extensions={["gro"]}
              workDir={workDir}
              existingFiles={overview?.gro_files}
            />
            <FilePathInput
              label="当前输入拓扑 (.top)"
              value={saInTop}
              onChange={setSaInTop}
              filterName="Topology File"
              extensions={["top"]}
              workDir={workDir}
              existingFiles={overview?.top_files}
            />
            <FilePathInput
              label="蒸发平衡用 MDP (.mdp)"
              value={saMdp}
              onChange={setSaMdp}
              filterName="MDP File"
              extensions={["mdp"]}
              workDir={workDir}
              existingFiles={overview?.mdp_files}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">溶剂残基名</span>
              <input
                value={saResname}
                onChange={(e) => setSaResname(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">单轮删除分子数</span>
              <input
                type="number"
                value={saDeleteCount}
                onChange={(e) => setSaDeleteCount(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">目标总轮数</span>
              <input
                type="number"
                value={saTotalLoops}
                onChange={(e) => setSaTotalLoops(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">空间删除策略</span>
              <select
                value={saStrategy}
                onChange={(e) =>
                  setSaStrategy(e.target.value as SolventDeleteStrategy)
                }
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
              >
                <option value="z_top">z_top · 真实空间 Z 最高（表面蒸发）</option>
                <option value="z_bottom">z_bottom · 真实空间 Z 最低</option>
                <option value="bottom">bottom · GRO 文件末尾</option>
                <option value="top">top · GRO 文件首部</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => handleSaSingleEvaporate(false)}
              className="flex-1 py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold flex items-center justify-center gap-1.5 transition"
            >
              <Droplets className="w-3.5 h-3.5 text-sky-400" />
              仅执行单轮溶剂删除与拓扑同步
            </button>
            <button
              type="button"
              onClick={() => handleSaSingleEvaporate(true)}
              className="flex-1 py-2 px-3 rounded-lg bg-rose-500 hover:bg-rose-400 text-slate-950 font-semibold flex items-center justify-center gap-1.5 transition"
            >
              <Flame className="w-3.5 h-3.5" />
              执行单轮 SA 闭环（删溶剂 → grompp → mdrun）
            </button>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* TAB 4: 升降温退火模拟                                               */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {subTab === "anneal" && (
        <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/60 space-y-3.5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3 flex-wrap gap-2">
            <div>
              <div className="font-semibold text-slate-100 flex items-center gap-2">
                <Flame className="w-4 h-4 text-amber-400" />
                <span>升降温退火模拟 (Annealing Curve & Execution)</span>
              </div>
              <div className="text-[11px] text-slate-400">
                配置输入结构、编辑温度曲线，一键写入 anneal.mdp 并运行 grompp + mdrun
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() =>
                  setAnnealPoints([
                    { timePs: 0, tempK: 300 },
                    { timePs: 500, tempK: 450 },
                    { timePs: 1000, tempK: 300 },
                  ])
                }
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px]"
              >
                重置预设 (300-450-300K)
              </button>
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
                className="px-2.5 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 text-[11px] flex items-center gap-1"
              >
                <Plus className="w-3 h-3" />
                添加控制点
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <FilePathInput
              label="输入结构 (.gro)"
              flagHint="-c"
              value={annealInGro}
              onChange={setAnnealInGro}
              filterName="GRO File"
              extensions={["gro"]}
              workDir={workDir}
              existingFiles={overview?.gro_files}
            />
            <FilePathInput
              label="拓扑文件 (.top)"
              flagHint="-p"
              value={annealTop}
              onChange={setAnnealTop}
              filterName="Topology File"
              extensions={["top"]}
              workDir={workDir}
              existingFiles={overview?.top_files}
            />
            <FilePathInput
              label="退火参数文件 (.mdp)"
              flagHint="-f"
              value={annealMdpFile}
              onChange={setAnnealMdpFile}
              filterName="MDP File"
              extensions={["mdp"]}
              workDir={workDir}
              existingFiles={overview?.mdp_files}
            />
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">输出 TPR (-o)</span>
                <input
                  value={annealTpr}
                  onChange={(e) => setAnnealTpr(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">输出前缀 (-deffnm)</span>
                <input
                  value={annealPrefix}
                  onChange={(e) => setAnnealPrefix(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
                />
              </label>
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
                            prev.map((p, i) =>
                              i === idx ? { ...p, timePs: val } : p
                            )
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
                            prev.map((p, i) =>
                              i === idx ? { ...p, tempK: val } : p
                            )
                          );
                        }}
                        className="w-24 rounded bg-slate-950 border border-slate-800 px-2 py-0.5 text-amber-300"
                      />
                    </td>
                    <td className="py-1.5 px-3 text-right">
                      {annealPoints.length > 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            setAnnealPoints((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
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

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => handleGenerateMdp("anneal", annealMdpFile)}
              className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              生成并写入 {annealMdpFile}
            </button>
            <button
              type="button"
              onClick={() =>
                executeWithAudit("退火模拟 (grompp + mdrun)", [
                  {
                    program: gmxBin,
                    args: [
                      "grompp",
                      "-f",
                      annealMdpFile,
                      "-c",
                      annealInGro,
                      "-p",
                      annealTop,
                      "-o",
                      annealTpr,
                      "-maxwarn",
                      String(maxwarn),
                    ],
                    stdin: null,
                    description: "grompp (anneal)",
                  },
                  {
                    program: gmxBin,
                    args: [
                      "mdrun",
                      "-v",
                      "-s",
                      annealTpr,
                      "-deffnm",
                      annealPrefix,
                      ...mdrunHardwareArgs(false),
                    ],
                    stdin: null,
                    description: "mdrun (anneal)",
                  },
                ])
              }
              className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              运行退火模拟 (grompp → mdrun)
            </button>
          </div>

          {annealMdpText && (
            <pre className="p-3 rounded-lg bg-slate-950 border border-slate-800 font-mono text-[11px] text-amber-200 overflow-x-auto max-h-48">
              {annealMdpText}
            </pre>
          )}
        </div>
      )}

      {/* ── 底部全局流水线执行栏 ──────────────────────────────────────────── */}
      <div className="flex items-center justify-between flex-wrap gap-2 p-3.5 rounded-xl border border-slate-800 bg-slate-900/90 shadow-lg">
        <button
          type="button"
          onClick={handleFullDryRun}
          className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium flex items-center gap-1.5 transition"
        >
          <Terminal className="w-3.5 h-3.5 text-sky-400" />
          <span>
            {lang === "zh"
              ? "Dry-Run 预览全部未跳过步骤命令"
              : "Dry-Run Full Pipeline"}
          </span>
        </button>

        <button
          type="button"
          onClick={handleFullRun}
          className="px-6 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold flex items-center gap-2 text-sm transition shadow-md"
        >
          <Play className="w-4 h-4 fill-current" />
          <span>
            {lang === "zh"
              ? "一键执行完整 MD 流水线"
              : "Run Full Pipeline"}
          </span>
        </button>
      </div>

      {/* ── 在线 MDP 编辑器弹窗 ──────────────────────────────────────────── */}
      {mdpEditorOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-slate-100">
                <FileCode className="w-4 h-4 text-sky-400" />
                <span>MDP 参数编辑器 · {mdpEditorFile}</span>
              </div>
              <button
                type="button"
                onClick={() => setMdpEditorOpen(false)}
                className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              value={mdpEditorContent}
              onChange={(e) => setMdpEditorContent(e.target.value)}
              spellCheck={false}
              className="flex-1 min-h-[340px] w-full bg-slate-950 p-3.5 font-mono text-xs text-emerald-200 focus:outline-none resize-none leading-relaxed"
            />
            <div className="px-4 py-3 border-t border-slate-800 flex items-center justify-between">
              <span className="text-[11px] font-mono text-slate-400 truncate">
                目标路径: {joinPath(workDir, mdpEditorFile)}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMdpEditorOpen(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSaveMdpEditor}
                  className="px-4 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  保存到工作目录
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

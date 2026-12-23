import { invoke } from "@tauri-apps/api/core";
import type {
  AiCliBridgeInfo,
  CommandSpec,
  ExecutionTarget,
  GroPreview,
  MdPipelineConfig,
  MdTelemetrySnapshot,
  MmpbsaConfig,
  SchedulerKind,
  SlurmJobConfig,
  SolventDeleteResult,
  SolventDeleteStrategy,
  SshProfile,
  Structure3DData,
  ValidationResult,
  WorkspaceOverview,
  XvgData,
} from "../types/gromacs";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function inspectWorkspace(workspaceDir: string): Promise<WorkspaceOverview> {
  if (!isTauriRuntime()) {
    return {
      workspace_dir: workspaceDir,
      exists: true,
      pdb_files: ["protein.pdb"],
      gro_files: ["processed.gro", "newbox.gro", "solv.gro", "ions.gro", "em.gro", "nvt.gro", "npt.gro", "md.gro"],
      top_files: ["topol.top"],
      itp_files: ["posre.itp"],
      mdp_files: ["ions.mdp", "em.mdp", "nvt.mdp", "npt.mdp", "md.mdp"],
      tpr_files: ["em.tpr", "nvt.tpr", "npt.tpr", "md.tpr"],
      xtc_files: ["md.xtc", "md_center.xtc"],
      edr_files: ["em.edr", "nvt.edr", "npt.edr", "md.edr"],
      ndx_files: ["index.ndx"],
      xvg_files: ["potential.xvg", "temperature.xvg", "rmsd.xvg", "gyrate.xvg"],
      log_files: ["em.log", "md.log"],
      next_sa_loop: 1,
      last_completed_sa_loop: null,
    };
  }
  return invoke("inspect_workspace", { workspaceDir });
}

const DEMO_DIPEPTIDE_PDB = `TITLE     ALA-ALA Dipeptide Solvated Box (Preview)
CRYST1   25.600   25.600   25.600  90.00  90.00  90.00 P 1           1
ATOM      1  N   ALA A   1      10.200  11.400  12.100  1.00  0.00           N
ATOM      2  CA  ALA A   1      11.658  11.400  12.100  1.00  0.00           C
ATOM      3  C   ALA A   1      12.209  12.820  12.100  1.00  0.00           C
ATOM      4  O   ALA A   1      11.440  13.781  12.100  1.00  0.00           O
ATOM      5  CB  ALA A   1      12.136  10.640  13.308  1.00  0.00           C
ATOM      6  N   ALA A   2      13.520  12.950  12.100  1.00  0.00           N
ATOM      7  CA  ALA A   2      14.180  14.250  12.100  1.00  0.00           C
ATOM      8  C   ALA A   2      15.690  14.150  12.100  1.00  0.00           C
ATOM      9  O   ALA A   2      16.250  13.050  12.100  1.00  0.00           O
ATOM     10  CB  ALA A   2      13.750  15.080  13.300  1.00  0.00           C
HETATM   11  OW  SOL W   3       6.500   8.200   6.000  1.00  0.00           O
HETATM   12  HW1 SOL W   3       7.250   8.700   6.300  1.00  0.00           H
HETATM   13  HW2 SOL W   3       5.800   8.800   5.800  1.00  0.00           H
HETATM   14  OW  SOL W   4      18.500  17.200  19.000  1.00  0.00           O
HETATM   15  HW1 SOL W   4      19.200  17.700  19.300  1.00  0.00           H
HETATM   16  HW2 SOL W   4      17.900  17.800  18.600  1.00  0.00           H
HETATM   17  NA  NA  W   5      19.200   7.500  15.400  1.00  0.00          Na
HETATM   18  CL  CL  W   6       7.100  18.400  10.200  1.00  0.00          Cl
END
`;

export async function loadStructure3D(
  path: string,
  maxSolventAtoms = 4500
): Promise<Structure3DData> {
  if (!isTauriRuntime()) {
    return {
      file_name: path.split(/[/\\]/).pop() || "md.gro",
      format: "gro",
      title: "ALA-ALA Dipeptide (Browser Preview)",
      total_atoms: 18,
      shown_atoms: 18,
      solute_atoms: 10,
      solvent_atoms: 8,
      box_dims: [2.56, 2.56, 2.56],
      z_min: 0.58,
      z_max: 1.93,
      residue_counts: [
        ["ALA", 10],
        ["SOL", 6],
        ["NA", 1],
        ["CL", 1],
      ],
      pdb_data: DEMO_DIPEPTIDE_PDB,
    };
  }
  return invoke("load_structure_3d_cmd", { path, maxSolventAtoms });
}

export async function parseGroPreview(groPath: string, maxAtoms = 6000): Promise<GroPreview> {
  if (!isTauriRuntime()) {
    // Demo synthetic membrane + solvent box for browser preview
    const atoms = [];
    for (let i = 0; i < 600; i++) {
      const isSolvent = i >= 220;
      const layer = isSolvent ? (i % 2 === 0 ? 6.2 + (i % 35) * 0.1 : 0.4 + (i % 20) * 0.08) : 2.8 + Math.sin(i * 0.25) * 1.1;
      atoms.push({
        res_name: isSolvent ? "SOL" : i % 3 === 0 ? "LIG" : "PRO",
        atom_name: isSolvent ? "OW" : "CA",
        x: 0.6 + ((i * 37) % 48) * 0.1,
        y: 0.6 + ((i * 53) % 48) * 0.1,
        z: layer,
      });
    }
    return {
      title: "Demo Film + Solvent Box (Browser Preview)",
      total_atoms: 600,
      box_dims: [6.0, 6.0, 10.0],
      atoms,
      z_min: 0.4,
      z_max: 9.7,
    };
  }
  return invoke("parse_gro_preview_cmd", { groPath, maxAtoms });
}

export async function parseXvg(xvgPath: string, maxPoints = 2000): Promise<XvgData> {
  if (!isTauriRuntime()) {
    const pts1: [number, number][] = Array.from({ length: 60 }, (_, i) => [
      i * 100,
      0.12 + 0.15 * (1 - Math.exp(-i / 12)) + Math.sin(i * 0.4) * 0.018,
    ]);
    return {
      title: "Backbone RMSD (Browser Preview)",
      x_label: "Time (ps)",
      y_label: "RMSD (nm)",
      series: [{ label: "Protein Backbone", points: pts1 }],
    };
  }
  return invoke("parse_xvg_cmd", { xvgPath, maxPoints });
}

export async function validateGro(groPath: string): Promise<ValidationResult> {
  if (!isTauriRuntime()) {
    return {
      status: "PASS",
      issues: [],
      summary: "GRO 结构与盒子矢量校验通过（示例预览模式）",
    };
  }
  return invoke("validate_gro_cmd", { groPath });
}

export async function validateLog(logPath: string): Promise<ValidationResult> {
  if (!isTauriRuntime()) {
    return {
      status: "PASS",
      issues: [],
      summary: "md.log 物理收敛与 LINCS 检查通过（示例预览模式）",
    };
  }
  return invoke("validate_log_cmd", { logPath });
}

export async function buildMdPipeline(cfg: MdPipelineConfig): Promise<CommandSpec[]> {
  if (!isTauriRuntime()) {
    const mw = cfg.maxwarn ?? 0;
    return [
      {
        program: cfg.gmx,
        args: ["pdb2gmx", "-f", cfg.pdb, "-o", "processed.gro", "-p", "topol.top", "-ff", cfg.ff, "-water", cfg.water],
        stdin: null,
        description: "pdb2gmx 拓扑生成",
      },
      {
        program: cfg.gmx,
        args: ["grompp", "-f", "em.mdp", "-c", "ions.gro", "-p", "topol.top", "-o", "em.tpr", "-maxwarn", String(mw)],
        stdin: null,
        description: "grompp (em.tpr)",
      },
      {
        program: cfg.gmx,
        args: ["mdrun", "-v", "-deffnm", "em", ...cfg.extra_em],
        stdin: null,
        description: "mdrun (em)",
      },
    ];
  }
  return invoke("build_md_pipeline_cmd", { cfg });
}

export async function buildMdpFile(params: {
  kind: string;
  tempK: number;
  nsteps: number;
  dt: number;
  tauT: number;
  annealTemps?: string;
  annealTimes?: string;
}): Promise<string> {
  if (!isTauriRuntime()) {
    return `; Generated by GROMACS Studio (${params.kind})\nintegrator = md\ndt = ${params.dt}\nnsteps = ${params.nsteps}\nref_t = ${params.tempK}\ntau_t = ${params.tauT}\n`;
  }
  return invoke("build_mdp_file_cmd", params);
}

export async function buildMmpbsaIn(cfg: MmpbsaConfig): Promise<string> {
  if (!isTauriRuntime()) {
    return `&general\nstartframe=${cfg.startframe},\nendframe=${cfg.endframe},\ninterval=${cfg.interval},\n/\n`;
  }
  return invoke("build_mmpbsa_in_cmd", { cfg });
}

export async function buildAnalysisCommand(params: {
  key: string;
  gmx: string;
  tpr: string;
  xtc: string;
  edr: string;
  ndx: string;
  workDir: string;
  bPs: number;
  ePs: number;
  dtPs: number;
  sel: string;
  refGrp: string;
  out: string;
}): Promise<CommandSpec | null> {
  if (!isTauriRuntime()) {
    return {
      program: params.gmx,
      args: [params.key, "-s", params.tpr, "-f", params.xtc, "-o", params.out],
      stdin: params.sel || null,
      description: `gmx ${params.key}`,
    };
  }
  return invoke("build_analysis_cmd", params);
}

export async function convertMmpbsaFrames(
  startPs: number,
  endPs: number,
  dtPs: number
): Promise<[number, number]> {
  if (!isTauriRuntime()) {
    const s = Math.max(0, Math.floor(startPs / Math.max(dtPs, 0.001))) + 1;
    const e = Math.max(s, Math.floor(endPs / Math.max(dtPs, 0.001)) + 1);
    return [s, e];
  }
  return invoke("convert_mmpbsa_frames_cmd", { startPs, endPs, dtPs });
}

export async function deleteSolventSa(params: {
  inGro: string;
  outGro: string;
  inTop: string;
  outTop: string;
  solventResname: string;
  deleteCount: number;
  strategy: SolventDeleteStrategy;
}): Promise<SolventDeleteResult> {
  return invoke("delete_solvent_sa_cmd", params);
}

export async function recordMaxwarnOverride(params: {
  workDir: string;
  stepName: string;
  maxwarn: number;
  reason: string;
  gromppOutput: string;
  command: string;
}): Promise<string> {
  if (!isTauriRuntime()) {
    return `${params.workDir}/simulation_manifest.json`;
  }
  return invoke("record_maxwarn_override_cmd", params);
}

export async function buildSlurmScript(cfg: SlurmJobConfig): Promise<string> {
  if (!isTauriRuntime()) {
    return `#!/bin/bash\n#SBATCH --job-name=${cfg.job_name}\n#SBATCH --partition=${cfg.partition}\n#SBATCH --nodes=${cfg.nodes}\n#SBATCH --gres=gpu:${cfg.gpus}\nset -euo pipefail\ncd '${cfg.remote_workdir}'\n`;
  }
  return invoke("build_slurm_script_cmd", { cfg });
}

export async function testSshConnection(params: {
  host: string;
  port: number;
  username: string;
  identityFile: string | null;
  remoteEnvScript: string | null;
  remoteWorkdir: string;
}): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error("请在桌面端测试 SSH");
  }
  return invoke("test_ssh_connection_cmd", params);
}

export interface JobSnapshot {
  id: string;
  status: "running" | "cancelling" | "succeeded" | "failed" | "cancelled" | "connection_lost";
  target: "local" | "wsl" | "ssh";
  work_dir: string;
  stage: number;
  steps: string[];
  latest_step: number | null;
  exit_code: number | null;
  error: string | null;
  started_at: string;
  finished_at: string | null;
  log_tail: Array<{ sequence: number; stream: "stdout" | "stderr" | "system"; text: string }>;
}

export async function submitJob(target: ExecutionTarget, workDir: string, specs: CommandSpec[]): Promise<string> {
  if (!isTauriRuntime()) throw new Error("请在 GROMACS Studio 桌面端执行作业");
  const wireTarget = target.type === "Local"
    ? { kind: "local", gmx_path: "gmx" }
    : target.type === "Wsl2"
      ? { kind: "wsl2", distro: target.distro, gromacs_root: target.gromacs_root, env_script: target.env_script }
      : {
          kind: "linux_ssh", id: target.host, label: target.host, host: target.host,
          port: target.port, username: target.username, identity_file: target.identity_file,
          remote_env_script: target.remote_env_script, remote_workdir: target.remote_workdir,
          remote_gmx_path: "gmx", scheduler: target.scheduler ?? "direct",
        };
  return invoke("submit_job", { target: wireTarget, workDir, specs });
}

export function getJobStatus(id: string): Promise<JobSnapshot> {
  return invoke("job_status", { id });
}

export async function listJobs(): Promise<JobSnapshot[]> {
  if (!isTauriRuntime()) return [];
  return invoke("list_jobs");
}

export async function getJobLogsSince(
  id: string,
  afterSequence = 0
): Promise<Array<{ sequence: number; stream: "stdout" | "stderr" | "system"; text: string }>> {
  if (!isTauriRuntime()) return [];
  return invoke("job_logs_since", { id, afterSequence });
}

export interface EnvironmentProbe {
  os: string;
  arch: string;
  cpu_threads: number;
  detected_gmx: string | null;
  wsl_distros: string[];
  ssh_hosts: string[];
}

export async function probeEnvironment(): Promise<EnvironmentProbe> {
  if (!isTauriRuntime()) {
    return {
      os: "browser",
      arch: "web",
      cpu_threads: typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 1 : 1,
      detected_gmx: null,
      wsl_distros: [],
      ssh_hosts: [],
    };
  }
  return invoke("probe_environment_cmd");
}

export async function rollbackBackup(path: string): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke("rollback_backup_cmd", { path });
}

export async function readManifest(workDir: string): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke("read_manifest_cmd", { workDir });
}

export function cancelJob(id: string): Promise<void> {
  return invoke("cancel_job", { id });
}

export async function pickFolder(initialPath?: string): Promise<string | null> {
  if (!isTauriRuntime()) {
    return window.prompt("请输入或选择工作目录路径:", initialPath || "./demo_run");
  }
  return invoke("pick_folder", { initialPath: initialPath ?? null });
}

export async function pickFile(params: {
  initialPath?: string;
  filterName?: string;
  extensions?: string[];
}): Promise<string | null> {
  if (!isTauriRuntime()) {
    return window.prompt("请输入文件路径:", params.initialPath || "");
  }
  return invoke("pick_file", {
    initialPath: params.initialPath ?? null,
    filterName: params.filterName ?? null,
    extensions: params.extensions ?? null,
  });
}

export async function writeFile(path: string, content: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("write_file_cmd", { path, content });
  }
}

export async function readFile(path: string): Promise<string> {
  if (isTauriRuntime()) {
    return invoke("read_file_cmd", { path });
  }
  return "";
}

export async function getMcpClientConfig(binaryPath?: string): Promise<string> {
  if (!isTauriRuntime()) {
    return JSON.stringify(
      {
        mcpServers: {
          "gromacs-studio": {
            command: binaryPath || "gmx-mcp.exe",
            args: [],
          },
        },
      },
      null,
      2
    );
  }
  return invoke("get_mcp_client_config_cmd", { binaryPath: binaryPath ?? null });
}

// ── Phase A: Live MD Telemetry & Resume Command ──────────────────────────
export async function readMdTelemetry(
  logPath: string,
  byteOffset: number,
  targetTempK: number | null
): Promise<MdTelemetrySnapshot> {
  if (!isTauriRuntime()) {
    // Clearly labeled synthetic browser-preview sample data (never presented as real MD)
    const series = Array.from({ length: 24 }, (_, idx) => {
      const step = idx * 500;
      const t = 297 + Math.sin(idx * 0.55) * 3.8;
      return {
        step,
        time_ps: idx * 1.0,
        potential: -124500 - idx * 180 + Math.cos(idx * 0.4) * 320,
        kinetic: 24800 + Math.sin(idx * 0.5) * 260,
        total_energy: -99700 - idx * 180,
        temperature: Number(t.toFixed(2)),
        pressure: Number((1.0 + Math.sin(idx * 0.8) * 145).toFixed(1)),
        volume: Number((125.4 - idx * 0.04 + Math.cos(idx * 0.6) * 0.35).toFixed(2)),
        density: Number((997.2 + idx * 0.15 + Math.sin(idx * 0.6) * 2.1).toFixed(2)),
      };
    });
    const last = series[series.length - 1];
    return {
      file_path: `${logPath} (浏览器预览示例)`,
      file_size: 48210,
      read_from_offset: 0,
      next_offset: 48210,
      truncated: false,
      reset_detected: false,
      mode: "md",
      latest_step: last.step,
      latest_time_ps: last.time_ps,
      potential: last.potential,
      kinetic: last.kinetic,
      total_energy: last.total_energy,
      temperature: last.temperature,
      pressure: last.pressure,
      volume: last.volume,
      density: last.density,
      fmax: null,
      performance_ns_per_day: 148.6,
      performance_hours_per_ns: 0.162,
      eta_text: "示例估算 42m 10s",
      lincs_warning_count: 0,
      has_non_finite: false,
      has_fatal_error: false,
      finished: false,
      converged: null,
      series,
      alerts: [
        {
          code: "BROWSER_PREVIEW",
          severity: "INFO",
          message: "当前展示为浏览器预览示例遥测数据，非真实动力学计算结果。",
          recommendation: "请在 Tauri 桌面端加载真实 md.log 或连接远程 SSH 节点。",
        },
      ],
    };
  }
  return invoke("read_md_telemetry_cmd", { logPath, byteOffset, targetTempK });
}

export async function buildResumeMdrun(deffnm: string, gmxPath = "gmx"): Promise<CommandSpec> {
  if (!isTauriRuntime()) {
    const clean = deffnm.trim() || "md";
    return {
      program: gmxPath || "gmx",
      args: ["mdrun", "-deffnm", clean, "-cpi", `${clean}.cpt`, "-append"],
      stdin: null,
      description: `断点续跑 mdrun (${clean} -cpi -append)`,
    };
  }
  return invoke("build_resume_mdrun_cmd", { deffnm, gmxPath });
}

// ── Phase B: Remote SSH / HPC Multi-Node & Scheduler ─────────────────────
const BROWSER_PROFILES_KEY = "gmx_studio_ssh_profiles_v1";

export async function loadSshProfiles(): Promise<SshProfile[]> {
  if (!isTauriRuntime()) {
    try {
      const raw = localStorage.getItem(BROWSER_PROFILES_KEY);
      return raw ? (JSON.parse(raw) as SshProfile[]) : [];
    } catch {
      return [];
    }
  }
  return invoke("load_ssh_profiles_cmd");
}

export async function saveSshProfiles(profiles: SshProfile[]): Promise<void> {
  if (!isTauriRuntime()) {
    localStorage.setItem(BROWSER_PROFILES_KEY, JSON.stringify(profiles));
    return;
  }
  return invoke("save_ssh_profiles_cmd", { profiles });
}

export async function probeRemoteCluster(params: {
  host: string;
  port: number;
  username: string;
  identityFile: string | null;
  remoteEnvScript: string | null;
}): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error("请在 Tauri 桌面端探测远端 HPC 集群。");
  }
  return invoke("probe_remote_cluster_cmd", params);
}

export async function listRemoteDir(params: {
  host: string;
  port: number;
  username: string;
  identityFile: string | null;
  remoteDir: string;
}): Promise<string[]> {
  if (!isTauriRuntime()) {
    throw new Error("请在 Tauri 桌面端读取远端目录。");
  }
  return invoke("list_remote_dir_cmd", params);
}

export async function tailRemoteLog(params: {
  host: string;
  port: number;
  username: string;
  identityFile: string | null;
  remoteLogPath: string;
  maxBytes?: number;
  targetTempK?: number | null;
}): Promise<MdTelemetrySnapshot> {
  if (!isTauriRuntime()) {
    throw new Error("请在 Tauri 桌面端拉取远端 md.log 遥测。");
  }
  return invoke("tail_remote_log_cmd", {
    host: params.host,
    port: params.port,
    username: params.username,
    identityFile: params.identityFile,
    remoteLogPath: params.remoteLogPath,
    maxBytes: params.maxBytes ?? 262144,
    targetTempK: params.targetTempK ?? null,
  });
}

export async function pullRemoteArtifact(params: {
  host: string;
  port: number;
  username: string;
  identityFile: string | null;
  remoteFile: string;
  localWorkDir: string;
  localFilename: string;
}): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error("请在 Tauri 桌面端通过 scp 安全拉取远端产物。");
  }
  return invoke("pull_remote_artifact_cmd", params);
}

export async function schedulerSubmit(params: {
  host: string;
  port: number;
  username: string;
  identityFile: string | null;
  scheduler: SchedulerKind;
  remoteWorkdir: string;
  scriptFilename: string;
}): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error("请在 Tauri 桌面端提交 HPC 队列作业。");
  }
  return invoke("scheduler_submit_cmd", params);
}

export async function schedulerStatus(params: {
  host: string;
  port: number;
  username: string;
  identityFile: string | null;
  scheduler: SchedulerKind;
  jobId: string;
}): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error("请在 Tauri 桌面端查询 HPC 队列状态。");
  }
  return invoke("scheduler_status_cmd", params);
}

export async function schedulerCancel(params: {
  host: string;
  port: number;
  username: string;
  identityFile: string | null;
  scheduler: SchedulerKind;
  jobId: string;
}): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error("请在 Tauri 桌面端调用 scancel / qdel。");
  }
  return invoke("scheduler_cancel_cmd", params);
}

// ── Phase C: AI Agent & Diagnostic Bridge ────────────────────────────────
export async function detectAiCliBridges(): Promise<AiCliBridgeInfo[]> {
  if (!isTauriRuntime()) {
    return [
      {
        id: "codex",
        name: "OpenAI Codex CLI",
        available: false,
        bin_path: null,
        setup_commands: ["npm install -g @openai/codex", "codex login"],
        notes: ["浏览器预览模式无法探测本机 PATH，请在桌面端使用。"],
        warning: null,
      },
      {
        id: "claude",
        name: "Anthropic Claude Code CLI",
        available: false,
        bin_path: null,
        setup_commands: ["npm install -g @anthropic-ai/claude-code", "claude"],
        notes: ["浏览器预览模式无法探测本机 PATH，请在桌面端使用。"],
        warning: null,
      },
      {
        id: "gemini",
        name: "Google Gemini CLI",
        available: false,
        bin_path: null,
        setup_commands: ["npm install -g @google/gemini-cli", "gemini"],
        notes: ["浏览器预览模式无法探测本机 PATH，请在桌面端使用。"],
        warning: "部分个人 Google 账号的免 Key OAuth 通道可能受官方策略限制。",
      },
    ];
  }
  return invoke("detect_ai_cli_bridges_cmd");
}

export async function runAiCliBridge(
  provider: "codex" | "claude" | "gemini",
  prompt: string,
  timeoutSecs = 120
): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error("请在 Tauri 桌面端调用本机 AI CLI 桥接（浏览器预览模式请使用 Prompt 接力）。");
  }
  return invoke("run_ai_cli_bridge_cmd", { provider, prompt, timeoutSecs });
}

export async function buildDiagnosticPrompt(params: {
  taskKind: "diagnose" | "lincs_nan" | "optimize";
  envSummary: string;
  manifestJson: string | null;
  telemetrySummary: string;
  xvgStats: string | null;
  userQuestion: string | null;
}): Promise<string> {
  if (!isTauriRuntime()) {
    const header =
      params.taskKind === "lincs_nan"
        ? "请重点排查 LINCS / NaN / Inf 数值崩溃原因并给出可审查修复建议。"
        : params.taskKind === "optimize"
        ? "请基于遥测给出下一阶段参数优化与 -cpi -append 续跑建议。"
        : "请诊断当前模拟执行状态与异常告警，区分退出码 0 与物理收敛。";
    return [
      "# GROMACS-Studio 模拟诊断请求（浏览器预览打包）",
      "",
      `## 诊断目标\n${header}`,
      "",
      `## 运行环境摘要\n\`\`\`text\n${params.envSummary}\n\`\`\``,
      "",
      `## 遥测与日志摘要\n\`\`\`text\n${params.telemetrySummary}\n\`\`\``,
      params.xvgStats ? `\n## 当前 XVG 统计\n\`\`\`text\n${params.xvgStats}\n\`\`\`` : "",
      params.manifestJson
        ? `\n## simulation_manifest.json\n\`\`\`json\n${params.manifestJson}\n\`\`\``
        : "",
      params.userQuestion ? `\n## 用户补充问题\n${params.userQuestion}` : "",
      "",
      "## 安全要求\n仅输出分析与预览建议，任何写文件/执行操作须经用户显式确认。",
    ]
      .filter(Boolean)
      .join("\n");
  }
  return invoke("build_diagnostic_prompt_cmd", params);
}

export async function validateAiEndpoint(endpointUrl: string): Promise<string> {
  if (!isTauriRuntime()) {
    if (!endpointUrl.trim().startsWith("https://")) {
      throw new Error("安全拦截：OpenAI 兼容端点必须使用 https:// 协议。");
    }
    return "浏览器预览模式仅做协议格式检查；真实 DNS/SSRF 阻断校验将在桌面端执行。";
  }
  return invoke("validate_ai_endpoint_cmd", { endpointUrl });
}

export async function runOpenAiCompatibleChat(params: {
  endpointUrl: string;
  apiKey: string;
  model: string;
  prompt: string;
  timeoutSecs?: number;
}): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error("请在 Tauri 桌面端调用可选 HTTPS API 端点（密钥不落盘、不下发浏览器）。");
  }
  return invoke("run_openai_compatible_chat_cmd", {
    endpointUrl: params.endpointUrl,
    apiKey: params.apiKey,
    model: params.model,
    prompt: params.prompt,
    timeoutSecs: params.timeoutSecs ?? 90,
  });
}

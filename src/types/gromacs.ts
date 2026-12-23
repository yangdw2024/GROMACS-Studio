export type Language = "zh" | "en";
export type ThemeMode =
  | "light"
  | "ivory"
  | "cyan"
  | "graphite"
  | "nord"
  | "midnight"
  | "emerald"
  | "amber"
  | "obsidian";

export type TabId =
  | "md"
  | "structure"
  | "sampling"
  | "trajectory"
  | "analysis"
  | "mmpbsa"
  | "script"
  | "mcp";

export type SolventDeleteStrategy = "z_top" | "z_bottom" | "bottom" | "top";

export type SchedulerKind = "direct" | "slurm" | "sge" | "pbs";

export interface SshProfile {
  id: string;
  label: string;
  host: string;
  port: number;
  username: string;
  identity_file: string | null;
  remote_env_script: string | null;
  remote_workdir: string;
  scheduler: SchedulerKind;
}

export type ExecutionTarget =
  | { type: "Local" }
  | {
      type: "Wsl2";
      distro: string;
      gromacs_root: string;
      env_script: string | null;
    }
  | {
      type: "LinuxSsh";
      id?: string;
      label?: string;
      host: string;
      port: number;
      username: string;
      identity_file: string | null;
      remote_env_script: string | null;
      remote_workdir: string;
      scheduler?: SchedulerKind;
    };

export interface CommandSpec {
  program: string;
  args: string[];
  stdin: string | null;
  description: string;
}

export interface MdPipelineConfig {
  gmx: string;
  ff: string;
  water: string;
  ion_conc: number;
  pdb: string;
  use_existing_top: boolean;
  se_gro: string;
  se_top: string;
  skip_editconf: boolean;
  skip_solvate: boolean;
  skip_genion: boolean;
  box_params: string[];
  extra_em: string[];
  extra_mdrun: string[];
  maxwarn: number | null;
}

export interface ValidationIssue {
  code: string;
  severity: "INFO" | "WARNING" | "BLOCKED";
  message: string;
  recommendation: string;
}

export interface ValidationResult {
  status: "PASS" | "WARNING" | "BLOCKED";
  issues: ValidationIssue[];
  summary: string;
}

export interface AtomPreview {
  res_name: string;
  atom_name: string;
  x: number;
  y: number;
  z: number;
}

export interface GroPreview {
  title: string;
  total_atoms: number;
  box_dims: [number, number, number];
  atoms: AtomPreview[];
  z_min: number;
  z_max: number;
}

export interface XvgSeries {
  label: string;
  points: [number, number][];
}

export interface XvgData {
  title: string;
  x_label: string;
  y_label: string;
  series: XvgSeries[];
}

export interface Structure3DData {
  file_name: string;
  format: string;
  title: string;
  total_atoms: number;
  shown_atoms: number;
  solute_atoms: number;
  solvent_atoms: number;
  box_dims: [number, number, number];
  z_min: number;
  z_max: number;
  residue_counts: [string, number][];
  pdb_data: string;
}

export interface WorkspaceOverview {
  workspace_dir: string;
  exists: boolean;
  pdb_files: string[];
  gro_files: string[];
  top_files: string[];
  itp_files: string[];
  mdp_files: string[];
  tpr_files: string[];
  xtc_files: string[];
  edr_files: string[];
  ndx_files: string[];
  xvg_files: string[];
  log_files: string[];
  next_sa_loop: number;
  last_completed_sa_loop: number | null;
}

export interface MmpbsaConfig {
  startframe: number;
  endframe: number;
  interval: number;
  enable_gb: boolean;
  igb: number;
  saltcon: number;
  enable_pb: boolean;
  istrng: number;
  enable_decomp: boolean;
  enable_ie: boolean;
}

export interface SlurmJobConfig {
  job_name: string;
  partition: string;
  nodes: number;
  ntasks_per_node: number;
  cpus_per_task: number;
  gpus: number;
  walltime: string;
  remote_env_script: string | null;
  remote_workdir: string;
  commands: CommandSpec[];
}

export interface SolventDeleteResult {
  removed_molecules: number;
  remaining_solvent_molecules: number;
  total_atoms_after: number;
  strategy: SolventDeleteStrategy;
  output_gro: string;
  output_top: string;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  stream: "stdout" | "stderr" | "system";
  text: string;
}

export type TelemetrySeverity = "INFO" | "WARNING" | "CRITICAL";

export interface TelemetryAlert {
  code: string;
  severity: TelemetrySeverity;
  message: string;
  recommendation: string;
}

export interface TelemetryPoint {
  step: number;
  time_ps: number;
  potential: number | null;
  kinetic: number | null;
  total_energy: number | null;
  temperature: number | null;
  pressure: number | null;
  volume: number | null;
  density: number | null;
}

export interface MdTelemetrySnapshot {
  file_path: string;
  file_size: number;
  read_from_offset: number;
  next_offset: number;
  truncated: boolean;
  reset_detected: boolean;
  mode: string;
  latest_step: number | null;
  latest_time_ps: number | null;
  potential: number | null;
  kinetic: number | null;
  total_energy: number | null;
  temperature: number | null;
  pressure: number | null;
  volume: number | null;
  density: number | null;
  fmax: number | null;
  performance_ns_per_day: number | null;
  performance_hours_per_ns: number | null;
  eta_text: string | null;
  lincs_warning_count: number;
  has_non_finite: boolean;
  has_fatal_error: boolean;
  finished: boolean;
  converged: boolean | null;
  series: TelemetryPoint[];
  alerts: TelemetryAlert[];
}

export interface AiCliBridgeInfo {
  id: string;
  name: string;
  available: boolean;
  bin_path: string | null;
  setup_commands: string[];
  notes: string[];
  warning: string | null;
}

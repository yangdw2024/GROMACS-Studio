use std::path::Path;
use std::process::Stdio;

use gmx_core::{
    mdp::{build_annealing_mdp, build_plumed_abf, build_plumed_metad, build_simple_mdp},
    mmpbsa::{build_mmpbsa_in, MmpbsaConfig},
    runner::{
        build_analysis_command, build_full_md_pipeline, convert_ps_to_mmpbsa_frames,
        detect_existing_sa_loops, parse_ndx_groups, CommandSpec, MdPipelineConfig,
    },
    sa::{delete_solvent_molecules_gro, rollback_backup_file, SolventDeleteResult, SolventDeleteStrategy},
    targets::{
        build_slurm_sbatch_script, build_ssh_command, ExecutionTarget,
        SlurmJobConfig,
    },
    text::{probe_environment, read_text_file_bounded, validate_fs_path, validate_gmx_executable_path, EnvironmentProbe, MAX_TEXT_READ_BYTES},
    validation::{
        extract_grompp_warnings, load_structure_for_3d, parse_gro_preview,
        record_maxwarn_override_manifest, validate_gro_structure, validate_md_log, GroPreview,
        Structure3DData, ValidationResult,
    },
    xvg::{parse_xvg_file, XvgData},
};
use serde::Serialize;


use tokio::process::Command;

#[derive(Debug, Serialize)]
pub struct WorkspaceOverview {
    pub workspace_dir: String,
    pub exists: bool,
    pub pdb_files: Vec<String>,
    pub gro_files: Vec<String>,
    pub top_files: Vec<String>,
    pub itp_files: Vec<String>,
    pub mdp_files: Vec<String>,
    pub tpr_files: Vec<String>,
    pub xtc_files: Vec<String>,
    pub edr_files: Vec<String>,
    pub ndx_files: Vec<String>,
    pub xvg_files: Vec<String>,
    pub log_files: Vec<String>,
    pub next_sa_loop: usize,
    pub last_completed_sa_loop: Option<usize>,
}

#[derive(Debug, Clone, Serialize)]
pub struct JobLogEvent {
    pub job_id: String,
    pub stream: String,
    pub line: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct JobStatusEvent {
    pub job_id: String,
    pub status: String,
    pub exit_code: Option<i32>,
    pub warnings: Vec<String>,
}

#[tauri::command]
fn inspect_workspace(workspace_dir: String) -> WorkspaceOverview {
    let dir = Path::new(&workspace_dir);
    let is_dir = dir.is_dir();
    let (next_sa_loop, last_completed_sa_loop) = if is_dir {
        detect_existing_sa_loops(dir, "sa_loop")
    } else {
        (1, None)
    };
    let mut overview = WorkspaceOverview {
        workspace_dir: workspace_dir.clone(),
        exists: is_dir,
        pdb_files: Vec::new(),
        gro_files: Vec::new(),
        top_files: Vec::new(),
        itp_files: Vec::new(),
        mdp_files: Vec::new(),
        tpr_files: Vec::new(),
        xtc_files: Vec::new(),
        edr_files: Vec::new(),
        ndx_files: Vec::new(),
        xvg_files: Vec::new(),
        log_files: Vec::new(),
        next_sa_loop,
        last_completed_sa_loop,
    };
    if dir.is_dir() {
        if let Ok(entries) = std::fs::read_dir(dir) {
            for entry in entries.flatten() {
                if let Some(name) = entry.file_name().to_str() {
                    let lower = name.to_ascii_lowercase();
                    if lower.ends_with(".pdb") {
                        overview.pdb_files.push(name.to_string());
                    } else if lower.ends_with(".gro") {
                        overview.gro_files.push(name.to_string());
                    } else if lower.ends_with(".top") {
                        overview.top_files.push(name.to_string());
                    } else if lower.ends_with(".itp") {
                        overview.itp_files.push(name.to_string());
                    } else if lower.ends_with(".mdp") {
                        overview.mdp_files.push(name.to_string());
                    } else if lower.ends_with(".tpr") {
                        overview.tpr_files.push(name.to_string());
                    } else if lower.ends_with(".xtc") || lower.ends_with(".trr") {
                        overview.xtc_files.push(name.to_string());
                    } else if lower.ends_with(".edr") {
                        overview.edr_files.push(name.to_string());
                    } else if lower.ends_with(".ndx") {
                        overview.ndx_files.push(name.to_string());
                    } else if lower.ends_with(".xvg") {
                        overview.xvg_files.push(name.to_string());
                    } else if lower.ends_with(".log") {
                        overview.log_files.push(name.to_string());
                    }
                }
            }
        }
        overview.pdb_files.sort();
        overview.gro_files.sort();
        overview.top_files.sort();
        overview.itp_files.sort();
        overview.mdp_files.sort();
        overview.tpr_files.sort();
        overview.xtc_files.sort();
        overview.edr_files.sort();
        overview.ndx_files.sort();
        overview.xvg_files.sort();
        overview.log_files.sort();
    }
    overview
}

#[tauri::command]
fn parse_gro_preview_cmd(gro_path: String, max_atoms: Option<usize>) -> Result<GroPreview, String> {
    parse_gro_preview(Path::new(&gro_path), max_atoms.unwrap_or(6000)).map_err(|e| e.to_string())
}

#[tauri::command]
fn load_structure_3d_cmd(
    path: String,
    max_solvent_atoms: Option<usize>,
) -> Result<Structure3DData, String> {
    load_structure_for_3d(Path::new(&path), max_solvent_atoms.unwrap_or(4500))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn parse_xvg_cmd(xvg_path: String, max_points: Option<usize>) -> Result<XvgData, String> {
    parse_xvg_file(Path::new(&xvg_path), max_points.unwrap_or(2000)).map_err(|e| e.to_string())
}

#[tauri::command]
fn validate_gro_cmd(gro_path: String) -> ValidationResult {
    validate_gro_structure(Path::new(&gro_path))
}

#[tauri::command]
fn validate_log_cmd(log_path: String) -> ValidationResult {
    validate_md_log(Path::new(&log_path))
}

#[tauri::command]
fn build_md_pipeline_cmd(cfg: MdPipelineConfig) -> Result<Vec<CommandSpec>, String> {
    build_full_md_pipeline(&cfg).map_err(|e| e.to_string())
}

#[tauri::command]
fn build_mdp_file_cmd(
    kind: String,
    temp_k: f64,
    nsteps: u64,
    dt: f64,
    _tau_t: f64,
    anneal_temps: Option<String>,
    anneal_times: Option<String>,
) -> String {
    match kind.as_str() {
        "anneal" => {
            let times: Vec<f64> = anneal_times
                .as_deref()
                .unwrap_or("0 500 1000")
                .split_whitespace()
                .filter_map(|s| s.parse().ok())
                .collect();
            let temps: Vec<f64> = anneal_temps
                .as_deref()
                .unwrap_or("300 450 300")
                .split_whitespace()
                .filter_map(|s| s.parse().ok())
                .collect();
            build_annealing_mdp("anneal", &times, &temps, "single")
        }
        "plumed_metad" => build_plumed_metad(10.0, 1.2, 0.05),
        "plumed_abf" => build_plumed_abf(0.2, 2.5, 50),
        _ => build_simple_mdp(&kind, dt, nsteps as i64, temp_k, 1.0),
    }
}

#[tauri::command]
fn build_mmpbsa_in_cmd(cfg: MmpbsaConfig) -> String {
    build_mmpbsa_in(&cfg)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn build_analysis_cmd(
    key: String,
    gmx: String,
    tpr: String,
    xtc: String,
    edr: String,
    ndx: String,
    work_dir: String,
    b_ps: f64,
    e_ps: f64,
    dt_ps: f64,
    sel: String,
    ref_grp: String,
    out: String,
) -> Option<CommandSpec> {
    build_analysis_command(
        &key,
        &gmx,
        &tpr,
        &xtc,
        &edr,
        &ndx,
        Path::new(&work_dir),
        b_ps,
        e_ps,
        dt_ps,
        &sel,
        &ref_grp,
        &out,
    )
}

#[tauri::command]
fn convert_mmpbsa_frames_cmd(start_ps: f64, end_ps: f64, dt_ps: f64) -> Result<(usize, usize), String> {
    convert_ps_to_mmpbsa_frames(start_ps, end_ps, dt_ps).map_err(|e| e.to_string())
}

#[tauri::command]
fn parse_ndx_cmd(ndx_path: String) -> Vec<(usize, String)> {
    parse_ndx_groups(Path::new(&ndx_path))
}

#[tauri::command]
fn delete_solvent_sa_cmd(
    in_gro: String,
    out_gro: String,
    in_top: String,
    out_top: String,
    solvent_resname: String,
    delete_count: usize,
    strategy: SolventDeleteStrategy,
) -> Result<SolventDeleteResult, String> {
    delete_solvent_molecules_gro(
        Path::new(&in_gro),
        Path::new(&out_gro),
        Path::new(&in_top),
        Path::new(&out_top),
        &solvent_resname,
        delete_count,
        strategy,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn record_maxwarn_override_cmd(
    work_dir: String,
    step_name: String,
    maxwarn: i32,
    reason: String,
    grompp_output: String,
    command: String,
) -> Result<String, String> {
    let warnings = extract_grompp_warnings(&grompp_output);
    record_maxwarn_override_manifest(
        Path::new(&work_dir),
        &step_name,
        maxwarn,
        &reason,
        &warnings,
        &command,
    )
    .map(|p| p.display().to_string())
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn build_slurm_script_cmd(cfg: SlurmJobConfig) -> String {
    build_slurm_sbatch_script(&cfg)
}

#[tauri::command]
async fn test_ssh_connection_cmd(
    host: String,
    port: u16,
    username: String,
    identity_file: Option<String>,
    remote_env_script: Option<String>,
    remote_workdir: String,
) -> Result<String, String> {
    let probe = CommandSpec::new(
        "gmx",
        vec!["--version".into()],
        "Remote GROMACS environment probe",
    );
    let spec = build_ssh_command(
        &host,
        port,
        &username,
        identity_file.as_deref(),
        remote_env_script.as_deref(),
        &remote_workdir,
        &probe,
    )
    .map_err(|e| e.to_string())?;

    let mut cmd = Command::new(&spec.program);
    cmd.args(&spec.args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW

    cmd.kill_on_drop(true).stdin(Stdio::null());
    let output = tokio::time::timeout(std::time::Duration::from_secs(20), cmd.output())
        .await.map_err(|_| "远程 GROMACS 探测超时".to_string())?
        .map_err(|e| format!("无法启动 ssh: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if output.status.success() {
        let version = stdout.lines().find(|line| line.contains("GROMACS version"))
            .or_else(|| stderr.lines().find(|line| line.contains("GROMACS version")))
            .ok_or("远程命令未返回可识别的 GROMACS 版本")?;
        Ok(format!("{username}@{host}:{port} · {}", version.trim()))
    } else {
        Err(format!(
            "SSH 连接失败 (code={:?}): {}",
            output.status.code(),
            if stderr.is_empty() { stdout } else { stderr }
        ))
    }
}

#[tauri::command]
fn probe_environment_cmd() -> EnvironmentProbe {
    probe_environment()
}

#[tauri::command]
fn rollback_backup_cmd(path: String) -> Result<bool, String> {
    rollback_backup_file(Path::new(&path)).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_manifest_cmd(work_dir: String) -> Result<Option<String>, String> {
    let dir = Path::new(&work_dir);
    validate_fs_path(dir).map_err(|e| e.to_string())?;
    let manifest_path = dir.join("simulation_manifest.json");
    if !manifest_path.is_file() {
        return Ok(None);
    }
    read_text_file_bounded(&manifest_path, MAX_TEXT_READ_BYTES)
        .map(Some)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn submit_job(
    jobs: tauri::State<'_, gmx_core::jobs::Jobs>,
    target: ExecutionTarget,
    work_dir: String,
    specs: Vec<CommandSpec>,
) -> Result<String, String> {
    if let ExecutionTarget::Local { ref gmx_path } = target {
        validate_gmx_executable_path(gmx_path, Some(Path::new(&work_dir)))
            .map_err(|e| e.to_string())?;
    }
    jobs.submit(target, work_dir, specs)
}

#[tauri::command]
fn job_status(
    jobs: tauri::State<'_, gmx_core::jobs::Jobs>,
    id: String,
) -> Result<gmx_core::jobs::JobSnapshot, String> {
    jobs.status(&id)
}

#[tauri::command]
fn list_jobs(
    jobs: tauri::State<'_, gmx_core::jobs::Jobs>,
) -> Vec<gmx_core::jobs::JobSnapshot> {
    jobs.list()
}

#[tauri::command]
fn job_logs_since(
    jobs: tauri::State<'_, gmx_core::jobs::Jobs>,
    id: String,
    after_sequence: u64,
) -> Result<Vec<gmx_core::jobs::JobLog>, String> {
    jobs.logs_since(&id, after_sequence)
}

#[tauri::command]
fn cancel_job(
    jobs: tauri::State<'_, gmx_core::jobs::Jobs>,
    id: String,
) -> Result<(), String> {
    jobs.cancel(&id)
}

#[tauri::command]
fn get_mcp_client_config_cmd(binary_path: Option<String>) -> String {
    let exe = binary_path
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            std::env::current_exe()
                .ok()
                .and_then(|p| p.parent().map(|d| d.join("gmx-mcp.exe")))
                .map(|p| p.display().to_string())
                .unwrap_or_else(|| "gmx-mcp".into())
        });

    serde_json::to_string_pretty(&serde_json::json!({
        "mcpServers": {
            "gromacs-studio": {
                "command": exe,
                "args": []
            }
        }
    }))
    .unwrap_or_default()
}

#[tauri::command]
async fn pick_folder(initial_path: Option<String>) -> Option<String> {
    let mut dialog = rfd::AsyncFileDialog::new();
    if let Some(p) = initial_path.as_deref().filter(|s| !s.trim().is_empty()) {
        dialog = dialog.set_directory(p);
    }
    dialog.pick_folder().await.map(|handle| handle.path().display().to_string())
}

#[tauri::command]
async fn pick_file(
    initial_path: Option<String>,
    filter_name: Option<String>,
    extensions: Option<Vec<String>>,
) -> Option<String> {
    let mut dialog = rfd::AsyncFileDialog::new();
    if let Some(p) = initial_path.as_deref().filter(|s| !s.trim().is_empty()) {
        dialog = dialog.set_directory(p);
    }
    if let (Some(name), Some(exts)) = (filter_name, extensions) {
        let ext_slices: Vec<&str> = exts.iter().map(|s| s.as_str()).collect();
        dialog = dialog.add_filter(&name, &ext_slices);
    }
    dialog.pick_file().await.map(|handle| handle.path().display().to_string())
}

#[tauri::command]
fn write_file_cmd(path: String, content: String) -> Result<(), String> {
    let p = Path::new(&path);
    validate_fs_path(p).map_err(|e| e.to_string())?;
    if p.is_file() {
        let mut bak = p.as_os_str().to_os_string();
        bak.push(".bak");
        let _ = std::fs::copy(p, Path::new(&bak));
    }
    std::fs::write(p, content).map_err(|e| format!("写入文件失败 {path}: {e}"))
}

#[tauri::command]
fn read_file_cmd(path: String) -> Result<String, String> {
    read_text_file_bounded(Path::new(&path), MAX_TEXT_READ_BYTES)
        .map_err(|e| format!("读取文件失败 {path}: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let state_dir = std::env::var_os("LOCALAPPDATA")
        .or_else(|| std::env::var_os("HOME"))
        .map(|base| std::path::PathBuf::from(base).join("GROMACS-Studio").join("jobs"));
    let jobs = gmx_core::jobs::Jobs::with_dirs(None, state_dir)
        .unwrap_or_else(|_| gmx_core::jobs::Jobs::default());
    tauri::Builder::default()
        .manage(jobs)
        .invoke_handler(tauri::generate_handler![
            inspect_workspace,
            parse_gro_preview_cmd,
            load_structure_3d_cmd,
            parse_xvg_cmd,
            validate_gro_cmd,
            validate_log_cmd,
            build_md_pipeline_cmd,
            build_mdp_file_cmd,
            build_mmpbsa_in_cmd,
            build_analysis_cmd,
            convert_mmpbsa_frames_cmd,
            parse_ndx_cmd,
            delete_solvent_sa_cmd,
            record_maxwarn_override_cmd,
            build_slurm_script_cmd,
            test_ssh_connection_cmd,
            submit_job,
            job_status,
            list_jobs,
            job_logs_since,
            cancel_job,
            get_mcp_client_config_cmd,
            pick_folder,
            pick_file,
            write_file_cmd,
            read_file_cmd,
            probe_environment_cmd,
            rollback_backup_cmd,
            read_manifest_cmd,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

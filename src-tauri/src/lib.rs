use std::path::Path;
use std::process::Stdio;

use gmx_core::{
    mdp::{build_annealing_mdp, build_plumed_abf, build_plumed_metad, build_simple_mdp},
    mmpbsa::{build_mmpbsa_in, MmpbsaConfig},
    runner::{
        build_analysis_command, build_full_md_pipeline, convert_ps_to_mmpbsa_frames,
        detect_existing_sa_loops, parse_ndx_groups, CommandSpec, MdPipelineConfig,
    },
    sa::{delete_solvent_molecules_gro, SolventDeleteResult, SolventDeleteStrategy},
    targets::{
        build_slurm_sbatch_script, build_ssh_command, build_wsl_command, ExecutionTarget,
        SlurmJobConfig,
    },
    validation::{
        extract_grompp_warnings, parse_gro_preview, record_maxwarn_override_manifest,
        validate_gro_structure, validate_md_log, GroPreview, ValidationResult,
    },
    xvg::{parse_xvg_file, XvgData},
};
use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;

#[derive(Debug, Serialize)]
pub struct WorkspaceOverview {
    pub workspace_dir: String,
    pub exists: bool,
    pub gro_files: Vec<String>,
    pub top_files: Vec<String>,
    pub mdp_files: Vec<String>,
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
        gro_files: Vec::new(),
        top_files: Vec::new(),
        mdp_files: Vec::new(),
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
                    if lower.ends_with(".gro") {
                        overview.gro_files.push(name.to_string());
                    } else if lower.ends_with(".top") {
                        overview.top_files.push(name.to_string());
                    } else if lower.ends_with(".mdp") {
                        overview.mdp_files.push(name.to_string());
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
        overview.gro_files.sort();
        overview.top_files.sort();
        overview.mdp_files.sort();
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
) -> Result<String, String> {
    let probe = CommandSpec::new(
        "echo",
        vec!["GMX_SSH_OK".into()],
        "SSH Connectivity Probe",
    );
    let spec = build_ssh_command(
        &host,
        port,
        &username,
        identity_file.as_deref(),
        None,
        "~",
        &probe,
    )
    .map_err(|e| e.to_string())?;

    let mut cmd = Command::new(&spec.program);
    cmd.args(&spec.args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW

    let output = cmd.output().await.map_err(|e| format!("无法启动 ssh: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if output.status.success() && stdout.contains("GMX_SSH_OK") {
        Ok(format!("SSH 连接成功 ({username}@{host}:{port})"))
    } else {
        Err(format!(
            "SSH 连接失败 (code={:?}): {}",
            output.status.code(),
            if stderr.is_empty() { stdout } else { stderr }
        ))
    }
}

#[tauri::command]
async fn run_command_target_cmd(
    app: AppHandle,
    job_id: String,
    target: ExecutionTarget,
    work_dir: String,
    spec: CommandSpec,
) -> Result<i32, String> {
    let final_spec = match &target {
        ExecutionTarget::Local { .. } => spec,
        ExecutionTarget::Wsl2 {
            distro,
            gromacs_root,
            env_script,
        } => build_wsl_command(
            distro,
            gromacs_root,
            env_script.as_deref(),
            &spec,
            Some(&work_dir),
        )
        .map_err(|e| e.to_string())?,
        ExecutionTarget::LinuxSsh {
            host,
            port,
            username,
            identity_file,
            remote_env_script,
            remote_workdir,
            ..
        } => build_ssh_command(
            host,
            *port,
            username,
            identity_file.as_deref(),
            remote_env_script.as_deref(),
            remote_workdir,
            &spec,
        )
        .map_err(|e| e.to_string())?,
    };

    let _ = app.emit(
        "job:status",
        JobStatusEvent {
            job_id: job_id.clone(),
            status: "RUNNING".into(),
            exit_code: None,
            warnings: vec![],
        },
    );

    let mut cmd = Command::new(&final_spec.program);
    cmd.args(&final_spec.args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    if matches!(target, ExecutionTarget::Local { .. }) && !work_dir.trim().is_empty() {
        cmd.current_dir(&work_dir);
    }
    if final_spec.stdin.is_some() {
        cmd.stdin(Stdio::piped());
    }

    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动进程 {} 失败: {e}", final_spec.program))?;

    if let (Some(stdin_txt), Some(mut stdin_pipe)) = (final_spec.stdin.clone(), child.stdin.take()) {
        tokio::spawn(async move {
            let _ = stdin_pipe.write_all(stdin_txt.as_bytes()).await;
            let _ = stdin_pipe.shutdown().await;
        });
    }

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();
    let app_out = app.clone();
    let job_out = job_id.clone();
    let out_task = tokio::spawn(async move {
        if let Some(out) = stdout_pipe {
            let mut reader = BufReader::new(out).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                let _ = app_out.emit(
                    "job:log",
                    JobLogEvent {
                        job_id: job_out.clone(),
                        stream: "stdout".into(),
                        line,
                    },
                );
            }
        }
    });

    let app_err = app.clone();
    let job_err = job_id.clone();
    let err_task = tokio::spawn(async move {
        let mut collected = String::new();
        if let Some(err) = stderr_pipe {
            let mut reader = BufReader::new(err).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                collected.push_str(&line);
                collected.push('\n');
                let _ = app_err.emit(
                    "job:log",
                    JobLogEvent {
                        job_id: job_err.clone(),
                        stream: "stderr".into(),
                        line,
                    },
                );
            }
        }
        collected
    });

    let status = child
        .wait()
        .await
        .map_err(|e| format!("等待进程结束失败: {e}"))?;
    let _ = out_task.await;
    let stderr_all = err_task.await.unwrap_or_default();
    let warnings = extract_grompp_warnings(&stderr_all);
    let code = status.code().unwrap_or(-1);

    let _ = app.emit(
        "job:status",
        JobStatusEvent {
            job_id,
            status: if status.success() { "SUCCESS".into() } else { "FAILED".into() },
            exit_code: Some(code),
            warnings,
        },
    );

    Ok(code)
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            inspect_workspace,
            parse_gro_preview_cmd,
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
            run_command_target_cmd,
            get_mcp_client_config_cmd,
            pick_folder,
            pick_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

use regex::Regex;
use serde::{Deserialize, Serialize};
use std::path::{Component, Path, PathBuf};
use std::sync::OnceLock;

use crate::runner::CommandSpec;
use crate::telemetry::MAX_REMOTE_TAIL_BYTES;
use crate::text::validate_cli_arg;
use crate::CoreError;

/// Strict extension allowlist for remote artifact pull and local safe writes.
pub const ALLOWED_ARTIFACT_EXTENSIONS: &[&str] = &[
    ".xvg", ".gro", ".pdb", ".log", ".edr", ".top", ".itp", ".mdp", ".json",
];

/// Non-sensitive SSH cluster profile metadata (NEVER stores passwords or private key contents).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SshProfile {
    pub id: String,
    pub label: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub identity_file: Option<String>,
    pub remote_env_script: Option<String>,
    pub remote_workdir: String,
    pub scheduler: String, // "direct" | "slurm" | "sge" | "pbs"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ExecutionTarget {
    Local {
        gmx_path: String,
    },
    Wsl2 {
        distro: String,
        gromacs_root: String,
        env_script: Option<String>,
    },
    LinuxSsh {
        id: String,
        label: String,
        host: String,
        port: u16,
        username: String,
        identity_file: Option<String>,
        remote_gmx_path: String,
        remote_env_script: Option<String>,
        remote_workdir: String,
        scheduler: String, // "direct" | "slurm" | "sge" | "pbs"
        slurm_partition: Option<String>,
        slurm_gpus: Option<u32>,
    },
}

impl Default for ExecutionTarget {
    fn default() -> Self {
        Self::Local {
            gmx_path: "gmx".to_string(),
        }
    }
}

/// POSIX single-quote escaping (equivalent to Python shlex.quote).
pub fn posix_shell_quote(arg: &str) -> String {
    if arg.is_empty() {
        return "''".to_string();
    }
    if arg
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b"@%+=:,./-_".contains(&b))
    {
        return arg.to_string();
    }
    format!("'{}'", arg.replace('\'', "'\"'\"'"))
}

/// Strict validation of SSH target parameters (fail-closed).
pub fn validate_ssh_target(
    host: &str,
    port: u16,
    username: &str,
    identity_file: Option<&str>,
) -> Result<(String, String, Option<String>), CoreError> {
    let host = host.trim();
    let username = username.trim();
    validate_cli_arg(host, "SSH 主机")?;
    validate_cli_arg(username, "SSH 用户名")?;
    if host.is_empty()
        || host.starts_with('-')
        || !host
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".-:".contains(&b))
        || username.is_empty()
        || username.starts_with('-')
        || !username
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        || port == 0
    {
        return Err(CoreError::Validation("SSH 主机、用户名或端口无效".into()));
    }
    let clean_key = match identity_file.filter(|k| !k.trim().is_empty()) {
        Some(k) => {
            let kt = k.trim();
            validate_cli_arg(kt, "SSH 私钥路径")?;
            if kt.starts_with('-') {
                return Err(CoreError::Validation("SSH 私钥路径不得以 '-' 开头".into()));
            }
            Some(kt.to_string())
        }
        None => None,
    };
    Ok((host.to_string(), username.to_string(), clean_key))
}

/// Validate a remote POSIX path: rejects control chars and `..` traversal segments.
pub fn validate_remote_path(path: &str, label: &str) -> Result<String, CoreError> {
    let trimmed = path.trim();
    validate_cli_arg(trimmed, label)?;
    if trimmed.is_empty() {
        return Err(CoreError::Validation(format!("{label} 不能为空")));
    }
    if trimmed.contains('\\') {
        return Err(CoreError::Validation(format!(
            "{label} 不允许包含反斜杠 '\\'"
        )));
    }
    for seg in trimmed.split('/') {
        if seg == ".." {
            return Err(CoreError::Validation(format!(
                "{label} 包含非法路径穿越段 '..'，已拒绝"
            )));
        }
    }
    Ok(trimmed.to_string())
}

/// Validate artifact file extension against the strict allowlist.
pub fn validate_artifact_extension(filename_or_path: &str) -> Result<(), CoreError> {
    let clean = filename_or_path.trim();
    validate_cli_arg(clean, "文件路径")?;
    let base = clean
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(clean)
        .to_ascii_lowercase();
    if base.is_empty() || base == "." || base == ".." {
        return Err(CoreError::Validation("文件名无效".into()));
    }
    if !ALLOWED_ARTIFACT_EXTENSIONS
        .iter()
        .any(|ext| base.ends_with(ext))
    {
        return Err(CoreError::Validation(format!(
            "文件扩展名不在安全白名单内: {base}（仅允许 {}）",
            ALLOWED_ARTIFACT_EXTENSIONS.join(", ")
        )));
    }
    Ok(())
}

/// Validate HPC scheduler job ID (Slurm / SGE / PBS numeric or array IDs only).
pub fn validate_scheduler_job_id(job_id: &str) -> Result<String, CoreError> {
    let clean = job_id.trim();
    validate_cli_arg(clean, "HPC 作业 ID")?;
    static JOB_ID_RE: OnceLock<Regex> = OnceLock::new();
    let re = JOB_ID_RE.get_or_init(|| {
        Regex::new(r"^[0-9][A-Za-z0-9._\[\]-]{0,63}$").unwrap_or_else(|_| unreachable!())
    });
    if !re.is_match(clean) {
        return Err(CoreError::Validation(format!(
            "非法的 HPC 作业 ID: {clean}（仅允许以数字开头的安全字符，禁止注入）"
        )));
    }
    Ok(clean.to_string())
}

/// Validate scheduler type name.
pub fn normalize_scheduler(scheduler: &str) -> Result<&'static str, CoreError> {
    match scheduler.trim().to_ascii_lowercase().as_str() {
        "direct" | "none" | "" => Ok("direct"),
        "slurm" => Ok("slurm"),
        "sge" => Ok("sge"),
        "pbs" => Ok("pbs"),
        other => Err(CoreError::Validation(format!(
            "不支持的调度器类型: {other}（仅允许 direct / slurm / sge / pbs）"
        ))),
    }
}

/// Verify that a local destination filename resolves strictly inside `local_work_dir`.
pub fn resolve_local_artifact_dest(
    local_work_dir: &Path,
    local_filename: &str,
) -> Result<PathBuf, CoreError> {
    validate_artifact_extension(local_filename)?;
    let p = Path::new(local_filename);
    if p.is_absolute()
        || local_filename.contains('/')
        || local_filename.contains('\\')
        || p.components().any(|c| matches!(c, Component::ParentDir))
    {
        return Err(CoreError::Validation(
            "本地保存文件名不得包含路径分隔符或 '..' 穿越段".into(),
        ));
    }
    if local_filename.starts_with('-') || local_filename.starts_with('.') {
        return Err(CoreError::Validation(
            "本地保存文件名不得以 '-' 或 '.' 开头".into(),
        ));
    }
    let work_abs = std::path::absolute(local_work_dir)
        .map_err(|e| CoreError::Validation(format!("本地工作目录无效: {e}")))?;
    let dest = work_abs.join(local_filename);
    if dest.parent() != Some(work_abs.as_path()) {
        return Err(CoreError::Validation(
            "安全拦截：目标路径越界本地工作目录".into(),
        ));
    }
    Ok(dest)
}

/// Create a `.bak` copy before overwriting an existing file.
pub fn backup_before_overwrite(dest: &Path) -> Result<Option<PathBuf>, CoreError> {
    if !dest.is_file() {
        return Ok(None);
    }
    let mut bak = dest.as_os_str().to_os_string();
    bak.push(".bak");
    let bak_path = PathBuf::from(bak);
    std::fs::copy(dest, &bak_path)?;
    Ok(Some(bak_path))
}

fn build_ssh_base_args(
    host: &str,
    port: u16,
    username: &str,
    identity_file: Option<&str>,
) -> Result<Vec<String>, CoreError> {
    let (clean_host, clean_user, clean_key) =
        validate_ssh_target(host, port, username, identity_file)?;
    let mut args = vec![
        "-p".into(),
        port.to_string(),
        "-o".into(),
        "BatchMode=yes".into(),
        "-o".into(),
        "ConnectTimeout=10".into(),
        "-o".into(),
        "StrictHostKeyChecking=yes".into(),
    ];
    if let Some(key) = clean_key {
        args.push("-i".into());
        args.push(key);
    }
    args.push(format!("{clean_user}@{clean_host}"));
    Ok(args)
}

pub fn convert_windows_path_to_wsl(win_path: &str) -> Result<String, CoreError> {
    if win_path.contains('\0') || win_path.contains('\n') || win_path.contains('\r') {
        return Err(CoreError::Validation("路径包含非法的空字节或换行符".into()));
    }
    let normalized = win_path.trim().replace('\\', "/");
    static WIN_DRIVE_RE: OnceLock<Regex> = OnceLock::new();
    let re = WIN_DRIVE_RE.get_or_init(|| {
        Regex::new(r"^([A-Za-z]):(?:/(.*))?$").unwrap_or_else(|_| unreachable!())
    });
    if let Some(caps) = re.captures(&normalized) {
        let drive = caps[1].to_lowercase();
        let rest = caps
            .get(2)
            .map(|m| m.as_str().trim_start_matches('/'))
            .unwrap_or("");
        if rest.is_empty() {
            Ok(format!("/mnt/{drive}"))
        } else {
            Ok(format!("/mnt/{drive}/{rest}"))
        }
    } else {
        Ok(normalized)
    }
}

pub fn build_wsl_command(
    distro: &str,
    gromacs_root: &str,
    env_script: Option<&str>,
    spec: &CommandSpec,
    work_dir: Option<&str>,
) -> Result<CommandSpec, CoreError> {
    validate_cli_arg(distro, "WSL 发行版名称")?;
    validate_cli_arg(gromacs_root, "WSL GROMACS 根目录")?;
    validate_cli_arg(&spec.program, "命令程序")?;
    for a in &spec.args {
        validate_cli_arg(a, "命令参数")?;
    }
    let mut parts = Vec::new();
    if let Some(script) = env_script.filter(|s| !s.trim().is_empty()) {
        validate_cli_arg(script, "WSL 环境脚本")?;
        parts.push(format!("source {}", posix_shell_quote(script.trim())));
    } else if !gromacs_root.trim().is_empty() {
        let bin_dir = format!("{}/bin", gromacs_root.trim_end_matches('/'));
        parts.push(format!("export PATH={}:\"$PATH\"", posix_shell_quote(&bin_dir)));
    }
    if let Some(wd) = work_dir.filter(|w| !w.trim().is_empty()) {
        let wsl_wd = convert_windows_path_to_wsl(wd)?;
        parts.push(format!("cd -- {}", posix_shell_quote(&wsl_wd)));
    }
    let mut tokens = vec![posix_shell_quote(&spec.program)];
    tokens.extend(spec.args.iter().map(|a| posix_shell_quote(a)));
    parts.push(tokens.join(" "));

    let bash_script = parts.join(" && ");
    // Prefer `bash -s` over stdin when the command itself needs no stdin (Playbook Section 5)
    if spec.stdin.is_none() {
        return Ok(CommandSpec::new(
            "wsl",
            vec![
                "-d".into(),
                distro.to_string(),
                "--".into(),
                "bash".into(),
                "-s".into(),
            ],
            &spec.description,
        )
        .with_stdin(Some(format!("set -euo pipefail\n{bash_script}\n"))));
    }
    Ok(CommandSpec::new(
        "wsl",
        vec![
            "-d".into(),
            distro.to_string(),
            "--".into(),
            "bash".into(),
            "-c".into(),
            bash_script,
        ],
        &spec.description,
    )
    .with_stdin(spec.stdin.clone()))
}

fn format_remote_cd(remote_workdir: &str) -> Result<Option<String>, CoreError> {
    let rw = remote_workdir.trim();
    if rw.is_empty() {
        return Ok(None);
    }
    let clean = validate_remote_path(rw, "远端工作目录")?;
    if clean == "~" {
        Ok(Some("cd -- \"$HOME\"".into()))
    } else if let Some(relative) = clean.strip_prefix("~/") {
        Ok(Some(format!(
            "cd -- \"$HOME\"/{}",
            posix_shell_quote(relative)
        )))
    } else {
        Ok(Some(format!("cd -- {}", posix_shell_quote(&clean))))
    }
}

pub fn build_ssh_command(
    host: &str,
    port: u16,
    username: &str,
    identity_file: Option<&str>,
    remote_env_script: Option<&str>,
    remote_workdir: &str,
    spec: &CommandSpec,
) -> Result<CommandSpec, CoreError> {
    validate_cli_arg(&spec.program, "命令程序")?;
    for a in &spec.args {
        validate_cli_arg(a, "命令参数")?;
    }
    let mut ssh_args = build_ssh_base_args(host, port, username, identity_file)?;

    let mut remote_parts = vec!["export PATH=\"$PATH:/usr/local/bin\"".to_string()];
    if let Some(env_s) = remote_env_script.filter(|s| !s.trim().is_empty()) {
        let clean_env = validate_remote_path(env_s, "远端 GMXRC 脚本")?;
        remote_parts.push(format!("source {}", posix_shell_quote(&clean_env)));
    }
    if let Some(cd_stmt) = format_remote_cd(remote_workdir)? {
        remote_parts.push(cd_stmt);
    }
    let mut cmd_tokens = vec![posix_shell_quote(&spec.program)];
    cmd_tokens.extend(spec.args.iter().map(|a| posix_shell_quote(a)));
    remote_parts.push(cmd_tokens.join(" "));

    if spec.stdin.is_none() {
        ssh_args.push("bash -s".into());
        let script = format!("set -euo pipefail\n{}\n", remote_parts.join("\n"));
        return Ok(CommandSpec::new("ssh", ssh_args, &spec.description).with_stdin(Some(script)));
    }

    ssh_args.push(format!(
        "bash -lc {}",
        posix_shell_quote(&remote_parts.join(" && "))
    ));
    Ok(CommandSpec::new("ssh", ssh_args, &spec.description).with_stdin(spec.stdin.clone()))
}

/// Build an SSH command that pipes a fixed shell script via `bash -s` stdin.
pub fn build_ssh_script_command(
    host: &str,
    port: u16,
    username: &str,
    identity_file: Option<&str>,
    script: &str,
    description: &str,
) -> Result<CommandSpec, CoreError> {
    let mut ssh_args = build_ssh_base_args(host, port, username, identity_file)?;
    ssh_args.push("bash -s".into());
    Ok(CommandSpec::new("ssh", ssh_args, description).with_stdin(Some(script.to_string())))
}

/// Read-only remote cluster probe script via `bash -s` stdin:
/// detects scheduler (`slurm` / `sge` / `pbs` / `none`), `gmx` version, CPU threads, and GPUs.
pub fn build_remote_cluster_probe_cmd(
    host: &str,
    port: u16,
    username: &str,
    identity_file: Option<&str>,
    remote_env_script: Option<&str>,
) -> Result<CommandSpec, CoreError> {
    let mut lines = vec![
        "set -u".to_string(),
        "export PATH=\"$PATH:/usr/local/bin\"".to_string(),
    ];
    if let Some(env_s) = remote_env_script.filter(|s| !s.trim().is_empty()) {
        let clean = validate_remote_path(env_s, "远端 GMXRC 脚本")?;
        lines.push(format!("source {} 2>/dev/null || true", posix_shell_quote(&clean)));
    }
    lines.push(
        r#"SCHEDULER="none"
if command -v sbatch >/dev/null 2>&1 && command -v squeue >/dev/null 2>&1 && command -v scancel >/dev/null 2>&1; then
  SCHEDULER="slurm"
elif command -v qsub >/dev/null 2>&1 && command -v qstat >/dev/null 2>&1 && command -v qdel >/dev/null 2>&1; then
  if qstat -help 2>&1 | grep -qiE "Grid Engine|SGE|UGE"; then
    SCHEDULER="sge"
  else
    SCHEDULER="pbs"
  fi
fi
CPU_CORES="$(nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null || echo unknown)"
GPU_INFO="$(command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null | head -n 4 | paste -sd ';' - || echo none)"
GMX_BIN="$(command -v gmx || command -v gmx_mpi || command -v gmx_d || echo '')"
GMX_VER="not_found"
if [ -n "$GMX_BIN" ]; then
  GMX_VER="$("$GMX_BIN" --version 2>&1 | grep -m1 'GROMACS version' || echo 'detected')"
fi
echo "SCHEDULER=$SCHEDULER"
echo "CPU_CORES=$CPU_CORES"
echo "GPU_INFO=${GPU_INFO:-none}"
echo "GMX_BIN=${GMX_BIN:-none}"
echo "GMX_VERSION=$GMX_VER"
"#
        .to_string(),
    );
    build_ssh_script_command(
        host,
        port,
        username,
        identity_file,
        &lines.join("\n"),
        "只读探测远端集群调度器与硬件环境",
    )
}

/// Safe read-only remote directory listing command via `bash -s` stdin.
pub fn build_remote_list_dir_cmd(
    host: &str,
    port: u16,
    username: &str,
    identity_file: Option<&str>,
    remote_dir: &str,
) -> Result<CommandSpec, CoreError> {
    let cd_stmt = format_remote_cd(remote_dir)?
        .ok_or_else(|| CoreError::Validation("远端目录不能为空".into()))?;
    let script = format!(
        "set -euo pipefail\n{cd_stmt}\nfind . -maxdepth 1 -type f -printf '%f\\n' | sort | head -n 500\n"
    );
    build_ssh_script_command(
        host,
        port,
        username,
        identity_file,
        &script,
        "只读列出远端目录文件",
    )
}

/// Safe read-only bounded `tail -c` command for fetching remote `md.log` telemetry.
pub fn build_remote_tail_cmd(
    host: &str,
    port: u16,
    username: &str,
    identity_file: Option<&str>,
    remote_file: &str,
    max_bytes: u64,
) -> Result<CommandSpec, CoreError> {
    let clean_file = validate_remote_path(remote_file, "远端日志文件")?;
    validate_artifact_extension(&clean_file)?;
    let bounded = max_bytes.clamp(1024, MAX_REMOTE_TAIL_BYTES);
    let quoted_target = if let Some(rel) = clean_file.strip_prefix("~/") {
        format!("\"$HOME\"/{}", posix_shell_quote(rel))
    } else {
        posix_shell_quote(&clean_file)
    };
    let script = format!("set -euo pipefail\ntail -c {bounded} -- {quoted_target}\n");
    build_ssh_script_command(
        host,
        port,
        username,
        identity_file,
        &script,
        "只读有界拉取远端日志尾部",
    )
}

/// Build safe HPC scheduler submission command (`slurm` -> `sbatch`, `sge`/`pbs` -> `qsub`).
pub fn build_scheduler_submit_cmd(
    host: &str,
    port: u16,
    username: &str,
    identity_file: Option<&str>,
    scheduler: &str,
    remote_workdir: &str,
    script_filename: &str,
) -> Result<CommandSpec, CoreError> {
    let sched = normalize_scheduler(scheduler)?;
    if sched == "direct" {
        return Err(CoreError::Validation(
            "direct 模式不使用队列提交命令，请直接运行 SSH 作业".into(),
        ));
    }
    let clean_script = validate_remote_path(script_filename, "作业脚本文件名")?;
    if clean_script.starts_with('-') {
        return Err(CoreError::Validation("作业脚本名不得以 '-' 开头".into()));
    }
    let submit_bin = if sched == "slurm" { "sbatch" } else { "qsub" };
    let mut parts = vec!["set -euo pipefail".to_string()];
    if let Some(cd_stmt) = format_remote_cd(remote_workdir)? {
        parts.push(cd_stmt);
    }
    parts.push(format!("{submit_bin} -- {}", posix_shell_quote(&clean_script)));
    build_ssh_script_command(
        host,
        port,
        username,
        identity_file,
        &(parts.join("\n") + "\n"),
        &format!("提交 {sched} 队列作业 ({submit_bin})"),
    )
}

/// Build safe HPC scheduler status query command.
pub fn build_scheduler_status_cmd(
    host: &str,
    port: u16,
    username: &str,
    identity_file: Option<&str>,
    scheduler: &str,
    job_id: &str,
) -> Result<CommandSpec, CoreError> {
    let sched = normalize_scheduler(scheduler)?;
    let clean_id = validate_scheduler_job_id(job_id)?;
    let cmd = match sched {
        "slurm" => format!("squeue -j {}", posix_shell_quote(&clean_id)),
        "sge" => format!("qstat -j {}", posix_shell_quote(&clean_id)),
        "pbs" => format!("qstat {}", posix_shell_quote(&clean_id)),
        _ => {
            return Err(CoreError::Validation(
                "direct 模式不支持调度器队列状态查询".into(),
            ))
        }
    };
    let script = format!("set -euo pipefail\n{cmd}\n");
    build_ssh_script_command(
        host,
        port,
        username,
        identity_file,
        &script,
        &format!("查询 {sched} 作业状态 ({clean_id})"),
    )
}

/// Build safe HPC scheduler cancel command (`scancel` / `qdel`).
pub fn build_scheduler_cancel_cmd(
    host: &str,
    port: u16,
    username: &str,
    identity_file: Option<&str>,
    scheduler: &str,
    job_id: &str,
) -> Result<CommandSpec, CoreError> {
    let sched = normalize_scheduler(scheduler)?;
    let clean_id = validate_scheduler_job_id(job_id)?;
    let cmd = match sched {
        "slurm" => format!("scancel {}", posix_shell_quote(&clean_id)),
        "sge" | "pbs" => format!("qdel {}", posix_shell_quote(&clean_id)),
        _ => {
            return Err(CoreError::Validation(
                "direct 模式不支持调度器取消命令（需终止本地 SSH 代理并核查远端脱离进程）".into(),
            ))
        }
    };
    let script = format!("set -euo pipefail\n{cmd}\n");
    build_ssh_script_command(
        host,
        port,
        username,
        identity_file,
        &script,
        &format!("取消 {sched} 队列作业 ({clean_id})"),
    )
}

/// Build a safe `scp` command to pull a single allowlisted artifact into `local_work_dir`.
/// Returns `(CommandSpec, resolved_local_destination_path)`.
pub fn build_scp_pull_command(
    host: &str,
    port: u16,
    username: &str,
    identity_file: Option<&str>,
    remote_file: &str,
    local_work_dir: &Path,
    local_filename: &str,
) -> Result<(CommandSpec, PathBuf), CoreError> {
    let (clean_host, clean_user, clean_key) =
        validate_ssh_target(host, port, username, identity_file)?;
    let clean_remote = validate_remote_path(remote_file, "远端产物路径")?;
    validate_artifact_extension(&clean_remote)?;
    let dest = resolve_local_artifact_dest(local_work_dir, local_filename)?;

    let mut args = vec![
        "-P".into(),
        port.to_string(),
        "-o".into(),
        "BatchMode=yes".into(),
        "-o".into(),
        "ConnectTimeout=10".into(),
        "-o".into(),
        "StrictHostKeyChecking=yes".into(),
    ];
    if let Some(key) = clean_key {
        args.push("-i".into());
        args.push(key);
    }
    args.push(format!("{clean_user}@{clean_host}:{clean_remote}"));
    args.push(dest.display().to_string());

    Ok((
        CommandSpec::new("scp", args, &format!("安全拉取远端产物 {local_filename}")),
        dest,
    ))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SlurmJobConfig {
    pub job_name: String,
    pub partition: String,
    pub nodes: u32,
    pub ntasks_per_node: u32,
    pub cpus_per_task: u32,
    pub gpus: u32,
    pub walltime: String,
    pub remote_env_script: Option<String>,
    pub remote_workdir: String,
    pub commands: Vec<CommandSpec>,
}

pub fn build_slurm_sbatch_script(cfg: &SlurmJobConfig) -> String {
    let clean_directive = |s: &str| s.replace(['\r', '\n', '\0'], "_");
    let mut lines = vec![
        "#!/bin/bash".to_string(),
        format!("#SBATCH --job-name={}", clean_directive(&cfg.job_name)),
        format!("#SBATCH --partition={}", clean_directive(&cfg.partition)),
        format!("#SBATCH --nodes={}", cfg.nodes.max(1)),
        format!("#SBATCH --ntasks-per-node={}", cfg.ntasks_per_node.max(1)),
        format!("#SBATCH --cpus-per-task={}", cfg.cpus_per_task.max(1)),
        format!("#SBATCH --time={}", clean_directive(&cfg.walltime)),
        "#SBATCH --output=slurm-%j.out".to_string(),
        "#SBATCH --error=slurm-%j.err".to_string(),
    ];
    if cfg.gpus > 0 {
        lines.push(format!("#SBATCH --gres=gpu:{}", cfg.gpus));
    }
    lines.push("set -euo pipefail".to_string());
    if let Some(env_s) = cfg
        .remote_env_script
        .as_deref()
        .filter(|s| !s.trim().is_empty())
    {
        lines.push(format!("source {}", posix_shell_quote(env_s.trim())));
    }
    if !cfg.remote_workdir.trim().is_empty() {
        lines.push(format!("cd -- {}", posix_shell_quote(cfg.remote_workdir.trim())));
    }
    for cmd in &cfg.commands {
        let mut tokens = vec![posix_shell_quote(&cmd.program)];
        tokens.extend(cmd.args.iter().map(|a| posix_shell_quote(a)));
        lines.push(tokens.join(" "));
    }
    lines.join("\n") + "\n"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_wsl_and_ssh_quoting_blocks_injection() {
        let spec = CommandSpec::new(
            "gmx",
            vec!["grompp".into(), "-c".into(), "bad; rm -rf /".into()],
            "grompp",
        );
        let fake_win_path = ["F", ":", "\\dir\\run 1"].concat();
        let wsl = build_wsl_command(
            "Ubuntu",
            "/usr/local/gromacs",
            None,
            &spec,
            Some(&fake_win_path),
        )
        .unwrap();
        assert_eq!(wsl.program, "wsl");
        assert_eq!(wsl.args[3], "bash");
        assert_eq!(wsl.args[4], "-s");
        let script = wsl.stdin.unwrap();
        assert!(script.contains("'bad; rm -rf /'"));
        assert!(script.contains("'/mnt/f/dir/run 1'"));
        assert!(script.contains("\"$PATH\""));

        let ssh = build_ssh_command(
            "compute.example.org",
            2222,
            "user1",
            Some("~/.ssh/id_ed25519"),
            Some("/opt/gmx/GMXRC"),
            "/scratch/sim 1",
            &spec,
        )
        .unwrap();
        assert_eq!(ssh.program, "ssh");
        assert!(ssh.args.contains(&"user1@compute.example.org".to_string()));
        assert!(ssh.args.contains(&"bash -s".to_string()));
        assert!(ssh.stdin.unwrap().contains("'bad; rm -rf /'"));
    }

    #[test]
    fn test_remote_cluster_probe_and_scheduler_injection_guards() {
        let probe = build_remote_cluster_probe_cmd(
            "hpc.example.org",
            22,
            "alice",
            None,
            Some("/opt/gmx/GMXRC"),
        )
        .unwrap();
        assert!(probe.args.contains(&"bash -s".to_string()));
        let stdin = probe.stdin.unwrap();
        assert!(stdin.contains("sbatch") && stdin.contains("qstat"));

        assert!(build_scheduler_cancel_cmd("hpc.example.org", 22, "alice", None, "slurm", "12345").is_ok());
        assert!(build_scheduler_cancel_cmd("hpc.example.org", 22, "alice", None, "sge", "9876").is_ok());
        assert!(build_scheduler_cancel_cmd("hpc.example.org", 22, "alice", None, "pbs", "42[1]").is_ok());
        assert!(build_scheduler_cancel_cmd("hpc.example.org", 22, "alice", None, "slurm", "123; rm -rf /").is_err());
        assert!(build_scheduler_cancel_cmd("hpc.example.org", 22, "alice", None, "slurm", "-u all").is_err());
        assert!(build_scheduler_cancel_cmd("hpc.example.org", 22, "alice", None, "direct", "123").is_err());
    }

    #[test]
    fn test_scp_pull_validates_extension_and_traversal() {
        let dir = std::env::temp_dir().join(format!("gmx_scp_test_{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);

        let (cmd, dest) = build_scp_pull_command(
            "hpc.example.org",
            2222,
            "alice",
            None,
            "/scratch/run1/md.log",
            &dir,
            "md.log",
        )
        .unwrap();
        assert_eq!(cmd.program, "scp");
        assert!(cmd.args.contains(&"StrictHostKeyChecking=yes".to_string()));
        assert!(dest.ends_with("md.log"));

        // Reject traversal in remote path and local filename
        assert!(build_scp_pull_command("hpc.example.org", 22, "alice", None, "/scratch/../../etc/shadow", &dir, "md.log").is_err());
        assert!(build_scp_pull_command("hpc.example.org", 22, "alice", None, "/scratch/md.log", &dir, "../evil.log").is_err());
        // Reject disallowed extensions
        assert!(build_scp_pull_command("hpc.example.org", 22, "alice", None, "/scratch/evil.sh", &dir, "evil.sh").is_err());
        assert!(build_scp_pull_command("hpc.example.org", 22, "alice", None, "/scratch/md.log", &dir, "md.exe").is_err());
        // Reject tail of non-allowlisted file
        assert!(build_remote_tail_cmd("hpc.example.org", 22, "alice", None, "/etc/passwd", 4096).is_err());
        assert!(build_remote_tail_cmd("hpc.example.org", 22, "alice", None, "/scratch/md.log", 999_999_999).is_ok());

        // Backup-before-overwrite test
        let existing = dir.join("md.log");
        std::fs::write(&existing, "old content").unwrap();
        let bak = backup_before_overwrite(&existing).unwrap().unwrap();
        assert!(bak.is_file());
        assert_eq!(std::fs::read_to_string(&bak).unwrap(), "old content");

        let _ = std::fs::remove_dir_all(&dir);
    }
}

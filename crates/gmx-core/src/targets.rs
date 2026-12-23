use regex::Regex;
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

use crate::runner::CommandSpec;
use crate::text::validate_cli_arg;
use crate::CoreError;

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
        scheduler: String, // "direct" | "slurm" | "pbs"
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

/// POSIX 单引号安全转义（等价于 Python shlex.quote）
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
        let rest = caps.get(2).map(|m| m.as_str().trim_start_matches('/')).unwrap_or("");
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
            vec!["-d".into(), distro.to_string(), "--".into(), "bash".into(), "-s".into()],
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

pub fn build_ssh_command(
    host: &str,
    port: u16,
    username: &str,
    identity_file: Option<&str>,
    remote_env_script: Option<&str>,
    remote_workdir: &str,
    spec: &CommandSpec,
) -> Result<CommandSpec, CoreError> {
    let host = host.trim();
    let username = username.trim();
    if host.is_empty() || host.starts_with('-')
        || !host.bytes().all(|b| b.is_ascii_alphanumeric() || b".-:".contains(&b))
        || username.is_empty() || username.starts_with('-')
        || !username.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        || port == 0
    {
        return Err(CoreError::Validation("SSH 主机、用户名或端口无效".into()));
    }
    let mut ssh_args = vec![
        "-p".into(),
        port.to_string(),
        "-o".into(),
        "BatchMode=yes".into(),
        "-o".into(),
        "ConnectTimeout=10".into(),
        "-o".into(),
        "StrictHostKeyChecking=yes".into(),
    ];
    if let Some(key) = identity_file.filter(|k| !k.trim().is_empty()) {
        ssh_args.push("-i".into());
        ssh_args.push(key.trim().to_string());
    }
    ssh_args.push(format!("{username}@{host}"));

    let mut remote_parts = Vec::new();
    if let Some(env_s) = remote_env_script.filter(|s| !s.trim().is_empty()) {
        remote_parts.push(format!("source {}", posix_shell_quote(env_s.trim())));
    }
    let remote_workdir = remote_workdir.trim();
    if remote_workdir == "~" {
        remote_parts.push("cd -- \"$HOME\"".into());
    } else if let Some(relative) = remote_workdir.strip_prefix("~/") {
        remote_parts.push(format!("cd -- \"$HOME\"/{}", posix_shell_quote(relative)));
    } else if !remote_workdir.is_empty() {
        remote_parts.push(format!("cd -- {}", posix_shell_quote(remote_workdir)));
    }
    let mut cmd_tokens = vec![posix_shell_quote(&spec.program)];
    cmd_tokens.extend(spec.args.iter().map(|a| posix_shell_quote(a)));
    remote_parts.push(cmd_tokens.join(" "));

    ssh_args.push(format!("bash -lc {}", posix_shell_quote(&remote_parts.join(" && "))));

    Ok(CommandSpec::new("ssh", ssh_args, &spec.description).with_stdin(spec.stdin.clone()))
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
    if let Some(env_s) = cfg.remote_env_script.as_deref().filter(|s| !s.trim().is_empty()) {
        lines.push(format!("source {}", posix_shell_quote(env_s.trim())));
    }
    if !cfg.remote_workdir.trim().is_empty() {
        lines.push(format!("cd {}", posix_shell_quote(cfg.remote_workdir.trim())));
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
        let wsl = build_wsl_command("Ubuntu", "/usr/local/gromacs", None, &spec, Some(&fake_win_path)).unwrap();
        assert_eq!(wsl.program, "wsl");
        assert_eq!(wsl.args[3], "bash");
        assert_eq!(wsl.args[4], "-s");
        let script = wsl.stdin.unwrap();
        assert!(script.contains("'bad; rm -rf /'"));
        assert!(script.contains("'/mnt/f/dir/run 1'"));
        assert!(script.contains("\"$PATH\""));

        let ssh = build_ssh_command("compute.example.org", 2222, "user1", Some("~/.ssh/id_ed25519"), Some("/opt/gmx/GMXRC"), "/scratch/sim 1", &spec).unwrap();
        assert_eq!(ssh.program, "ssh");
        assert!(ssh.args.contains(&"user1@compute.example.org".to_string()));
    }
}

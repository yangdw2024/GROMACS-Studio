use crate::runner::CommandSpec;
use crate::targets::{build_ssh_command, build_wsl_command, ExecutionTarget};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, VecDeque};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex, MutexGuard};

fn lock_unpoisoned<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn is_safe_job_id(id: &str) -> bool {
    !id.is_empty()
        && !id.contains("..")
        && !id.contains('/')
        && !id.contains('\\')
        && !id.contains('\0')
}

/// RAII guard guaranteeing a running job transitions out of `Running`/`Cancelling` even on panic.
struct ActiveRunGuard {
    job: Arc<Mutex<Job>>,
    finished: bool,
}

impl Drop for ActiveRunGuard {
    fn drop(&mut self) {
        if !self.finished {
            let mut job = lock_unpoisoned(&self.job);
            if matches!(job.snapshot.status, JobStatus::Running | JobStatus::Cancelling) {
                job.snapshot.status = JobStatus::Failed;
                job.snapshot.finished_at = Some(Utc::now().to_rfc3339());
                if job.snapshot.error.is_none() {
                    job.snapshot.error = Some("Job task terminated unexpectedly; cleaned up by ActiveRunGuard.".into());
                }
                job.cancel = None;
                if let Some(ref dir) = job.state_dir {
                    persist_snapshot(dir, &job.snapshot);
                }
            }
        }
    }
}
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::oneshot;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JobStatus {
    Running,
    Cancelling,
    Succeeded,
    Failed,
    Cancelled,
    ConnectionLost,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobLog {
    pub sequence: u64,
    pub stream: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobSnapshot {
    pub id: String,
    pub status: JobStatus,
    pub target: String,
    pub work_dir: String,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub stage: usize,
    pub steps: Vec<String>,
    pub exit_code: Option<i32>,
    pub error: Option<String>,
    pub latest_step: Option<u64>,
    pub convergence: Option<String>,
    pub log_tail: VecDeque<JobLog>,
    pub report_path: Option<PathBuf>,
    pub report_error: Option<String>,
}

#[derive(Debug)]
struct Job {
    snapshot: JobSnapshot,
    cancel: Option<oneshot::Sender<()>>,
    sequence: u64,
    state_dir: Option<PathBuf>,
}

#[derive(Debug, Clone, Default)]
pub struct Jobs {
    registry: Arc<Mutex<BTreeMap<String, Arc<Mutex<Job>>>>>,
    report_dir: Option<PathBuf>,
    state_dir: Option<PathBuf>,
}

impl Jobs {
    pub fn with_report_dir(report_dir: Option<PathBuf>) -> Result<Self, String> {
        let report_dir = report_dir
            .map(|path| -> Result<PathBuf, String> {
                let path = path
                    .canonicalize()
                    .map_err(|e| format!("Report directory: {e}"))?;
                if !path.is_dir() {
                    return Err("Report path must be an existing directory".into());
                }
                Ok(path)
            })
            .transpose()?;
        let state_dir = report_dir.clone();
        Ok(Self {
            report_dir,
            state_dir,
            ..Self::default()
        })
    }

    pub fn with_dirs(
        report_dir: Option<PathBuf>,
        state_dir: Option<PathBuf>,
    ) -> Result<Self, String> {
        let mut jobs = Self::with_report_dir(report_dir)?;
        if let Some(dir) = state_dir {
            std::fs::create_dir_all(&dir).map_err(|e| format!("State directory: {e}"))?;
            jobs.state_dir = Some(dir);
        }
        Ok(jobs)
    }

    pub fn submit(
        &self,
        target: ExecutionTarget,
        work_dir: String,
        commands: Vec<CommandSpec>,
    ) -> Result<String, String> {
        if commands.is_empty() {
            return Err("No job steps were provided".into());
        }
        let (kind, directory, local_dir) = match &target {
            ExecutionTarget::Local { .. } => {
                let path = std::path::absolute(&work_dir).map_err(|e| format!("Workspace: {e}"))?;
                if !path.is_dir() {
                    return Err("Workspace must be a directory".into());
                }
                ("local", work_dir.clone(), Some(path))
            }
            ExecutionTarget::Wsl2 { .. } => ("wsl", work_dir.clone(), None),
            ExecutionTarget::LinuxSsh { remote_workdir, .. } => {
                ("ssh", remote_workdir.clone(), None)
            }
        };
        if directory.trim().is_empty() {
            return Err("Select a workspace before submitting a job".into());
        }
        let steps = commands
            .iter()
            .map(|spec| spec.description.clone())
            .collect();
        let prepared: Vec<_> = commands
            .into_iter()
            .map(|spec| prepare(&target, &work_dir, spec))
            .collect::<Result<_, _>>()?;
        let mut registry = lock_unpoisoned(&self.registry);
        if registry.values().any(|job| {
            matches!(
                lock_unpoisoned(job).snapshot.status,
                JobStatus::Running | JobStatus::Cancelling
            )
        }) {
            return Err("A job is already active in this session".into());
        }
        while registry.len() >= 32 {
            registry.pop_first();
        }
        let id = format!(
            "{}-{}",
            Utc::now().format("%Y%m%dT%H%M%S%.9f"),
            std::process::id()
        );
        let (sender, receiver) = oneshot::channel();
        let job = Arc::new(Mutex::new(Job {
            snapshot: JobSnapshot {
                id: id.clone(),
                status: JobStatus::Running,
                target: kind.into(),
                work_dir: directory,
                started_at: Utc::now().to_rfc3339(),
                finished_at: None,
                stage: 0,
                steps,
                exit_code: None,
                error: None,
                latest_step: None,
                convergence: None,
                log_tail: VecDeque::new(),
                report_path: None,
                report_error: None,
            },
            cancel: Some(sender),
            sequence: 0,
            state_dir: self.state_dir.clone(),
        }));
        if let Some(ref dir) = self.state_dir {
            persist_snapshot(dir, &lock_unpoisoned(&job).snapshot);
        }
        registry.insert(id.clone(), job.clone());
        tokio::spawn(run(
            job,
            prepared,
            local_dir,
            receiver,
            kind,
            self.report_dir.clone(),
        ));
        Ok(id)
    }

    pub fn status(&self, id: &str) -> Result<JobSnapshot, String> {
        if !is_safe_job_id(id) {
            return Err("Invalid job ID".into());
        }
        if let Ok(handle) = self.find(id) {
            return Ok(lock_unpoisoned(&handle).snapshot.clone());
        }
        if let Some(ref dir) = self.state_dir {
            if let Some(snapshot) = load_snapshot_from_disk(dir, id) {
                return Ok(snapshot);
            }
        }
        Err("Unknown job ID".into())
    }

    pub fn list(&self) -> Vec<JobSnapshot> {
        let mut map: BTreeMap<String, JobSnapshot> = BTreeMap::new();
        if let Some(ref dir) = self.state_dir {
            if let Ok(entries) = std::fs::read_dir(dir) {
                for entry in entries.flatten() {
                    if entry.path().is_dir() {
                        if let Some(id) = entry.file_name().to_str() {
                            if let Some(snap) = load_snapshot_from_disk(dir, id) {
                                map.insert(id.to_string(), snap);
                            }
                        }
                    }
                }
            }
        }
        let registry = lock_unpoisoned(&self.registry);
        for (id, job) in registry.iter() {
            map.insert(id.clone(), lock_unpoisoned(job).snapshot.clone());
        }
        map.into_values().collect()
    }

    pub fn logs_since(&self, id: &str, after_sequence: u64) -> Result<Vec<JobLog>, String> {
        if !is_safe_job_id(id) {
            return Err("Invalid job ID".into());
        }
        if let Some(ref dir) = self.state_dir {
            let log_path = dir.join(id).join("logs.jsonl");
            if log_path.is_file() {
                if let Ok(content) = crate::text::read_text_file_bounded(&log_path, crate::text::MAX_TEXT_READ_BYTES) {
                    let logs: Vec<JobLog> = content
                        .lines()
                        .filter_map(|line| serde_json::from_str::<JobLog>(line).ok())
                        .filter(|entry| entry.sequence > after_sequence)
                        .collect();
                    return Ok(logs);
                }
            }
        }
        let handle = self.find(id)?;
        let job = lock_unpoisoned(&handle);
        Ok(job
            .snapshot
            .log_tail
            .iter()
            .filter(|entry| entry.sequence > after_sequence)
            .cloned()
            .collect())
    }

    pub fn cancel(&self, id: &str) -> Result<(), String> {
        let handle = self.find(id)?;
        let mut job = lock_unpoisoned(&handle);
        let sender = job.cancel.take().ok_or("Job is no longer cancellable")?;
        sender.send(()).map_err(|_| "Job has already exited")?;
        job.snapshot.status = JobStatus::Cancelling;
        Ok(())
    }

    fn find(&self, id: &str) -> Result<Arc<Mutex<Job>>, String> {
        lock_unpoisoned(&self.registry)
            .get(id)
            .cloned()
            .ok_or_else(|| "Unknown job ID".into())
    }
}

fn prepare(
    target: &ExecutionTarget,
    work_dir: &str,
    spec: CommandSpec,
) -> Result<CommandSpec, String> {
    match target {
        ExecutionTarget::Local { .. } => Ok(spec),
        ExecutionTarget::Wsl2 {
            distro,
            gromacs_root,
            env_script,
        } => build_wsl_command(
            distro,
            gromacs_root,
            env_script.as_deref(),
            &spec,
            Some(work_dir),
        )
        .map_err(|e| e.to_string()),
        ExecutionTarget::LinuxSsh {
            host,
            port,
            username,
            identity_file,
            remote_env_script,
            remote_workdir,
            scheduler,
            ..
        } => {
            if scheduler != "direct" {
                return Err("Only direct SSH execution is implemented".into());
            }
            build_ssh_command(
                host,
                *port,
                username,
                identity_file.as_deref(),
                remote_env_script.as_deref(),
                remote_workdir,
                &spec,
            )
            .map_err(|e| e.to_string())
        }
    }
}

async fn run(
    job: Arc<Mutex<Job>>,
    commands: Vec<CommandSpec>,
    local_dir: Option<PathBuf>,
    mut cancel: oneshot::Receiver<()>,
    kind: &str,
    report_dir: Option<PathBuf>,
) {
    let mut guard = ActiveRunGuard {
        job: job.clone(),
        finished: false,
    };
    let mut result = (JobStatus::Succeeded, Some(0), None);
    for (index, spec) in commands.into_iter().enumerate() {
        if cancel.try_recv().is_ok() {
            let note = if kind == "local" {
                None
            } else {
                Some("已终止本地 WSL/SSH 代理进程；若远端已启动脱离会话的作业，请登录远端核查。".into())
            };
            result = (JobStatus::Cancelled, None, note);
            break;
        }
        {
            let mut state = lock_unpoisoned(&job);
            state.snapshot.stage = index + 1;
            state.snapshot.latest_step = None;
        }
        push_log(&job, "system", spec.description.clone());
        let mut command = Command::new(&spec.program);
        command
            .args(&spec.args)
            .stdin(if spec.stdin.is_some() {
                Stdio::piped()
            } else {
                Stdio::null()
            })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        if let Some(dir) = &local_dir {
            command.current_dir(dir);
        }
        #[cfg(windows)]
        command.creation_flags(0x08000000);
        let mut child = match command.spawn() {
            Ok(child) => child,
            Err(error) => {
                result = (
                    JobStatus::Failed,
                    None,
                    Some(format!("{}: {error}", spec.program)),
                );
                break;
            }
        };
        if let (Some(mut stdin), Some(input)) = (child.stdin.take(), spec.stdin) {
            tokio::spawn(async move {
                let _ = stdin.write_all(input.as_bytes()).await;
            });
        }
        let mut readers = Vec::new();
        if let Some(pipe) = child.stdout.take() {
            readers.push(tokio::spawn(read_log(job.clone(), "stdout", pipe)));
        }
        if let Some(pipe) = child.stderr.take() {
            readers.push(tokio::spawn(read_log(job.clone(), "stderr", pipe)));
        }
        result = tokio::select! {
            biased;
            _ = &mut cancel => match child.kill().await {
                Ok(()) => (
                    JobStatus::Cancelled,
                    None,
                    if kind == "local" {
                        None
                    } else {
                        Some("已终止本地 WSL/SSH 代理进程；若远端已启动脱离会话的作业，请登录远端核查。".into())
                    },
                ),
                Err(e) => (JobStatus::Failed, None, Some(format!("Cancellation failed: {e}"))),
            },
            exit = child.wait() => match exit {
                Ok(status) if status.success() => (JobStatus::Succeeded, status.code(), None),
                Ok(status) if kind == "ssh" && status.code() == Some(255) => (
                    JobStatus::ConnectionLost, status.code(),
                    Some("SSH exited with code 255. Verify the job on the remote host.".into()),
                ),
                Ok(status) => (JobStatus::Failed, status.code(), Some(format!("{}: {status}", spec.description))),
                Err(e) => (JobStatus::Failed, None, Some(e.to_string())),
            },
        };
        for mut reader in readers {
            if tokio::time::timeout(Duration::from_secs(1), &mut reader)
                .await
                .is_err()
            {
                reader.abort();
                push_log(
                    &job,
                    "system",
                    "Log pipe remained open after process exit".into(),
                );
            }
        }
        if result.0 != JobStatus::Succeeded {
            break;
        }
    }
    let mut job_state = lock_unpoisoned(&job);
    job_state.snapshot.status = result.0;
    job_state.snapshot.exit_code = result.1;
    job_state.snapshot.error = result.2;
    job_state.snapshot.finished_at = Some(Utc::now().to_rfc3339());
    job_state.cancel = None;
    if let Some(dir) = report_dir {
        let path = dir.join(format!("{}.json", job_state.snapshot.id));
        job_state.snapshot.report_path = Some(path.clone());
        if let Err(error) = write_report(&job_state.snapshot, &path) {
            job_state.snapshot.report_path = None;
            job_state.snapshot.report_error = Some(error.to_string());
        }
    }
    if let Some(ref dir) = job_state.state_dir {
        persist_snapshot(dir, &job_state.snapshot);
    }
    guard.finished = true;
}

pub fn execution_report(job: &JobSnapshot) -> serde_json::Value {
    serde_json::json!({
        "execution": job,
        "scientific_validation": "not_performed",
        "log_scope": "bounded stdout/stderr tail; inspect the GROMACS output files for scientific analysis"
    })
}

fn write_report(job: &JobSnapshot, path: &std::path::Path) -> std::io::Result<()> {
    use std::io::Write;
    let bytes = serde_json::to_vec_pretty(&execution_report(job))?;
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)?;
    file.write_all(&bytes)?;
    file.sync_all()
}

async fn read_log(job: Arc<Mutex<Job>>, stream: &'static str, pipe: impl AsyncRead + Unpin) {
    let mut reader = BufReader::new(pipe);
    let mut bytes = Vec::new();
    while let Ok(chunk) = reader.fill_buf().await {
        if chunk.is_empty() {
            break;
        }
        let delimiter = chunk.iter().position(|byte| matches!(byte, b'\r' | b'\n'));
        let end = delimiter.unwrap_or(chunk.len());
        bytes.extend_from_slice(&chunk[..end.min(4096 - bytes.len())]);
        reader.consume(end + usize::from(delimiter.is_some()));
        if delimiter.is_some() {
            emit_log_line(&job, stream, &bytes);
            bytes.clear();
        }
    }
    emit_log_line(&job, stream, &bytes);
}

fn emit_log_line(job: &Mutex<Job>, stream: &'static str, bytes: &[u8]) {
    let line = String::from_utf8_lossy(bytes);
    if !line.trim().is_empty() {
        push_log(job, stream, line.into_owned());
    }
}

fn parse_gromacs_step(text: &str) -> Option<u64> {
    let trimmed = text.trim_start();
    if let Some(rest) = trimmed.strip_prefix("step ") {
        return rest
            .split_whitespace()
            .next()
            .and_then(|s| s.trim_end_matches([',', ':']).parse().ok());
    }
    if let Some(rest) = trimmed.strip_prefix("Step=") {
        return rest
            .split_whitespace()
            .next()
            .and_then(|s| s.trim_end_matches([',', ':']).parse().ok());
    }
    None
}

fn detect_convergence(text: &str) -> Option<String> {
    let trimmed = text.trim();
    if trimmed.contains("converged to Fmax") && !trimmed.contains("did not converge") {
        return Some(format!("converged: {trimmed}"));
    }
    if trimmed.contains("did not converge to Fmax")
        || trimmed.contains("reached the maximum number of steps before the forces")
    {
        return Some(format!("not_converged: {trimmed}"));
    }
    None
}

fn persist_snapshot(state_dir: &Path, snapshot: &JobSnapshot) {
    let job_dir = state_dir.join(&snapshot.id);
    if std::fs::create_dir_all(&job_dir).is_ok() {
        if let Ok(json) = serde_json::to_string_pretty(snapshot) {
            let _ = std::fs::write(job_dir.join("snapshot.json"), json);
        }
    }
}

fn append_log_line(state_dir: &Path, id: &str, entry: &JobLog) {
    let job_dir = state_dir.join(id);
    if std::fs::create_dir_all(&job_dir).is_ok() {
        if let Ok(mut file) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(job_dir.join("logs.jsonl"))
        {
            if let Ok(line) = serde_json::to_string(entry) {
                let _ = writeln!(file, "{line}");
            }
        }
    }
}

fn load_snapshot_from_disk(state_dir: &Path, id: &str) -> Option<JobSnapshot> {
    let path = state_dir.join(id).join("snapshot.json");
    let content = std::fs::read_to_string(path).ok()?;
    let mut snap: JobSnapshot = serde_json::from_str(&content).ok()?;
    // Reconcile orphaned running/cancelling jobs from a previous process
    if matches!(snap.status, JobStatus::Running | JobStatus::Cancelling) && snap.finished_at.is_none() {
        snap.status = JobStatus::ConnectionLost;
        snap.finished_at = Some(Utc::now().to_rfc3339());
        if snap.error.is_none() {
            snap.error = Some("Process exited or restarted before job completion; reconciled from disk.".into());
        }
    }
    Some(snap)
}

fn push_log(job: &Mutex<Job>, stream: &'static str, text: String) {
    let mut job = lock_unpoisoned(job);
    if let Some(step) = parse_gromacs_step(&text) {
        job.snapshot.latest_step = Some(step);
    }
    if let Some(conv) = detect_convergence(&text) {
        job.snapshot.convergence = Some(conv);
    }
    job.sequence += 1;
    let sequence = job.sequence;
    let entry = JobLog {
        sequence,
        stream: stream.to_string(),
        text,
    };
    if let Some(ref dir) = job.state_dir {
        append_log_line(dir, &job.snapshot.id, &entry);
    }
    let tail = &mut job.snapshot.log_tail;
    if tail.len() == 128 {
        tail.pop_front();
    }
    tail.push_back(entry);
    if let Some(ref dir) = job.state_dir {
        persist_snapshot(dir, &job.snapshot);
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[tokio::test]
    async fn cancellation_stops_pipeline_and_preserves_live_output() {
        let jobs = Jobs::default();
        let cmd = CommandSpec::new(
            "powershell.exe",
            vec![
                "-NoProfile".into(),
                "-Command".into(),
                "[Console]::Error.Write('step 42' + [char]13); Start-Sleep -Seconds 25".into(),
            ],
            "long step",
        );
        let next = CommandSpec::new(
            "powershell.exe",
            vec!["-NoProfile".into()],
            "must not start",
        );
        let dir = std::env::current_dir().unwrap().display().to_string();
        let id = jobs
            .submit(
                ExecutionTarget::default(),
                dir.clone(),
                vec![cmd.clone(), next],
            )
            .unwrap();
        assert!(jobs
            .submit(ExecutionTarget::default(), dir, vec![cmd])
            .is_err());
        tokio::time::timeout(Duration::from_secs(10), async {
            while jobs.status(&id).unwrap().latest_step != Some(42) {
                tokio::time::sleep(Duration::from_millis(15)).await;
            }
            jobs.cancel(&id).unwrap();
            loop {
                let snapshot = jobs.status(&id).unwrap();
                if snapshot.finished_at.is_some() {
                    assert_eq!(snapshot.status, JobStatus::Cancelled);
                    assert_eq!(snapshot.stage, 1);
                    break;
                }
                tokio::time::sleep(Duration::from_millis(15)).await;
            }
        })
        .await
        .unwrap();
    }

    #[test]
    fn parses_md_and_em_step_progress_and_convergence() {
        assert_eq!(parse_gromacs_step("step 20, remaining wall clock time: 0 s"), Some(20));
        assert_eq!(parse_gromacs_step("step 42"), Some(42));
        assert_eq!(
            parse_gromacs_step("Step=   20, Dmax= 2.3e-02 nm, Epot= -1.86637e+04 Fmax= 8.08638e+03, atom= 7"),
            Some(20)
        );
        assert_eq!(parse_gromacs_step("Reading file em.tpr"), None);

        assert!(detect_convergence("Steepest Descents converged to Fmax < 10 in 123 steps")
            .unwrap()
            .starts_with("converged:"));
        assert!(detect_convergence("Steepest Descents did not converge to Fmax < 10 in 21 steps.")
            .unwrap()
            .starts_with("not_converged:"));
    }

    #[test]
    fn persisted_jobs_reconcile_orphaned_running_state() {
        let dir = std::env::temp_dir().join(format!("gmx_jobs_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let jobs = Jobs::with_dirs(None, Some(dir.clone())).unwrap();
        let snap = JobSnapshot {
            id: "orphan-1".into(),
            status: JobStatus::Running,
            target: "local".into(),
            work_dir: ".".into(),
            started_at: Utc::now().to_rfc3339(),
            finished_at: None,
            stage: 1,
            steps: vec!["mdrun".into()],
            exit_code: None,
            error: None,
            latest_step: Some(10),
            convergence: None,
            log_tail: VecDeque::new(),
            report_path: None,
            report_error: None,
        };
        persist_snapshot(&dir, &snap);
        let loaded = jobs.status("orphan-1").unwrap();
        assert_eq!(loaded.status, JobStatus::ConnectionLost);
        assert!(loaded.finished_at.is_some());
        assert_eq!(jobs.list().len(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }
}

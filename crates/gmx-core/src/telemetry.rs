use regex::Regex;
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::OnceLock;

use crate::runner::CommandSpec;
use crate::text::{decode_text_bytes, validate_cli_arg, validate_fs_path, validate_gmx_executable_path};
use crate::CoreError;

/// Maximum bytes read per incremental telemetry poll (4 MiB).
pub const MAX_TELEMETRY_CHUNK_BYTES: u64 = 4 * 1024 * 1024;
/// Maximum number of time-series points retained in a telemetry snapshot.
pub const MAX_TELEMETRY_POINTS: usize = 2000;
/// Maximum bytes accepted from remote bounded tail fetches (1 MiB).
pub const MAX_REMOTE_TAIL_BYTES: u64 = 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum TelemetrySeverity {
    Info,
    Warning,
    Critical,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TelemetryAlert {
    pub code: String,
    pub severity: TelemetrySeverity,
    pub message: String,
    pub recommendation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TelemetryPoint {
    pub step: u64,
    pub time_ps: f64,
    pub potential: Option<f64>,
    pub kinetic: Option<f64>,
    pub total_energy: Option<f64>,
    pub temperature: Option<f64>,
    pub pressure: Option<f64>,
    pub volume: Option<f64>,
    pub density: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MdTelemetrySnapshot {
    pub file_path: String,
    pub file_size: u64,
    pub read_from_offset: u64,
    pub next_offset: u64,
    pub truncated: bool,
    pub reset_detected: bool,
    pub mode: String, // "em" | "md" | "unknown"
    pub latest_step: Option<u64>,
    pub latest_time_ps: Option<f64>,
    pub potential: Option<f64>,
    pub kinetic: Option<f64>,
    pub total_energy: Option<f64>,
    pub temperature: Option<f64>,
    pub pressure: Option<f64>,
    pub volume: Option<f64>,
    pub density: Option<f64>,
    pub fmax: Option<f64>,
    pub performance_ns_per_day: Option<f64>,
    pub performance_hours_per_ns: Option<f64>,
    pub eta_text: Option<String>,
    pub lincs_warning_count: usize,
    pub has_non_finite: bool,
    pub has_fatal_error: bool,
    pub finished: bool,
    pub converged: Option<bool>,
    pub series: Vec<TelemetryPoint>,
    pub alerts: Vec<TelemetryAlert>,
}

impl MdTelemetrySnapshot {
    pub fn empty(file_path: &str) -> Self {
        Self {
            file_path: file_path.to_string(),
            file_size: 0,
            read_from_offset: 0,
            next_offset: 0,
            truncated: false,
            reset_detected: false,
            mode: "unknown".to_string(),
            latest_step: None,
            latest_time_ps: None,
            potential: None,
            kinetic: None,
            total_energy: None,
            temperature: None,
            pressure: None,
            volume: None,
            density: None,
            fmax: None,
            performance_ns_per_day: None,
            performance_hours_per_ns: None,
            eta_text: None,
            lincs_warning_count: 0,
            has_non_finite: false,
            has_fatal_error: false,
            finished: false,
            converged: None,
            series: Vec::new(),
            alerts: Vec::new(),
        }
    }
}

fn push_alert(
    alerts: &mut Vec<TelemetryAlert>,
    code: &str,
    severity: TelemetrySeverity,
    message: &str,
    recommendation: &str,
) {
    alerts.push(TelemetryAlert {
        code: code.to_string(),
        severity,
        message: message.to_string(),
        recommendation: recommendation.to_string(),
    });
}

fn parse_f64_token(raw: &str) -> Option<f64> {
    let v = raw.trim().parse::<f64>().ok()?;
    if v.is_finite() {
        Some(v)
    } else {
        None
    }
}

fn is_non_finite_line(line: &str) -> bool {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return false;
    }
    static BENIGN_RF_RE: OnceLock<Regex> = OnceLock::new();
    let benign_rf_re = BENIGN_RF_RE.get_or_init(|| {
        Regex::new(r"(?i)^\s*epsilon[-_]rf\s*=\s*inf\b").unwrap_or_else(|_| unreachable!())
    });
    if benign_rf_re.is_match(trimmed) {
        return false;
    }
    static NON_FINITE_RE: OnceLock<Regex> = OnceLock::new();
    let re = NON_FINITE_RE.get_or_init(|| {
        Regex::new(r"(?i)(?:^|[^A-Za-z])[-+]?(?:nan|inf)(?:$|[^A-Za-z])")
            .unwrap_or_else(|_| unreachable!())
    });
    re.is_match(trimmed)
}

/// Split a fixed-width GROMACS Energies table header/value row into 15-char (or whitespace) columns.
fn split_energy_header_columns(line: &str) -> Vec<String> {
    // GROMACS writes energy headers in 15-char fields (sometimes 12-16 chars).
    // Two-or-more spaces cleanly separate column names like "Total Energy" or "Kinetic En.".
    static MULTI_SPACE_RE: OnceLock<Regex> = OnceLock::new();
    let re = MULTI_SPACE_RE
        .get_or_init(|| Regex::new(r"\s{2,}").unwrap_or_else(|_| unreachable!()));
    re.split(line.trim())
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .collect()
}

fn downsample_series(points: &mut Vec<TelemetryPoint>, max_points: usize) {
    if max_points == 0 || points.len() <= max_points {
        return;
    }
    let total = points.len();
    let stride = total.div_ceil(max_points);
    let mut kept = Vec::with_capacity(max_points);
    for (idx, pt) in points.iter().enumerate() {
        if idx % stride == 0 || idx == total - 1 {
            kept.push(pt.clone());
        }
    }
    *points = kept;
}

/// Parse an arbitrary decoded `md.log` chunk (full, incremental, or remote tail).
#[allow(clippy::too_many_arguments)]
pub fn parse_md_telemetry_chunk(
    text: &str,
    file_path: &str,
    target_temp_k: Option<f64>,
    read_from_offset: u64,
    file_size: u64,
    next_offset: u64,
    truncated: bool,
    reset_detected: bool,
) -> MdTelemetrySnapshot {
    static STEP_TIME_RE: OnceLock<Regex> = OnceLock::new();
    let step_time_re = STEP_TIME_RE.get_or_init(|| {
        Regex::new(r"^\s*Step\s+Time\s*$").unwrap_or_else(|_| unreachable!())
    });

    static EM_STEP_RE: OnceLock<Regex> = OnceLock::new();
    let em_step_re = EM_STEP_RE.get_or_init(|| {
        Regex::new(
            r"Step=\s*(\d+),\s*Dmax=\s*[^,]+,\s*Epot=\s*([^\s,]+)\s+Fmax=\s*([^\s,]+)",
        )
        .unwrap_or_else(|_| unreachable!())
    });

    static INLINE_STEP_ETA_RE: OnceLock<Regex> = OnceLock::new();
    let inline_step_eta_re = INLINE_STEP_ETA_RE.get_or_init(|| {
        Regex::new(r"(?i)step\s+(\d+)\s*,\s*(?:remaining wall clock time:\s*(.+)|will finish\s+(.+))")
            .unwrap_or_else(|_| unreachable!())
    });

    static PERF_RE: OnceLock<Regex> = OnceLock::new();
    let perf_re = PERF_RE.get_or_init(|| {
        Regex::new(r"(?i)Performance:\s*([0-9]+(?:\.[0-9]+)?)\s+([0-9]+(?:\.[0-9]+)?)")
            .unwrap_or_else(|_| unreachable!())
    });

    static FATAL_RE: OnceLock<Regex> = OnceLock::new();
    let fatal_re = FATAL_RE.get_or_init(|| {
        Regex::new(r"(?i)Fatal error|Segmentation fault|Program .* aborted")
            .unwrap_or_else(|_| unreachable!())
    });

    let mut snap = MdTelemetrySnapshot::empty(file_path);
    snap.file_size = file_size;
    snap.read_from_offset = read_from_offset;
    snap.next_offset = next_offset;
    snap.truncated = truncated;
    snap.reset_detected = reset_detected;

    let lines: Vec<&str> = text.lines().collect();
    let mut i = 0usize;
    let mut current_step: Option<u64> = None;
    let mut current_time: Option<f64> = None;
    let mut pending_point: Option<TelemetryPoint> = None;

    while i < lines.len() {
        let line = lines[i];
        let trimmed = line.trim();

        if trimmed.contains("LINCS WARNING") {
            snap.lincs_warning_count = snap.lincs_warning_count.saturating_add(1);
        }
        if fatal_re.is_match(trimmed) || trimmed.contains("Too many LINCS warnings") {
            snap.has_fatal_error = true;
        }
        if is_non_finite_line(trimmed) {
            snap.has_non_finite = true;
        }
        if trimmed.contains("Finished mdrun on rank") {
            snap.finished = true;
        }
        if trimmed.contains("converged to Fmax") && !trimmed.contains("did not converge") {
            snap.converged = Some(true);
        } else if trimmed.contains("did not converge to Fmax")
            || trimmed.contains("reached the maximum number of steps before the forces")
        {
            snap.converged = Some(false);
        }

        if let Some(caps) = perf_re.captures(trimmed) {
            snap.performance_ns_per_day = caps.get(1).and_then(|m| parse_f64_token(m.as_str()));
            snap.performance_hours_per_ns = caps.get(2).and_then(|m| parse_f64_token(m.as_str()));
        }

        if let Some(caps) = inline_step_eta_re.captures(trimmed) {
            if let Some(step) = caps.get(1).and_then(|m| m.as_str().parse::<u64>().ok()) {
                snap.latest_step = Some(step);
                current_step = Some(step);
            }
            if let Some(eta) = caps.get(2).or_else(|| caps.get(3)) {
                let s = eta.as_str().trim();
                if !s.is_empty() {
                    snap.eta_text = Some(s.to_string());
                }
            }
        }

        // EM format: "Step=   20, Dmax= 2.3e-02 nm, Epot= -1.86637e+04 Fmax= 8.08638e+03, atom= 7"
        if let Some(caps) = em_step_re.captures(trimmed) {
            snap.mode = "em".to_string();
            let step = caps.get(1).and_then(|m| m.as_str().parse::<u64>().ok());
            let epot_raw = caps.get(2).map(|m| m.as_str()).unwrap_or("");
            let fmax_raw = caps.get(3).map(|m| m.as_str()).unwrap_or("");
            let epot = parse_f64_token(epot_raw);
            let fmax = parse_f64_token(fmax_raw);
            if epot.is_none() && (epot_raw.eq_ignore_ascii_case("nan") || epot_raw.to_ascii_lowercase().contains("inf")) {
                snap.has_non_finite = true;
            }
            if let Some(s) = step {
                snap.latest_step = Some(s);
                snap.potential = epot;
                snap.fmax = fmax;
                if snap.series.len() < MAX_TELEMETRY_POINTS * 2 {
                    snap.series.push(TelemetryPoint {
                        step: s,
                        time_ps: s as f64,
                        potential: epot,
                        kinetic: None,
                        total_energy: None,
                        temperature: None,
                        pressure: None,
                        volume: None,
                        density: None,
                    });
                }
            }
            i += 1;
            continue;
        }

        // MD Step / Time header block
        if step_time_re.is_match(line) && i + 1 < lines.len() {
            let vals: Vec<&str> = lines[i + 1].split_whitespace().collect();
            if vals.len() >= 2 {
                if let (Ok(step), Some(time_ps)) = (vals[0].parse::<u64>(), parse_f64_token(vals[1]))
                {
                    if let Some(pt) = pending_point.take() {
                        if snap.series.len() < MAX_TELEMETRY_POINTS * 2 {
                            snap.series.push(pt);
                        }
                    }
                    snap.mode = "md".to_string();
                    current_step = Some(step);
                    current_time = Some(time_ps);
                    snap.latest_step = Some(step);
                    snap.latest_time_ps = Some(time_ps);
                    pending_point = Some(TelemetryPoint {
                        step,
                        time_ps,
                        potential: None,
                        kinetic: None,
                        total_energy: None,
                        temperature: None,
                        pressure: None,
                        volume: None,
                        density: None,
                    });
                    i += 2;
                    continue;
                }
            }
        }

        // MD Energies (kJ/mol) block
        if trimmed.starts_with("Energies (kJ/mol)") {
            let mut j = i + 1;
            while j + 1 < lines.len() {
                let hline = lines[j];
                let vline = lines[j + 1];
                let htrim = hline.trim();
                if htrim.is_empty()
                    || htrim.starts_with("step ")
                    || htrim.starts_with("Step ")
                    || htrim.starts_with("Finished mdrun")
                    || htrim.starts_with("DD  ")
                    || htrim.starts_with("Energies")
                    || htrim.starts_with("Statistics")
                {
                    break;
                }
                let headers = split_energy_header_columns(hline);
                let values: Vec<&str> = vline.split_whitespace().collect();
                if headers.is_empty() || values.len() != headers.len() {
                    break;
                }
                // Check values actually look numeric (or NaN/Inf)
                let all_numeric = values.iter().all(|v| {
                    let lv = v.to_ascii_lowercase();
                    v.parse::<f64>().is_ok()
                        || matches!(lv.as_str(), "nan" | "-nan" | "+nan" | "inf" | "-inf" | "+inf")
                });
                if !all_numeric {
                    break;
                }
                if is_non_finite_line(vline) {
                    snap.has_non_finite = true;
                }
                let target_pt = pending_point.get_or_insert_with(|| TelemetryPoint {
                    step: current_step.unwrap_or(0),
                    time_ps: current_time.unwrap_or(0.0),
                    potential: None,
                    kinetic: None,
                    total_energy: None,
                    temperature: None,
                    pressure: None,
                    volume: None,
                    density: None,
                });
                for (hdr, val_str) in headers.iter().zip(values.iter()) {
                    let val = parse_f64_token(val_str);
                    if hdr == "potential" {
                        target_pt.potential = val;
                        snap.potential = val;
                    } else if hdr.starts_with("kinetic") {
                        target_pt.kinetic = val;
                        snap.kinetic = val;
                    } else if hdr.starts_with("total energy") {
                        target_pt.total_energy = val;
                        snap.total_energy = val;
                    } else if hdr.starts_with("temperature") {
                        target_pt.temperature = val;
                        snap.temperature = val;
                    } else if hdr.starts_with("pres") || hdr.starts_with("pressure") {
                        target_pt.pressure = val;
                        snap.pressure = val;
                    } else if hdr == "volume" {
                        target_pt.volume = val;
                        snap.volume = val;
                    } else if hdr == "density" {
                        target_pt.density = val;
                        snap.density = val;
                    }
                }
                j += 2;
            }
            if j > i + 1 {
                i = j;
                continue;
            }
        }

        i += 1;
    }

    if let Some(pt) = pending_point.take() {
        if snap.series.len() < MAX_TELEMETRY_POINTS * 2 {
            snap.series.push(pt);
        }
    }
    downsample_series(&mut snap.series, MAX_TELEMETRY_POINTS);

    // ── Anomaly Grading (INFO / WARNING / CRITICAL) ──────────────────────
    if reset_detected {
        push_alert(
            &mut snap.alerts,
            "LOG_RESET",
            TelemetrySeverity::Info,
            "检测到日志文件被截断或轮转，已自动从偏移 0 重新解析。",
            "若刚重新启动模拟，此提示为正常现象。",
        );
    }
    if truncated {
        push_alert(
            &mut snap.alerts,
            "LOG_CHUNK_TRUNCATED",
            TelemetrySeverity::Info,
            "本次增量读取已达单次有界上限（4 MiB），未全量载入内存。",
            "继续轮询将自动推进字节偏移至文件末尾。",
        );
    }
    if snap.has_non_finite {
        push_alert(
            &mut snap.alerts,
            "NON_FINITE_VALUE",
            TelemetrySeverity::Critical,
            "检测到非有限数值 (NaN / Inf)，模拟已发生数值爆炸。",
            "请立即检查初始原子重叠、加强能量最小化 (EM) 或将积分步长 dt 减半。",
        );
    }
    if snap.has_fatal_error {
        push_alert(
            &mut snap.alerts,
            "FATAL_ERROR",
            TelemetrySeverity::Critical,
            "日志中出现 Fatal error / 段错误 / Too many LINCS warnings。",
            "请查看终端完整错误栈，定位拓扑参数、约束冲突或硬件内存问题。",
        );
    }

    // Temperature deviation check against target_temp_k (3 consecutive points > 20% => CRITICAL)
    if let Some(t_target) = target_temp_k.filter(|t| t.is_finite() && *t > 1.0) {
        let mut max_consecutive = 0usize;
        let mut streak = 0usize;
        let mut last_bad_t = None;
        for pt in &snap.series {
            if let Some(t) = pt.temperature {
                let rel_err = (t - t_target).abs() / t_target;
                if rel_err > 0.20 {
                    streak += 1;
                    last_bad_t = Some(t);
                    if streak > max_consecutive {
                        max_consecutive = streak;
                    }
                } else {
                    streak = 0;
                }
            }
        }
        if max_consecutive >= 3 {
            push_alert(
                &mut snap.alerts,
                "TEMP_RUNAWAY",
                TelemetrySeverity::Critical,
                &format!(
                    "温度连续 {max_consecutive} 个采样点偏离目标 ({t_target:.1} K) 超过 20%（最近偏离值 {:.1} K）。",
                    last_bad_t.unwrap_or(0.0)
                ),
                "请检查恒温器 tau_t / ref_t、初始速度分配及潜在高能原子碰撞。",
            );
        } else if max_consecutive >= 1 {
            push_alert(
                &mut snap.alerts,
                "TEMP_SPIKE",
                TelemetrySeverity::Warning,
                &format!(
                    "检测到瞬时温度偏离目标 ({t_target:.1} K) 超过 20%（{:.1} K）。",
                    last_bad_t.unwrap_or(0.0)
                ),
                "早期弛豫阶段偶发波动属常见现象；若持续扩大请检查 EM 质量。",
            );
        }
    }

    // Box volume collapse check (no false positive on normal NPT pressure oscillations!)
    let volumes: Vec<f64> = snap.series.iter().filter_map(|p| p.volume).collect();
    if let Some(&first_v) = volumes.first() {
        if let Some(&last_v) = volumes.last() {
            if last_v <= 0.0 {
                push_alert(
                    &mut snap.alerts,
                    "VOLUME_COLLAPSE",
                    TelemetrySeverity::Critical,
                    &format!("盒子体积异常坍塌至非正值 ({last_v:.4} nm^3)。"),
                    "请检查控压参数 (pcoupl/compressibility) 与体系初始密度。",
                );
            } else if first_v > 0.0 {
                let drop_ratio = (first_v - last_v) / first_v;
                if drop_ratio > 0.30 {
                    push_alert(
                        &mut snap.alerts,
                        "VOLUME_COLLAPSE",
                        TelemetrySeverity::Critical,
                        &format!(
                            "盒子体积骤降 {:.1}%（{first_v:.2} → {last_v:.2} nm^3）。",
                            drop_ratio * 100.0
                        ),
                        "可能存在空腔塌陷或控压不稳定，请核查溶剂填充与 NPT 参数。",
                    );
                } else if drop_ratio > 0.15 {
                    push_alert(
                        &mut snap.alerts,
                        "VOLUME_SHIFT",
                        TelemetrySeverity::Warning,
                        &format!(
                            "盒子体积变化 {:.1}%（{first_v:.2} → {last_v:.2} nm^3）。",
                            drop_ratio * 100.0
                        ),
                        "若处于刚溶剂化的 NPT 初期通常可正常收敛，请持续关注密度曲线。",
                    );
                }
            }
        }
    }

    if snap.lincs_warning_count >= 10 {
        push_alert(
            &mut snap.alerts,
            "LINCS_SURGE",
            TelemetrySeverity::Critical,
            &format!("LINCS WARNING 累计达 {} 次，约束稳定性极差。", snap.lincs_warning_count),
            "建议暂停排查异常键长/原子接触，勿强行继续生产模拟。",
        );
    } else if snap.lincs_warning_count >= 1 {
        push_alert(
            &mut snap.alerts,
            "LINCS_WARNING",
            TelemetrySeverity::Warning,
            &format!("检测到 {} 次 LINCS WARNING。", snap.lincs_warning_count),
            "少量早期瞬时警告可能自行弛豫，建议关注末帧结构与能量。",
        );
    }

    if snap.finished {
        push_alert(
            &mut snap.alerts,
            "RUN_FINISHED",
            TelemetrySeverity::Info,
            "检测到 Finished mdrun 正常结束标记（注意：仍需独立验证物理收敛判据）。",
            "请结合 .gro/.edr/.xvg 统计区间检查平衡性。",
        );
    }

    snap
}

/// Incrementally read at most `MAX_TELEMETRY_CHUNK_BYTES` starting at `byte_offset`.
pub fn read_md_telemetry_incremental(
    log_path: &Path,
    byte_offset: u64,
    target_temp_k: Option<f64>,
) -> Result<MdTelemetrySnapshot, CoreError> {
    validate_fs_path(log_path)?;
    if !log_path.is_file() {
        return Err(CoreError::Validation(format!(
            "未找到日志文件: {}",
            log_path.display()
        )));
    }
    let meta = std::fs::metadata(log_path)?;
    let file_size = meta.len();

    let (start_offset, reset_detected) = if byte_offset > file_size {
        (0u64, true)
    } else {
        (byte_offset, false)
    };

    let remaining = file_size.saturating_sub(start_offset);
    let to_read = remaining.min(MAX_TELEMETRY_CHUNK_BYTES);
    let truncated = remaining > MAX_TELEMETRY_CHUNK_BYTES;

    let mut file = File::open(log_path)?;
    if start_offset > 0 {
        file.seek(SeekFrom::Start(start_offset))?;
    }
    let mut buf = Vec::with_capacity(to_read as usize);
    file.take(to_read).read_to_end(&mut buf)?;

    // Avoid splitting an in-flight line when more data may still be appended
    let (slice, next_offset) = if !buf.is_empty() && !buf.ends_with(b"\n") {
        if let Some(pos) = buf.iter().rposition(|b| *b == b'\n') {
            (&buf[..=pos], start_offset + (pos as u64) + 1)
        } else {
            // Single partial line without newline yet
            (&buf[..], start_offset + (buf.len() as u64))
        }
    } else {
        (&buf[..], start_offset + (buf.len() as u64))
    };

    let decoded = decode_text_bytes(slice);
    Ok(parse_md_telemetry_chunk(
        &decoded,
        &log_path.display().to_string(),
        target_temp_k,
        start_offset,
        file_size,
        next_offset,
        truncated,
        reset_detected,
    ))
}

/// Build a safe `-cpi <deffnm>.cpt -append` resume command spec.
pub fn build_resume_mdrun_command(deffnm: &str, gmx_path: &str) -> Result<CommandSpec, CoreError> {
    let clean_name = deffnm.trim();
    validate_cli_arg(clean_name, "deffnm")?;
    if clean_name.is_empty()
        || clean_name.len() > 128
        || clean_name.starts_with(['-', '.'])
        || clean_name.contains("..")
        || !clean_name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
    {
        return Err(CoreError::Validation(
            "deffnm 只能包含 ASCII 字母/数字/点/下划线/短横线，且不得包含路径分隔符或以 '-' 开头"
                .into(),
        ));
    }
    let clean_gmx = gmx_path.trim();
    validate_gmx_executable_path(clean_gmx, None)?;

    let cpt = format!("{clean_name}.cpt");
    Ok(CommandSpec::new(
        clean_gmx,
        vec![
            "mdrun".into(),
            "-deffnm".into(),
            clean_name.to_string(),
            "-cpi".into(),
            cpt,
            "-append".into(),
        ],
        &format!("断点续跑 mdrun ({clean_name} -cpi -append)"),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_em_steps_and_convergence() {
        let log = "\
Step=    0, Dmax= 1.0e-02 nm, Epot=  1.23450e+05 Fmax= 4.56789e+04, atom= 1
Step=   20, Dmax= 2.3e-02 nm, Epot= -1.86637e+04 Fmax= 8.08638e+00, atom= 7
Steepest Descents converged to Fmax < 10 in 21 steps
Finished mdrun on rank 0
";
        let s = parse_md_telemetry_chunk(log, "em.log", None, 0, log.len() as u64, log.len() as u64, false, false);
        assert_eq!(s.mode, "em");
        assert_eq!(s.latest_step, Some(20));
        assert_eq!(s.converged, Some(true));
        assert!(s.finished);
        assert!(!s.has_non_finite);
        assert_eq!(s.series.len(), 2);
        assert!((s.potential.unwrap() - (-18663.7)).abs() < 1.0);
        assert!((s.fmax.unwrap() - 8.08638).abs() < 1e-4);
    }

    #[test]
    fn parses_npt_energies_without_pressure_false_positive() {
        let log = "\
   Step           Time
      0        0.00000

   Energies (kJ/mol)
           Bond          Angle    Proper Dih.          LJ-14     Coulomb-14
    1.00000e+02    2.00000e+02    3.00000e+02    4.00000e+02    5.00000e+02
      Potential    Kinetic En.   Total Energy    Temperature Pres. DC (bar)
   -1.20000e+05    2.50000e+04   -9.50000e+04    2.99500e+02   -1.00000e+02
 Pressure (bar)   Constr. rmsd
   -8.20000e+02    1.20000e-05

   Step           Time
    500        1.00000

   Energies (kJ/mol)
      Potential    Kinetic En.   Total Energy    Temperature  Pressure (bar)
   -1.21000e+05    2.52000e+04   -9.58000e+04    3.01200e+02    1.15000e+03
         Volume        Density
    1.25000e+02    9.98000e+02

step 500, remaining wall clock time: 120 s
Performance:      142.345        0.169
";
        let s = parse_md_telemetry_chunk(log, "npt.log", Some(300.0), 0, log.len() as u64, log.len() as u64, false, false);
        assert_eq!(s.mode, "md");
        assert_eq!(s.latest_step, Some(500));
        assert_eq!(s.latest_time_ps, Some(1.0));
        assert!((s.temperature.unwrap() - 301.2).abs() < 0.01);
        assert!((s.pressure.unwrap() - 1150.0).abs() < 0.1);
        assert!((s.density.unwrap() - 998.0).abs() < 0.1);
        assert!((s.performance_ns_per_day.unwrap() - 142.345).abs() < 0.001);
        assert_eq!(s.eta_text.as_deref(), Some("120 s"));
        assert!(!s.has_non_finite);
        assert!(!s.alerts.iter().any(|a| a.severity == TelemetrySeverity::Critical));
    }

    #[test]
    fn detects_nan_while_ignoring_benign_epsilon_rf_inf() {
        let benign = "epsilon-rf = inf\nFinished mdrun on rank 0\n";
        let s1 = parse_md_telemetry_chunk(benign, "ok.log", None, 0, benign.len() as u64, benign.len() as u64, false, false);
        assert!(!s1.has_non_finite);

        let exploded = "   Step           Time\n    100   0.20000\n   Energies (kJ/mol)\n      Potential    Temperature\n            nan           inf\n";
        let s2 = parse_md_telemetry_chunk(exploded, "bad.log", Some(300.0), 0, exploded.len() as u64, exploded.len() as u64, false, false);
        assert!(s2.has_non_finite);
        assert!(s2.alerts.iter().any(|a| a.code == "NON_FINITE_VALUE" && a.severity == TelemetrySeverity::Critical));
    }

    #[test]
    fn flags_temp_runaway_and_volume_collapse() {
        let log = "\
   Step           Time
      0   0.00000
   Energies (kJ/mol)
    Temperature         Volume
    4.00000e+02    1.00000e+02
   Step           Time
    100   0.20000
   Energies (kJ/mol)
    Temperature         Volume
    4.20000e+02    8.00000e+01
   Step           Time
    200   0.40000
   Energies (kJ/mol)
    Temperature         Volume
    4.50000e+02    6.00000e+01
";
        let s = parse_md_telemetry_chunk(log, "bad.log", Some(300.0), 0, log.len() as u64, log.len() as u64, false, false);
        assert!(s.alerts.iter().any(|a| a.code == "TEMP_RUNAWAY" && a.severity == TelemetrySeverity::Critical));
        assert!(s.alerts.iter().any(|a| a.code == "VOLUME_COLLAPSE" && a.severity == TelemetrySeverity::Critical));
    }

    #[test]
    fn incremental_read_handles_partial_trailing_line_and_utf16() {
        let dir = std::env::temp_dir().join(format!("gmx_telem_test_{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);

        let partial = dir.join("partial.log");
        let chunk1 = "Step=    0, Dmax= 1.0e-02 nm, Epot=  1.0e+03 Fmax= 2.0e+02, atom= 1\nStep=   10, Dmax= 1.0e-02";
        std::fs::write(&partial, chunk1).unwrap();
        let s1 = read_md_telemetry_incremental(&partial, 0, None).unwrap();
        assert_eq!(s1.series.len(), 1);
        assert!(s1.next_offset < chunk1.len() as u64);

        let full = "Step=    0, Dmax= 1.0e-02 nm, Epot=  1.0e+03 Fmax= 2.0e+02, atom= 1\nStep=   10, Dmax= 1.0e-02 nm, Epot= -5.0e+02 Fmax= 5.0e+01, atom= 2\n";
        std::fs::write(&partial, full).unwrap();
        let s2 = read_md_telemetry_incremental(&partial, s1.next_offset, None).unwrap();
        assert_eq!(s2.latest_step, Some(10));
        assert_eq!(s2.next_offset, full.len() as u64);

        // UTF-16LE BOM log
        let utf16_path = dir.join("utf16.log");
        let mut bytes = vec![0xFFu8, 0xFEu8];
        for u in "Step=    5, Dmax= 1.0e-02 nm, Epot= -1.0e+03 Fmax= 9.0e+00, atom= 1\nFinished mdrun on rank 0\n".encode_utf16() {
            bytes.extend_from_slice(&u.to_le_bytes());
        }
        std::fs::write(&utf16_path, bytes).unwrap();
        let s3 = read_md_telemetry_incremental(&utf16_path, 0, None).unwrap();
        assert_eq!(s3.latest_step, Some(5));
        assert!(s3.finished);

        #[cfg(windows)]
        {
            // GBK bytes for comment + ASCII log
            let gbk_path = dir.join("gbk.log");
            let mut gbytes = vec![0xD7u8, 0xA2, 0xCA, 0xCD, b'\n'];
            gbytes.extend_from_slice(b"Finished mdrun on rank 0\n");
            std::fs::write(&gbk_path, gbytes).unwrap();
            let s4 = read_md_telemetry_incremental(&gbk_path, 0, None).unwrap();
            assert!(s4.finished);
        }

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn resume_command_validates_inputs() {
        let cmd = build_resume_mdrun_command("prod_md", "gmx").unwrap();
        assert_eq!(cmd.args, vec!["mdrun", "-deffnm", "prod_md", "-cpi", "prod_md.cpt", "-append"]);
        assert!(build_resume_mdrun_command("../evil", "gmx").is_err());
        assert!(build_resume_mdrun_command("-flag", "gmx").is_err());
        assert!(build_resume_mdrun_command("ok", "evil.bat").is_err());
    }
}

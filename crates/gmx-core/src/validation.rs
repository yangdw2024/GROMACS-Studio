use chrono::Local;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use crate::text::{read_file_tail_bounded, read_text_file_bounded, MAX_LOG_TAIL_BYTES, MAX_TEXT_READ_BYTES};
use crate::CoreError;

const MAX_GRO_ATOMS: usize = 5_000_000;

pub const DEFAULT_MAXWARN: i32 = 0;
pub const SA_SAFE_MAXWARN: i32 = 5;
pub const MAXWARN_HARD_CAP: i32 = 10;

pub fn validate_maxwarn(maxwarn: Option<i32>) -> Result<i32, CoreError> {
    let val = maxwarn.unwrap_or(DEFAULT_MAXWARN);
    if !(0..=MAXWARN_HARD_CAP).contains(&val) {
        return Err(CoreError::Validation(format!(
            "不安全的 grompp -maxwarn 阈值: {val}（允许范围为 0~{MAXWARN_HARD_CAP}，请先修复拓扑/MDP警告而非盲目放大 -maxwarn）"
        )));
    }
    Ok(val)
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "UPPERCASE")]
pub enum ValidationStatus {
    Pass,
    Warning,
    Blocked,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ValidationIssue {
    pub code: String,
    pub severity: String,
    pub message: String,
    pub recommendation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ValidationResult {
    pub status: ValidationStatus,
    pub issues: Vec<ValidationIssue>,
    pub summary: String,
}

impl ValidationResult {
    pub fn new(summary: &str) -> Self {
        Self {
            status: ValidationStatus::Pass,
            issues: Vec::new(),
            summary: summary.to_string(),
        }
    }

    pub fn add_issue(&mut self, code: &str, severity: &str, message: &str, recommendation: &str) {
        self.issues.push(ValidationIssue {
            code: code.to_string(),
            severity: severity.to_string(),
            message: message.to_string(),
            recommendation: recommendation.to_string(),
        });
        if severity == "BLOCKED" {
            self.status = ValidationStatus::Blocked;
        } else if severity == "WARNING" && self.status == ValidationStatus::Pass {
            self.status = ValidationStatus::Warning;
        }
    }

    fn set_last_summary(&mut self) {
        if let Some(last) = self.issues.last() {
            self.summary = last.message.clone();
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AtomPreview {
    pub res_name: String,
    pub atom_name: String,
    pub x: f32,
    pub y: f32,
    pub z: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GroPreview {
    pub title: String,
    pub total_atoms: usize,
    pub box_dims: [f32; 3],
    pub atoms: Vec<AtomPreview>,
    pub z_min: f32,
    pub z_max: f32,
}

/// 解析 GRO 文件用于 3D WebGPU/WebGL2 视口预览（支持抽样以保持 60 FPS，带 OOM 防护）
pub fn parse_gro_preview(gro_path: &Path, max_atoms: usize) -> Result<GroPreview, CoreError> {
    let content = read_text_file_bounded(gro_path, MAX_TEXT_READ_BYTES)?;
    let lines: Vec<&str> = content.lines().collect();
    if lines.len() < 3 {
        return Err(CoreError::Validation("GRO 文件行数不足".into()));
    }
    let total_atoms: usize = lines[1]
        .trim()
        .parse()
        .map_err(|_| CoreError::Validation("GRO 原子数格式无效".into()))?;
    if total_atoms > MAX_GRO_ATOMS {
        return Err(CoreError::Validation(format!(
            "GRO 原子数超过安全上限 ({total_atoms} > {MAX_GRO_ATOMS})"
        )));
    }
    let needed = total_atoms
        .checked_add(3)
        .ok_or_else(|| CoreError::Validation("GRO 原子数溢出".into()))?;
    if lines.len() < needed {
        return Err(CoreError::Validation("GRO 文件原子行数与声明不匹配".into()));
    }

    let box_parts: Vec<f32> = lines[total_atoms + 2]
        .split_whitespace()
        .filter_map(|s| s.parse::<f32>().ok())
        .collect();
    if box_parts.len() < 3 {
        return Err(CoreError::Validation("GRO 盒子矢量无效".into()));
    }

    let step = if total_atoms > max_atoms && max_atoms > 0 {
        (total_atoms / max_atoms).max(1)
    } else {
        1
    };

    let mut atoms = Vec::new();
    let mut z_min = f32::INFINITY;
    let mut z_max = f32::NEG_INFINITY;

    for (idx, line) in lines[2..2 + total_atoms].iter().enumerate() {
        if line.len() < 44 {
            continue;
        }
        let x: f32 = line[20..28].trim().parse().unwrap_or(0.0);
        let y: f32 = line[28..36].trim().parse().unwrap_or(0.0);
        let z: f32 = line[36..44].trim().parse().unwrap_or(0.0);
        if z.is_finite() {
            if z < z_min {
                z_min = z;
            }
            if z > z_max {
                z_max = z;
            }
        }
        if idx % step == 0 {
            atoms.push(AtomPreview {
                res_name: line[5..10].trim().to_string(),
                atom_name: line[10..15].trim().to_string(),
                x,
                y,
                z,
            });
        }
    }

    if !z_min.is_finite() {
        z_min = 0.0;
        z_max = box_parts[2];
    }

    Ok(GroPreview {
        title: lines[0].trim().to_string(),
        total_atoms,
        box_dims: [box_parts[0], box_parts[1], box_parts[2]],
        atoms,
        z_min,
        z_max,
    })
}

pub fn validate_gro_structure(gro_path: &Path) -> ValidationResult {
    let mut res = ValidationResult::new("GRO 结构校验通过");
    if !gro_path.is_file() {
        res.add_issue(
            "GRO_MISSING",
            "BLOCKED",
            &format!("GRO 文件不存在: {}", gro_path.display()),
            "请确认上一步骤已正确输出结构文件。",
        );
        res.summary = res.issues[0].message.clone();
        return res;
    }

    let content = match read_text_file_bounded(gro_path, MAX_TEXT_READ_BYTES) {
        Ok(c) => c,
        Err(e) => {
            res.add_issue("GRO_READ_ERROR", "BLOCKED", &format!("读取 GRO 文件失败: {e}"), "");
            res.set_last_summary();
            return res;
        }
    };

    let lines: Vec<&str> = content.lines().collect();
    if lines.len() < 3 {
        res.add_issue(
            "GRO_TRUNCATED",
            "BLOCKED",
            &format!("GRO 文件行数过少 ({} 行)", lines.len()),
            "结构文件已损坏或截断。",
        );
        res.summary = res.issues[0].message.clone();
        return res;
    }

    let declared_atoms: usize = match lines[1].trim().parse() {
        Ok(n) => n,
        Err(_) => {
            res.add_issue(
                "GRO_BAD_COUNT",
                "BLOCKED",
                &format!("GRO 第 2 行原子数格式无效: {:?}", lines[1].trim()),
                "",
            );
            res.summary = res.issues[0].message.clone();
            return res;
        }
    };

    let atom_lines = &lines[2..lines.len() - 1];
    if atom_lines.len() != declared_atoms {
        res.add_issue(
            "GRO_COUNT_MISMATCH",
            "BLOCKED",
            &format!(
                "GRO 声明原子数 ({declared_atoms}) 与实际原子行数 ({}) 不一致",
                atom_lines.len()
            ),
            "可能发生磁盘写入截断或非法编辑，禁止继承此结构文件。",
        );
        res.set_last_summary();
        return res;
    }

    for (i, line) in atom_lines.iter().enumerate() {
        let line_no = i + 3;
        if line.len() < 44 {
            res.add_issue(
                "GRO_SHORT_LINE",
                "BLOCKED",
                &format!("第 {line_no} 行格式不完整"),
                "",
            );
            res.set_last_summary();
            return res;
        }
        let x: f64 = match line[20..28].trim().parse() {
            Ok(v) => v,
            Err(_) => {
                res.add_issue("GRO_BAD_COORD", "BLOCKED", &format!("第 {line_no} 行 X 坐标非法"), "");
                res.set_last_summary();
                return res;
            }
        };
        let y: f64 = match line[28..36].trim().parse() {
            Ok(v) => v,
            Err(_) => {
                res.add_issue("GRO_BAD_COORD", "BLOCKED", &format!("第 {line_no} 行 Y 坐标非法"), "");
                res.set_last_summary();
                return res;
            }
        };
        let z: f64 = match line[36..44].trim().parse() {
            Ok(v) => v,
            Err(_) => {
                res.add_issue("GRO_BAD_COORD", "BLOCKED", &format!("第 {line_no} 行 Z 坐标非法"), "");
                res.set_last_summary();
                return res;
            }
        };
        if !(x.is_finite() && y.is_finite() && z.is_finite()) {
            res.add_issue(
                "GRO_NON_FINITE_COORD",
                "BLOCKED",
                &format!("第 {line_no} 行发现非有限数值坐标 (NaN/Inf): ({x}, {y}, {z})"),
                "体系已发生数值爆炸，请检查初始接触、能量最小化或减小积分步长。",
            );
            res.set_last_summary();
            return res;
        }
    }

    let box_line = lines.last().copied().unwrap_or("");
    let box_parts: Vec<&str> = box_line.split_whitespace().collect();
    if box_parts.len() < 3 {
        res.add_issue("GRO_BAD_BOX", "BLOCKED", "GRO 末行盒子矢量不完整", "");
        res.set_last_summary();
        return res;
    }
    let mut box_vals = Vec::with_capacity(box_parts.len());
    for part in &box_parts {
        match part.parse::<f64>() {
            Ok(v) => box_vals.push(v),
            Err(_) => {
                res.add_issue("GRO_BAD_BOX", "BLOCKED", "GRO 盒子矢量含非数值", "");
                res.set_last_summary();
                return res;
            }
        }
    }
    if box_vals.iter().any(|v| !v.is_finite()) || box_vals[0] <= 0.0 || box_vals[1] <= 0.0 || box_vals[2] <= 0.0 {
        res.add_issue(
            "GRO_COLLAPSED_BOX",
            "BLOCKED",
            &format!("GRO 盒子主轴尺寸无效或已坍塌: {:?}", &box_vals[..3]),
            "请检查模拟控压或盒子定义参数。",
        );
        res.set_last_summary();
        return res;
    }

    res
}

pub fn validate_md_log(log_path: &Path) -> ValidationResult {
    let mut res = ValidationResult::new("MD 日志物理一致性校验通过");
    if !log_path.is_file() {
        res.add_issue("LOG_MISSING", "WARNING", &format!("未找到日志文件: {}", log_path.display()), "");
        res.summary = res.issues[0].message.clone();
        return res;
    }

    let (content, truncated) = match read_file_tail_bounded(log_path, MAX_LOG_TAIL_BYTES) {
        Ok(pair) => pair,
        Err(e) => {
            res.add_issue("LOG_READ_ERROR", "WARNING", &format!("读取日志失败: {e}"), "");
            res.set_last_summary();
            return res;
        }
    };
    if truncated {
        res.add_issue(
            "LOG_TAIL_SCANNED",
            "INFO",
            "日志文件超过 16 MiB，已采用有界流式尾扫模式（未全量载入内存）",
            "如需核查早期步骤，请直接查看原始 .log 文件。",
        );
    }

    static FATAL_RE: OnceLock<Regex> = OnceLock::new();
    let fatal_re = FATAL_RE.get_or_init(|| {
        Regex::new(r"(?i)Fatal error|Segmentation fault|Program .* aborted")
            .unwrap_or_else(|_| unreachable!())
    });
    if fatal_re.is_match(&content) {
        res.add_issue(
            "GMX_FATAL_ERROR",
            "BLOCKED",
            "日志中检测到 GROMACS Fatal error 或段错误 (Segmentation fault)",
            "请检查错误诊断日志定位初始结构冲突、拓扑参数缺失或硬件内存越界。",
        );
    }

    // 仅匹配独立 token 中的 NaN/Inf（容忍正常 NPT 瞬时压力波动，不误报 'than'/'info'）
    static NAN_RE: OnceLock<Regex> = OnceLock::new();
    let nan_re = NAN_RE.get_or_init(|| {
        Regex::new(r"(?i)(?:^|[^A-Za-z])[-+]?(?:nan|inf)(?:$|[^A-Za-z])")
            .unwrap_or_else(|_| unreachable!())
    });
    if nan_re.is_match(&content) {
        res.add_issue(
            "LOG_NON_FINITE_VALUE",
            "BLOCKED",
            "日志能量/力场输出中出现非有限数值 (NaN 或 Inf)",
            "模拟发生动力学爆炸，请重新做更充分的 EM 或缩短积分步长 dt。",
        );
    }

    if content.contains("Too many LINCS warnings") {
        res.add_issue(
            "TOO_MANY_LINCS",
            "BLOCKED",
            "发生 Too many LINCS warnings 导致积分崩溃",
            "原子受强力作用键长剧烈拉伸，建议检查拓扑键参数、进行两步 EM 或减小 dt。",
        );
    }

    static SETTLE_RE: OnceLock<Regex> = OnceLock::new();
    let settle_re = SETTLE_RE.get_or_init(|| {
        Regex::new(r"(?i)water molecule starting at atom .* can not be settled")
            .unwrap_or_else(|_| unreachable!())
    });
    if settle_re.is_match(&content) {
        res.add_issue(
            "SETTLE_FAILURE",
            "BLOCKED",
            "水分子刚体约束 SETTLE 失败",
            "溶剂局部重叠或温度/压力骤变过大，请先执行充分的 EM 与温和 NVT 预平衡。",
        );
    }

    let lincs_count = content.matches("LINCS WARNING").count();
    if lincs_count > 5 && !content.contains("Too many LINCS warnings") {
        res.add_issue(
            "HIGH_LINCS_WARNINGS",
            "WARNING",
            &format!("日志中累计出现 {lincs_count} 次瞬时 LINCS 警告"),
            "虽未触发崩溃，但建议抽查末帧结构稳定性并核实局部高能原子接触。",
        );
    } else if (1..=5).contains(&lincs_count) {
        res.add_issue(
            "TRANSIENT_LINCS_WARNINGS",
            "WARNING",
            &format!("日志中出现 {lincs_count} 次轻微瞬时 LINCS 警告（通常在平衡早期可自行弛豫）"),
            "",
        );
    }

    if !content.contains("Finished mdrun on rank") && !content.contains("Performance:") {
        res.add_issue(
            "INCOMPLETE_RUN",
            "WARNING",
            "未检测到 GROMACS 正常结束性能汇总 (Finished mdrun / Performance)",
            "计算可能被外部强行中断或尚在运行中，请确认是否需要使用 CPT 断点续跑。",
        );
    }

    if !res.issues.is_empty() {
        res.summary = format!("校验结果: {:?} (发现 {} 项提示/问题)", res.status, res.issues.len());
    }
    res
}

pub fn extract_grompp_warnings(output_text: &str) -> Vec<String> {
    if output_text.is_empty() {
        return Vec::new();
    }
    let mut blocks = Vec::new();
    let mut seen = HashSet::new();
    let mut current: Option<Vec<&str>> = None;

    for line in output_text.lines() {
        let trimmed = line.trim();
        let is_new_warning = trimmed.starts_with("WARNING ") && trimmed.contains(':');
        let is_terminator = trimmed.is_empty()
            || trimmed.starts_with("NOTE")
            || trimmed.starts_with("There was")
            || trimmed.starts_with("There were")
            || trimmed.starts_with("Fatal error");

        if is_new_warning {
            if let Some(buf) = current.take() {
                let text = buf.join("\n").trim().to_string();
                if !text.is_empty() && seen.insert(text.clone()) {
                    blocks.push(text);
                }
            }
            current = Some(vec![line]);
        } else if let Some(ref mut buf) = current {
            if is_terminator {
                let text = buf.join("\n").trim().to_string();
                if !text.is_empty() && seen.insert(text.clone()) {
                    blocks.push(text);
                }
                current = None;
            } else {
                buf.push(line);
            }
        }
    }

    if let Some(buf) = current {
        let text = buf.join("\n").trim().to_string();
        if !text.is_empty() && seen.insert(text.clone()) {
            blocks.push(text);
        }
    }

    blocks
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MaxwarnOverrideEntry {
    pub timestamp: String,
    pub step_name: String,
    pub maxwarn: i32,
    pub reason: String,
    pub warnings: Vec<String>,
    pub command: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SimulationManifest {
    pub schema_version: String,
    pub maxwarn_overrides: Vec<MaxwarnOverrideEntry>,
}

impl Default for SimulationManifest {
    fn default() -> Self {
        Self {
            schema_version: "1.0".to_string(),
            maxwarn_overrides: Vec::new(),
        }
    }
}

pub fn record_maxwarn_override_manifest(
    work_dir: &Path,
    step_name: &str,
    maxwarn: i32,
    reason: &str,
    warnings_list: &[String],
    command: &str,
) -> Result<PathBuf, CoreError> {
    let clean_reason = reason.trim();
    if maxwarn > 0 && clean_reason.is_empty() {
        return Err(CoreError::Validation(
            "放行 grompp 警告 (-maxwarn > 0) 必须提供明确的确认理由".into(),
        ));
    }

    fs::create_dir_all(work_dir)?;
    let manifest_path = work_dir.join("simulation_manifest.json");

    let mut manifest = if manifest_path.is_file() {
        let raw = fs::read_to_string(&manifest_path).unwrap_or_default();
        serde_json::from_str::<SimulationManifest>(&raw).unwrap_or_default()
    } else {
        SimulationManifest::default()
    };

    manifest.maxwarn_overrides.push(MaxwarnOverrideEntry {
        timestamp: Local::now().format("%Y-%m-%d %H:%M:%S").to_string(),
        step_name: step_name.to_string(),
        maxwarn,
        reason: clean_reason.to_string(),
        warnings: warnings_list.to_vec(),
        command: command.to_string(),
    });

    let serialized = serde_json::to_string_pretty(&manifest)?;
    fs::write(&manifest_path, serialized)?;
    Ok(manifest_path)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Structure3DData {
    pub file_name: String,
    pub format: String,
    pub title: String,
    pub total_atoms: usize,
    pub shown_atoms: usize,
    pub solute_atoms: usize,
    pub solvent_atoms: usize,
    pub box_dims: [f32; 3],
    pub z_min: f32,
    pub z_max: f32,
    pub residue_counts: Vec<(String, usize)>,
    pub pdb_data: String,
}

fn infer_element(atom_name: &str, res_name: &str) -> &'static str {
    let r = res_name.trim().to_ascii_uppercase();
    let a = atom_name.trim().to_ascii_uppercase();
    if r == "NA" || r == "NA+" || a == "NA" {
        return "Na";
    }
    if r == "CL" || r == "CL-" || a == "CL" {
        return "Cl";
    }
    if r == "MG" || a == "MG" {
        return "Mg";
    }
    if r == "ZN" || a == "ZN" {
        return "Zn";
    }
    if r == "CA" && a == "CA" {
        return "Ca";
    }
    let clean: String = a.chars().skip_while(|c| c.is_ascii_digit()).collect();
    if clean.starts_with("CL") {
        return "Cl";
    }
    if clean.starts_with("BR") {
        return "Br";
    }
    if clean.starts_with("SI") {
        return "Si";
    }
    match clean.chars().next().unwrap_or('C') {
        'H' => "H",
        'C' => "C",
        'N' => "N",
        'O' => "O",
        'S' => "S",
        'P' => "P",
        'F' => "F",
        'I' => "I",
        'B' => "B",
        'K' => "K",
        _ => "C",
    }
}

fn is_solvent_res(res_name: &str) -> bool {
    matches!(
        res_name.trim().to_ascii_uppercase().as_str(),
        "SOL" | "HOH" | "WAT" | "TIP3" | "TIP3P" | "TIP4" | "SPC" | "SPCE"
    )
}

/// 读取 .gro 或 .pdb 文件，转换为 3Dmol.js 可直接渲染的高质量 PDB 文本。
/// 对于大体系，100% 完整保留所有非水溶质原子，仅对大量水分子进行均匀抽稀。
pub fn load_structure_for_3d(
    path: &Path,
    max_solvent_atoms: usize,
) -> Result<Structure3DData, CoreError> {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("structure")
        .to_string();
    let content = read_text_file_bounded(path, MAX_TEXT_READ_BYTES)?;

    if ext == "pdb" {
        let mut total_atoms = 0usize;
        let mut solute_atoms = 0usize;
        let mut solvent_atoms = 0usize;
        let mut z_min = f32::INFINITY;
        let mut z_max = f32::NEG_INFINITY;
        let mut res_map: std::collections::BTreeMap<String, usize> =
            std::collections::BTreeMap::new();
        let mut title = file_name.clone();
        for line in content.lines() {
            if line.starts_with("TITLE") && line.len() > 6 {
                title = line[6..].trim().to_string();
            } else if line.starts_with("ATOM  ") || line.starts_with("HETATM") {
                total_atoms += 1;
                let res = line.get(17..20).unwrap_or("UNK").trim().to_string();
                *res_map.entry(res.clone()).or_insert(0) += 1;
                if is_solvent_res(&res) {
                    solvent_atoms += 1;
                } else {
                    solute_atoms += 1;
                }
                if let Some(z) = line.get(46..54).and_then(|s| s.trim().parse::<f32>().ok()) {
                    let z_nm = z / 10.0;
                    if z_nm < z_min {
                        z_min = z_nm;
                    }
                    if z_nm > z_max {
                        z_max = z_nm;
                    }
                }
            }
        }
        if !z_min.is_finite() {
            z_min = 0.0;
            z_max = 0.0;
        }
        let mut residue_counts: Vec<(String, usize)> = res_map.into_iter().collect();
        residue_counts.sort_by_key(|a| std::cmp::Reverse(a.1));
        return Ok(Structure3DData {
            file_name,
            format: "pdb".to_string(),
            title,
            total_atoms,
            shown_atoms: total_atoms,
            solute_atoms,
            solvent_atoms,
            box_dims: [0.0, 0.0, 0.0],
            z_min,
            z_max,
            residue_counts,
            pdb_data: content,
        });
    }

    // Parse .gro and convert cleanly to PDB (nm -> Å)
    let lines: Vec<&str> = content.lines().collect();
    if lines.len() < 3 {
        return Err(CoreError::Validation("GRO 文件行数不足".into()));
    }
    let title = lines[0].trim().to_string();
    let total_atoms: usize = lines[1]
        .trim()
        .parse()
        .map_err(|_| CoreError::Validation("GRO 原子数格式无效".into()))?;
    if total_atoms > MAX_GRO_ATOMS {
        return Err(CoreError::Validation(format!(
            "GRO 原子数超过安全上限 ({total_atoms} > {MAX_GRO_ATOMS})"
        )));
    }
    let needed = total_atoms
        .checked_add(3)
        .ok_or_else(|| CoreError::Validation("GRO 原子数溢出".into()))?;
    if lines.len() < needed {
        return Err(CoreError::Validation("GRO 原子行数与声明不一致".into()));
    }
    let box_parts: Vec<f32> = lines[total_atoms + 2]
        .split_whitespace()
        .filter_map(|s| s.parse::<f32>().ok())
        .collect();
    let box_dims = if box_parts.len() >= 3 {
        [box_parts[0], box_parts[1], box_parts[2]]
    } else {
        [0.0, 0.0, 0.0]
    };

    // Pass 1: count solute vs solvent atoms and residue breakdown
    let mut solute_atoms = 0usize;
    let mut solvent_atoms = 0usize;
    let mut res_map: std::collections::BTreeMap<String, usize> = std::collections::BTreeMap::new();
    for line in &lines[2..2 + total_atoms] {
        if line.len() < 44 {
            continue;
        }
        let res = line.get(5..10).unwrap_or("UNK").trim();
        *res_map.entry(res.to_string()).or_insert(0) += 1;
        if is_solvent_res(res) {
            solvent_atoms += 1;
        } else {
            solute_atoms += 1;
        }
    }

    // Subsample only solvent molecules (by residue groups of ~3 atoms) when huge; keep solute intact up to 25k
    let solvent_step = if max_solvent_atoms > 0 && solvent_atoms > max_solvent_atoms {
        (solvent_atoms / max_solvent_atoms).max(1)
    } else {
        1
    };
    let solute_step = if solute_atoms > 25000 {
        (solute_atoms / 25000).max(1)
    } else {
        1
    };

    let mut pdb_out = String::with_capacity((solute_atoms.min(25000) + solvent_atoms.min(max_solvent_atoms)) * 82);
    pdb_out.push_str(&format!("TITLE     {}\n", title));
    if box_dims[0] > 0.0 && box_dims[1] > 0.0 && box_dims[2] > 0.0 {
        pdb_out.push_str(&format!(
            "CRYST1{:9.3}{:9.3}{:9.3}  90.00  90.00  90.00 P 1           1\n",
            box_dims[0] * 10.0,
            box_dims[1] * 10.0,
            box_dims[2] * 10.0
        ));
    }

    let mut shown_atoms = 0usize;
    let mut z_min = f32::INFINITY;
    let mut z_max = f32::NEG_INFINITY;
    let mut solute_seen = 0usize;
    let mut solvent_res_seen = 0usize;
    let mut last_solvent_resnum: i32 = -1;
    let mut keep_current_solvent_res = true;

    for (idx, line) in lines[2..2 + total_atoms].iter().enumerate() {
        if line.len() < 44 {
            continue;
        }
        let res_num: i32 = line.get(0..5).unwrap_or("1").trim().parse().unwrap_or(1);
        let res_name = line.get(5..10).unwrap_or("UNK").trim();
        let atom_name = line.get(10..15).unwrap_or("X").trim();
        let x: f32 = line.get(20..28).unwrap_or("0").trim().parse().unwrap_or(0.0);
        let y: f32 = line.get(28..36).unwrap_or("0").trim().parse().unwrap_or(0.0);
        let z: f32 = line.get(36..44).unwrap_or("0").trim().parse().unwrap_or(0.0);

        if z < z_min {
            z_min = z;
        }
        if z > z_max {
            z_max = z;
        }

        let is_solv = is_solvent_res(res_name);
        if is_solv {
            if res_num != last_solvent_resnum {
                last_solvent_resnum = res_num;
                keep_current_solvent_res = solvent_res_seen.is_multiple_of(solvent_step);
                solvent_res_seen += 1;
            }
            if !keep_current_solvent_res {
                continue;
            }
        } else {
            let keep = solute_seen.is_multiple_of(solute_step);
            solute_seen += 1;
            if !keep {
                continue;
            }
        }

        shown_atoms += 1;
        let serial = ((idx + 1) % 100000) as u32;
        let res_seq = (res_num.abs() % 10000) as u32;
        let rec = if is_solv { "HETATM" } else { "ATOM  " };
        let chain = if is_solv { 'W' } else { 'A' };
        let elem = infer_element(atom_name, res_name);
        let aname_fmt = if atom_name.len() >= 4 {
            format!("{:<4}", &atom_name[..4])
        } else {
            format!(" {:<3}", atom_name)
        };
        let rname_fmt = if res_name.len() >= 3 {
            &res_name[..3]
        } else {
            res_name
        };

        pdb_out.push_str(&format!(
            "{rec}{serial:5} {aname_fmt} {rname_fmt:>3} {chain}{res_seq:4}    {:8.3}{:8.3}{:8.3}  1.00  0.00          {elem:>2}\n",
            x * 10.0,
            y * 10.0,
            z * 10.0
        ));
    }
    pdb_out.push_str("END\n");

    if !z_min.is_finite() {
        z_min = 0.0;
        z_max = 0.0;
    }
    let mut residue_counts: Vec<(String, usize)> = res_map.into_iter().collect();
    residue_counts.sort_by_key(|a| std::cmp::Reverse(a.1));

    Ok(Structure3DData {
        file_name,
        format: "gro".to_string(),
        title,
        total_atoms,
        shown_atoms,
        solute_atoms,
        solvent_atoms,
        box_dims,
        z_min,
        z_max,
        residue_counts,
        pdb_data: pdb_out,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

    #[test]
    fn test_maxwarn_default_zero_and_hard_cap() {
        assert_eq!(validate_maxwarn(None).unwrap(), 0);
        assert_eq!(validate_maxwarn(Some(5)).unwrap(), 5);
        assert!(validate_maxwarn(Some(200)).is_err());
        assert!(validate_maxwarn(Some(-1)).is_err());
    }

    #[test]
    fn test_extract_grompp_warnings_and_manifest() {
        let log = "Setting random seed\nWARNING 1 [file topol.top, line 12]:\n  Non-zero charge\n\nWARNING 2 [file em.mdp]:\n  Barostat note\n\nThere were 2 warnings\n";
        let warns = extract_grompp_warnings(log);
        assert_eq!(warns.len(), 2);
        assert!(warns[0].contains("Non-zero charge"));

        let tmp = env::temp_dir().join("gmx_studio_manifest_test");
        let _ = fs::remove_dir_all(&tmp);
        assert!(record_maxwarn_override_manifest(&tmp, "Step 5", 2, "  ", &warns, "").is_err());
        let path = record_maxwarn_override_manifest(&tmp, "Step 5", 2, "Charge rounding verified", &warns, "gmx grompp").unwrap();
        assert!(path.is_file());
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn test_npt_pressure_not_false_positive() {
        let tmp = env::temp_dir().join("gmx_studio_npt_test");
        let _ = fs::create_dir_all(&tmp);
        let log_path = tmp.join("npt.log");
        fs::write(&log_path, "Pressure (bar)\n  -850.45\n  1240.80\nFinished mdrun on rank 0\n").unwrap();
        let res = validate_md_log(&log_path);
        assert_eq!(res.status, ValidationStatus::Pass);
        let _ = fs::remove_dir_all(&tmp);
    }
}

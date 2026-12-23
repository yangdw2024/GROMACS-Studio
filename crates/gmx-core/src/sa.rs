use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::Path;

use crate::text::{read_text_file_bounded, validate_fs_path, MAX_TEXT_READ_BYTES};
use crate::CoreError;

const MAX_SA_ATOMS: usize = 5_000_000;

/// Roll back a file from its `.bak` backup copy if present (restores overwritten disk state).
pub fn rollback_backup_file(path: &Path) -> Result<bool, CoreError> {
    validate_fs_path(path)?;
    let mut bak_os = path.as_os_str().to_os_string();
    bak_os.push(".bak");
    let bak = Path::new(&bak_os);
    if !bak.is_file() {
        return Ok(false);
    }
    fs::copy(bak, path)?;
    Ok(true)
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SolventDeleteStrategy {
    ZTop,
    ZBottom,
    Bottom,
    Top,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SolventDeleteResult {
    pub removed_molecules: usize,
    pub remaining_solvent_molecules: usize,
    pub total_atoms_after: usize,
    pub strategy: SolventDeleteStrategy,
    pub output_gro: String,
    pub output_top: String,
}

/// 区分真实空间 Z 坐标 (`z_top`/`z_bottom`) 与 GRO 记录顺序 (`bottom`/`top`) 的溶剂分子删除算法
pub fn delete_solvent_molecules_gro(
    in_gro: &Path,
    out_gro: &Path,
    in_top: &Path,
    out_top: &Path,
    solvent_resname: &str,
    delete_count: usize,
    strategy: SolventDeleteStrategy,
) -> Result<SolventDeleteResult, CoreError> {
    if in_gro == out_gro || in_top == out_top {
        return Err(CoreError::Validation(
            "SA 输出路径不能与输入路径相同，禁止原地覆盖 GRO/TOP".into(),
        ));
    }
    for existing in [out_gro, out_top] {
        if existing.exists() {
            let mut bak = existing.as_os_str().to_os_string();
            bak.push(".bak");
            fs::copy(existing, Path::new(&bak))?;
        }
    }
    let content = read_text_file_bounded(in_gro, MAX_TEXT_READ_BYTES)?;
    let lines: Vec<&str> = content.lines().collect();
    if lines.len() < 3 {
        return Err(CoreError::Validation("GRO 文件行数不足".into()));
    }
    let title = lines[0];
    let total_atoms: usize = lines[1]
        .trim()
        .parse()
        .map_err(|_| CoreError::Validation("GRO 原子数无效".into()))?;
    if total_atoms > MAX_SA_ATOMS {
        return Err(CoreError::Validation(format!(
            "GRO 原子数超过安全上限 ({total_atoms} > {MAX_SA_ATOMS})"
        )));
    }
    let needed = total_atoms
        .checked_add(3)
        .ok_or_else(|| CoreError::Validation("GRO 原子数溢出".into()))?;
    if lines.len() < needed {
        return Err(CoreError::Validation("GRO 原子行数不足".into()));
    }
    let box_line = lines[total_atoms + 2];
    let atom_lines = &lines[2..total_atoms + 2];

    #[derive(Clone)]
    struct MolGroup<'a> {
        res_key: String,
        is_solvent: bool,
        mean_z: f64,
        lines: Vec<&'a str>,
    }

    let mut groups: Vec<MolGroup<'_>> = Vec::new();
    for line in atom_lines {
        if line.len() < 44 {
            continue;
        }
        let res_id_name = line[0..10].trim().to_string();
        let res_name = line[5..10].trim();
        let z_val = line[36..44].trim().parse::<f64>().unwrap_or(0.0);
        let is_solv = res_name.eq_ignore_ascii_case(solvent_resname.trim());

        if let Some(last) = groups.last_mut() {
            if last.res_key == res_id_name && last.is_solvent == is_solv {
                let n = last.lines.len() as f64;
                last.mean_z = (last.mean_z * n + z_val) / (n + 1.0);
                last.lines.push(line);
                continue;
            }
        }
        groups.push(MolGroup {
            res_key: res_id_name,
            is_solvent: is_solv,
            mean_z: z_val,
            lines: vec![line],
        });
    }

    let mut solvent_indices: Vec<(usize, f64)> = groups
        .iter()
        .enumerate()
        .filter(|(_, g)| g.is_solvent)
        .map(|(idx, g)| (idx, g.mean_z))
        .collect();

    let total_solv = solvent_indices.len();
    let to_remove = delete_count.min(total_solv);

    match strategy {
        SolventDeleteStrategy::ZTop => {
            solvent_indices.sort_by(|a, b| b.1.total_cmp(&a.1));
        }
        SolventDeleteStrategy::ZBottom => {
            solvent_indices.sort_by(|a, b| a.1.total_cmp(&b.1));
        }
        SolventDeleteStrategy::Top => {
            // GRO 记录顺序最前
        }
        SolventDeleteStrategy::Bottom => {
            solvent_indices.reverse();
        }
    }

    let remove_set: std::collections::HashSet<usize> =
        solvent_indices.into_iter().take(to_remove).map(|(i, _)| i).collect();

    let mut kept_lines: Vec<String> = Vec::with_capacity(total_atoms);
    let mut atom_idx = 1usize;
    for (g_idx, grp) in groups.into_iter().enumerate() {
        if remove_set.contains(&g_idx) {
            continue;
        }
        for raw_line in grp.lines {
            let prefix = &raw_line[..15.min(raw_line.len())];
            let suffix = if raw_line.len() > 20 { &raw_line[20..] } else { "" };
            kept_lines.push(format!("{prefix}{:>5}{suffix}", atom_idx % 100_000));
            atom_idx += 1;
        }
    }

    let mut out_buf = String::new();
    out_buf.push_str(title);
    out_buf.push('\n');
    out_buf.push_str(&format!("{:>5}\n", kept_lines.len()));
    for l in &kept_lines {
        out_buf.push_str(l);
        out_buf.push('\n');
    }
    out_buf.push_str(box_line);
    out_buf.push('\n');
    fs::write(out_gro, out_buf)?;

    // 同步更新 .top [ molecules ] 段
    let remaining_solv = total_solv - to_remove;
    if in_top.is_file() {
        let top_raw = read_text_file_bounded(in_top, MAX_TEXT_READ_BYTES)?;
        let updated_top = update_top_molecules_count(&top_raw, solvent_resname, remaining_solv);
        fs::write(out_top, updated_top)?;
    }

    Ok(SolventDeleteResult {
        removed_molecules: to_remove,
        remaining_solvent_molecules: remaining_solv,
        total_atoms_after: kept_lines.len(),
        strategy,
        output_gro: out_gro.display().to_string(),
        output_top: out_top.display().to_string(),
    })
}

fn update_top_molecules_count(top_raw: &str, mol_name: &str, new_count: usize) -> String {
    let mut in_molecules = false;
    let mut out = Vec::new();
    let mut counts: HashMap<String, usize> = HashMap::new();
    counts.insert(mol_name.to_ascii_uppercase(), new_count);

    for line in top_raw.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            in_molecules = trimmed.to_ascii_lowercase().contains("molecules");
            out.push(line.to_string());
            continue;
        }
        if in_molecules && !trimmed.is_empty() && !trimmed.starts_with(';') {
            let parts: Vec<&str> = trimmed.split_whitespace().collect();
            if parts.len() >= 2 && parts[0].eq_ignore_ascii_case(mol_name) {
                if new_count == 0 {
                    out.push(format!("; {line} (evaporated to 0)"));
                } else {
                    out.push(format!("{:<12} {}", parts[0], new_count));
                }
                continue;
            }
        }
        out.push(line.to_string());
    }
    out.join("\n") + "\n"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn z_top_removes_highest_z_molecules_regardless_of_record_order() {
        let dir = std::env::temp_dir().join("gmx_studio_sa_test");
        let _ = fs::create_dir_all(&dir);
        let in_gro = dir.join("in.gro");
        let out_gro = dir.join("out.gro");
        let in_top = dir.join("in.top");
        let out_top = dir.join("out.top");

        let gro = "\
SA Test
4
    1SOL     OW    1   1.000   1.000   1.000
    2SOL     OW    2   1.000   1.000   9.500
    3SOL     OW    3   1.000   1.000   2.000
    4MOL      C    4   1.000   1.000   0.500
   5.00000   5.00000  10.00000
";
        let top = "[ molecules ]\nMOL 1\nSOL 3\n";
        fs::write(&in_gro, gro).unwrap();
        fs::write(&in_top, top).unwrap();

        let res = delete_solvent_molecules_gro(
            &in_gro,
            &out_gro,
            &in_top,
            &out_top,
            "SOL",
            1,
            SolventDeleteStrategy::ZTop,
        )
        .unwrap();

        assert_eq!(res.removed_molecules, 1);
        assert_eq!(res.remaining_solvent_molecules, 2);
        let out_content = fs::read_to_string(&out_gro).unwrap();
        assert!(!out_content.contains("9.500"));
        assert!(out_content.contains("1.000   1.000   1.000"));
        assert!(out_content.contains("1.000   1.000   2.000"));
        let top_out = fs::read_to_string(&out_top).unwrap();
        assert!(top_out.contains("SOL          2"));
        let _ = fs::remove_dir_all(&dir);
    }
}

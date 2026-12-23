use serde::{Deserialize, Serialize};
use std::path::Path;

use crate::text::{read_text_file_bounded, validate_cli_arg, MAX_TEXT_READ_BYTES};
use crate::validation::{validate_gro_structure, validate_maxwarn, ValidationStatus};
use crate::CoreError;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommandSpec {
    pub program: String,
    pub args: Vec<String>,
    pub stdin: Option<String>,
    pub description: String,
}

impl CommandSpec {
    pub fn new(program: &str, args: Vec<String>, description: &str) -> Self {
        Self {
            program: program.to_string(),
            args,
            stdin: None,
            description: description.to_string(),
        }
    }

    pub fn with_stdin(mut self, stdin: Option<String>) -> Self {
        self.stdin = stdin;
        self
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MdPipelineConfig {
    pub gmx: String,
    pub ff: String,
    pub water: String,
    pub ion_conc: f64,
    pub pdb: String,
    pub use_existing_top: bool,
    pub se_gro: String,
    pub se_top: String,
    pub skip_editconf: bool,
    pub skip_solvate: bool,
    pub skip_genion: bool,
    pub box_params: Vec<String>,
    pub extra_em: Vec<String>,
    pub extra_mdrun: Vec<String>,
    pub maxwarn: Option<i32>,
}

pub fn build_grompp_command(
    gmx: &str,
    mdp: &str,
    ingro: &str,
    tpr: &str,
    top: &str,
    with_r: bool,
    maxwarn: Option<i32>,
) -> Result<CommandSpec, CoreError> {
    let mw = validate_maxwarn(maxwarn)?;
    let mut args = vec![
        "grompp".into(),
        "-f".into(),
        mdp.into(),
        "-c".into(),
        ingro.into(),
    ];
    if with_r {
        args.push("-r".into());
        args.push(ingro.into());
    }
    args.extend([
        "-p".into(),
        top.into(),
        "-o".into(),
        tpr.into(),
        "-maxwarn".into(),
        mw.to_string(),
    ]);
    Ok(CommandSpec::new(gmx, args, &format!("grompp ({tpr})")))
}

pub fn build_full_md_pipeline(cfg: &MdPipelineConfig) -> Result<Vec<CommandSpec>, CoreError> {
    let mw = validate_maxwarn(cfg.maxwarn)?;
    let mut cmds = Vec::new();
    let (mut current_gro, top) = if cfg.use_existing_top {
        (
            if cfg.se_gro.is_empty() { "input.gro".to_string() } else { cfg.se_gro.clone() },
            if cfg.se_top.is_empty() { "topol.top".to_string() } else { cfg.se_top.clone() },
        )
    } else {
        cmds.push(CommandSpec::new(
            &cfg.gmx,
            vec![
                "pdb2gmx".into(),
                "-f".into(),
                cfg.pdb.clone(),
                "-o".into(),
                "protein.gro".into(),
                "-p".into(),
                "topol.top".into(),
                "-i".into(),
                "posre.itp".into(),
                "-ff".into(),
                cfg.ff.clone(),
                "-water".into(),
                cfg.water.clone(),
                "-ignh".into(),
            ],
            "Step 1: pdb2gmx",
        ));
        ("protein.gro".to_string(), "topol.top".to_string())
    };

    if !cfg.skip_editconf {
        let mut args = vec![
            "editconf".into(),
            "-f".into(),
            current_gro,
            "-o".into(),
            "protein_box.gro".into(),
        ];
        args.extend(cfg.box_params.clone());
        cmds.push(CommandSpec::new(&cfg.gmx, args, "Step 2: editconf"));
        current_gro = "protein_box.gro".to_string();
    }

    if !cfg.skip_solvate {
        cmds.push(CommandSpec::new(
            &cfg.gmx,
            vec![
                "solvate".into(),
                "-cp".into(),
                current_gro,
                "-o".into(),
                "protein_solv.gro".into(),
                "-p".into(),
                top.clone(),
            ],
            "Step 3: solvate",
        ));
        current_gro = "protein_solv.gro".to_string();
    }

    if !cfg.skip_genion {
        cmds.push(build_grompp_command(
            &cfg.gmx,
            "ions.mdp",
            &current_gro,
            "ions.tpr",
            &top,
            false,
            Some(mw),
        )?);
        cmds.push(CommandSpec::new(
            &cfg.gmx,
            vec![
                "genion".into(),
                "-s".into(),
                "ions.tpr".into(),
                "-o".into(),
                "protein_ions.gro".into(),
                "-p".into(),
                top.clone(),
                "-pname".into(),
                "NA".into(),
                "-nname".into(),
                "CL".into(),
                "-neutral".into(),
                "-conc".into(),
                format!("{:.3}", cfg.ion_conc),
                "-quiet".into(),
            ],
            "Step 4: genion",
        ));
        current_gro = "protein_ions.gro".to_string();
    }

    let stages = [
        ("em.mdp", current_gro.as_str(), "em.tpr", false, "em", true),
        ("nvt.mdp", "em.gro", "nvt.tpr", true, "nvt", false),
        ("npt.mdp", "nvt.gro", "npt.tpr", true, "npt", false),
        ("md.mdp", "npt.gro", "md.tpr", true, "md", false),
    ];

    for (mdp, ingro, tpr, with_r, deffnm, is_em) in stages {
        cmds.push(build_grompp_command(&cfg.gmx, mdp, ingro, tpr, &top, with_r, Some(mw))?);
        let mut mdrun_args = if is_em {
            vec!["mdrun".into(), "-v".into(), "-deffnm".into(), deffnm.into()]
        } else {
            vec!["mdrun".into(), "-deffnm".into(), deffnm.into()]
        };
        if is_em {
            mdrun_args.extend(cfg.extra_em.clone());
        } else {
            mdrun_args.extend(cfg.extra_mdrun.clone());
        }
        cmds.push(CommandSpec::new(&cfg.gmx, mdrun_args, &format!("mdrun ({deffnm})")));
    }

    Ok(cmds)
}

#[allow(clippy::too_many_arguments)]
pub fn build_analysis_command(
    key: &str,
    gmx: &str,
    tpr: &str,
    xtc: &str,
    edr: &str,
    ndx: &str,
    wd: &Path,
    b: f64,
    e: f64,
    dt: f64,
    sel: &str,
    ref_grp: &str,
    out: &str,
) -> Option<CommandSpec> {
    let mut args = vec![];
    let add_time_and_ndx = |cmd_args: &mut Vec<String>| {
        if b > 0.0 {
            cmd_args.extend(["-b".into(), b.to_string()]);
        }
        if e > 0.0 {
            cmd_args.extend(["-e".into(), e.to_string()]);
        }
        if dt > 0.0 {
            cmd_args.extend(["-dt".into(), dt.to_string()]);
        }
        if !ndx.is_empty() && wd.join(ndx).exists() {
            cmd_args.extend(["-n".into(), ndx.into()]);
        }
    };

    let mut stdin_in: Option<String> = None;
    let step_name: &str;

    let canonical_key = match key {
        "rmsd" => "rms",
        other => other,
    };

    match canonical_key {
        "energy" => {
            step_name = "能量分析";
            let terms = if sel.trim().is_empty() { "Potential" } else { sel.trim() };
            stdin_in = Some(format!("{}\n\n", terms.split_whitespace().collect::<Vec<_>>().join("\n")));
            args.extend([
                "energy".into(),
                "-f".into(),
                edr.into(),
                "-o".into(),
                if out.is_empty() { "energy.xvg" } else { out }.into(),
            ]);
            if b > 0.0 {
                args.extend(["-b".into(), b.to_string()]);
            }
            if e > 0.0 {
                args.extend(["-e".into(), e.to_string()]);
            }
        }
        "rms" | "rmsf" | "gyrate" | "sasa" | "density" | "msd" | "hbond" | "rdf" | "distance" | "angle"
        | "pairdist" | "covar" | "eigenvalue" | "principal" | "trajectory" | "cluster" | "saltbr" | "do_dssp"
        | "mindist" | "rama" | "anaeig" | "sham" | "dipdip" => {
            step_name = canonical_key;
            args.extend([
                canonical_key.into(),
                "-s".into(),
                tpr.into(),
                "-f".into(),
                xtc.into(),
            ]);
            if !out.is_empty() {
                let flag = match canonical_key {
                    "distance" => "-oav",
                    "angle" => "-ov",
                    "mindist" => "-od",
                    _ => "-o",
                };
                args.extend([flag.into(), out.into()]);
            }
            if canonical_key == "msd" {
                args.extend(["-trestart".into(), "100".into()]);
            }
            if !sel.trim().is_empty() {
                if !ref_grp.trim().is_empty()
                    && matches!(canonical_key, "rms" | "rdf" | "hbond" | "pairdist" | "covar" | "mindist")
                {
                    stdin_in = Some(format!("{}\n{}\n", ref_grp.trim(), sel.trim()));
                } else {
                    stdin_in = Some(format!("{}\n", sel.trim()));
                }
            }
            add_time_and_ndx(&mut args);
        }
        _ => return None,
    }

    if validate_cli_arg(gmx, "gmx").is_err()
        || args.iter().any(|a| validate_cli_arg(a, "arg").is_err())
    {
        return None;
    }

    Some(CommandSpec::new(gmx, args, step_name).with_stdin(stdin_in))
}

pub fn parse_ndx_groups(ndx_path: &Path) -> Vec<(usize, String)> {
    let Ok(content) = read_text_file_bounded(ndx_path, MAX_TEXT_READ_BYTES) else {
        return Vec::new();
    };
    let mut groups = Vec::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            let name = trimmed[1..trimmed.len() - 1].trim().to_string();
            if !name.is_empty() {
                groups.push((groups.len(), name));
            }
        }
    }
    groups
}

pub fn convert_ps_to_mmpbsa_frames(start_ps: f64, end_ps: f64, traj_dt_ps: f64) -> Result<(usize, usize), CoreError> {
    if traj_dt_ps <= 0.0 {
        return Err(CoreError::Validation("轨迹帧间隔 traj_dt_ps 必须大于 0".into()));
    }
    let start_frame = (start_ps / traj_dt_ps).floor().max(0.0) as usize + 1;
    let end_frame = if end_ps <= 0.0 {
        start_frame
    } else {
        ((end_ps / traj_dt_ps).floor().max(0.0) as usize + 1).max(start_frame)
    };
    Ok((start_frame, end_frame))
}

pub fn detect_existing_sa_loops(wd: &Path, prefix: &str) -> (usize, Option<usize>) {
    let Ok(entries) = std::fs::read_dir(wd) else {
        return (1, None);
    };
    let mut completed = Vec::new();
    for entry in entries.flatten() {
        let fname = entry.file_name().to_string_lossy().to_string();
        if let Some(rest) = fname.strip_prefix(&format!("{prefix}_")) {
            if let Some(num_str) = rest.strip_suffix(".gro") {
                if let Ok(loop_idx) = num_str.parse::<usize>() {
                    let gro_p = wd.join(format!("{prefix}_{loop_idx}.gro"));
                    let top_p = wd.join(format!("{prefix}_{loop_idx}.top"));
                    let pending_p = wd.join(format!("{prefix}_{loop_idx}_pending.top"));
                    if !pending_p.exists()
                        && top_p.is_file()
                        && validate_gro_structure(&gro_p).status == ValidationStatus::Pass
                    {
                        completed.push(loop_idx);
                    }
                }
            }
        }
    }
    if let Some(&max_done) = completed.iter().max() {
        (max_done + 1, Some(max_done))
    } else {
        (1, None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_pipeline_uses_default_maxwarn_zero() {
        let cfg = MdPipelineConfig {
            gmx: "gmx".into(),
            ff: "amber99sb-ildn".into(),
            water: "tip3p".into(),
            ion_conc: 0.15,
            pdb: "protein.pdb".into(),
            use_existing_top: false,
            se_gro: String::new(),
            se_top: String::new(),
            skip_editconf: false,
            skip_solvate: false,
            skip_genion: false,
            box_params: vec!["-bt".into(), "cubic".into(), "-d".into(), "1.0".into()],
            extra_em: vec![],
            extra_mdrun: vec![],
            maxwarn: None,
        };
        let cmds = build_full_md_pipeline(&cfg).unwrap();
        assert_eq!(cmds.len(), 13);
        let grompp_cmds: Vec<_> = cmds.iter().filter(|c| c.args.first().map(|s| s.as_str()) == Some("grompp")).collect();
        assert_eq!(grompp_cmds.len(), 5);
        for gc in grompp_cmds {
            let idx = gc.args.iter().position(|a| a == "-maxwarn").unwrap();
            assert_eq!(gc.args[idx + 1], "0");
        }
    }

    #[test]
    fn test_analysis_aliases_rmsd_mindist_rama() {
        let wd = Path::new(".");
        let rmsd = build_analysis_command("rmsd", "gmx", "md.tpr", "md.xtc", "", "", wd, 0.0, 0.0, 0.0, "Backbone", "Backbone", "rmsd.xvg").unwrap();
        assert_eq!(rmsd.args[0], "rms");
        let mindist = build_analysis_command("mindist", "gmx", "md.tpr", "md.xtc", "", "", wd, 0.0, 0.0, 0.0, "Protein", "SOL", "mindist.xvg").unwrap();
        assert_eq!(mindist.args[0], "mindist");
        assert!(mindist.args.contains(&"-od".to_string()));
        assert!(build_analysis_command("rama", "gmx", "md.tpr", "md.xtc", "", "", wd, 0.0, 0.0, 0.0, "Protein", "", "rama.xvg").is_some());
    }

    #[test]
    fn test_mmpbsa_frame_conversion() {
        assert_eq!(convert_ps_to_mmpbsa_frames(0.0, 1000.0, 10.0).unwrap(), (1, 101));
        assert!(convert_ps_to_mmpbsa_frames(0.0, 100.0, 0.0).is_err());
    }
}

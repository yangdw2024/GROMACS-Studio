use std::path::Path;

use gmx_core::{
    runner::{
        build_analysis_command, build_full_md_pipeline, convert_ps_to_mmpbsa_frames,
        detect_existing_sa_loops, parse_ndx_groups, CommandSpec, MdPipelineConfig,
    },
    targets::build_ssh_command,
    validation::{
        extract_grompp_warnings, parse_gro_preview, record_maxwarn_override_manifest,
        validate_gro_structure, validate_maxwarn, validate_md_log, DEFAULT_MAXWARN,
        MAXWARN_HARD_CAP, SA_SAFE_MAXWARN,
    },
};
use rmcp::{
    model::{CallToolResult, Content, ServerCapabilities, ServerInfo},
    schemars, tool, Error as McpError, ServerHandler,
};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default)]
pub struct GmxMcpServer;

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct WorkspaceInspectParams {
    #[schemars(description = "Absolute path to the GROMACS simulation workspace directory")]
    pub workspace_dir: String,
    #[schemars(description = "Optional SA loop prefix (default: sa_loop)")]
    pub sa_prefix: Option<String>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct ValidateFilesParams {
    #[schemars(description = "Optional path to .gro file for structural & box geometry check")]
    pub gro_path: Option<String>,
    #[schemars(description = "Optional path to md.log file for physical convergence & error check")]
    pub log_path: Option<String>,
    #[schemars(description = "Whether the md.log comes from an NPT simulation")]
    pub is_npt: Option<bool>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct BuildMdPipelineParams {
    pub gmx_bin: Option<String>,
    pub ff: Option<String>,
    pub water: Option<String>,
    pub ion_conc: Option<f64>,
    pub pdb: Option<String>,
    pub use_existing_top: Option<bool>,
    pub se_gro: Option<String>,
    pub se_top: Option<String>,
    pub maxwarn: Option<i32>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct CheckGromppSafetyParams {
    pub maxwarn: i32,
    pub reason: Option<String>,
    pub workspace_dir: Option<String>,
    pub step_name: Option<String>,
    pub grompp_stderr: Option<String>,
    pub command: Option<String>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct ParseNdxAndMmpbsaParams {
    pub ndx_path: Option<String>,
    pub start_ps: Option<f64>,
    pub end_ps: Option<f64>,
    pub dt_ps: Option<f64>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct PreviewGroParams {
    pub gro_path: String,
    pub max_atoms: Option<usize>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct BuildRemoteSshParams {
    pub host: String,
    pub user: String,
    pub port: Option<u16>,
    pub key_path: Option<String>,
    pub remote_env_script: Option<String>,
    pub remote_workdir: String,
    pub gmx_bin: Option<String>,
    pub program_args: Vec<String>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct BuildAnalysisParams {
    pub gmx_bin: Option<String>,
    pub tool_name: String,
    pub tpr_file: String,
    pub traj_file: String,
    pub edr_file: Option<String>,
    pub ndx_file: Option<String>,
    pub work_dir: String,
    pub b_ps: Option<f64>,
    pub e_ps: Option<f64>,
    pub dt_ps: Option<f64>,
    pub selection: Option<String>,
    pub ref_group: Option<String>,
    pub output_file: String,
}

#[derive(Debug, Serialize)]
struct WorkspaceSummary {
    workspace_dir: String,
    exists: bool,
    gro_files: Vec<String>,
    top_files: Vec<String>,
    mdp_files: Vec<String>,
    ndx_files: Vec<String>,
    log_files: Vec<String>,
    next_sa_loop: usize,
    last_completed_sa_loop: Option<usize>,
}

#[tool(tool_box)]
impl GmxMcpServer {
    pub fn new() -> Self {
        Self
    }

    #[tool(
        description = "Inspect a GROMACS simulation directory: list .gro, .top, .mdp, .ndx, .log files and detect existing SA evaporation loops."
    )]
    async fn inspect_workspace(
        &self,
        #[tool(aggr)] params: WorkspaceInspectParams,
    ) -> Result<CallToolResult, McpError> {
        let dir = Path::new(&params.workspace_dir);
        let prefix = params.sa_prefix.as_deref().unwrap_or("sa_loop");
        let (next_loop, last_done) = if dir.is_dir() {
            detect_existing_sa_loops(dir, prefix)
        } else {
            (1, None)
        };
        let mut summary = WorkspaceSummary {
            workspace_dir: params.workspace_dir.clone(),
            exists: dir.is_dir(),
            gro_files: Vec::new(),
            top_files: Vec::new(),
            mdp_files: Vec::new(),
            ndx_files: Vec::new(),
            log_files: Vec::new(),
            next_sa_loop: next_loop,
            last_completed_sa_loop: last_done,
        };

        if dir.is_dir() {
            if let Ok(entries) = std::fs::read_dir(dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                        let lower = name.to_ascii_lowercase();
                        if lower.ends_with(".gro") {
                            summary.gro_files.push(name.to_string());
                        } else if lower.ends_with(".top") {
                            summary.top_files.push(name.to_string());
                        } else if lower.ends_with(".mdp") {
                            summary.mdp_files.push(name.to_string());
                        } else if lower.ends_with(".ndx") {
                            summary.ndx_files.push(name.to_string());
                        } else if lower.ends_with(".log") {
                            summary.log_files.push(name.to_string());
                        }
                    }
                }
            }
            summary.gro_files.sort();
            summary.top_files.sort();
            summary.mdp_files.sort();
            summary.ndx_files.sort();
            summary.log_files.sort();
        }

        Ok(CallToolResult::success(vec![Content::text(
            serde_json::to_string_pretty(&summary).unwrap_or_default(),
        )]))
    }

    #[tool(
        description = "Validate a .gro structure file and/or md.log simulation log for physical sanity, NaN/Inf, LINCS warnings, and NPT exemptions."
    )]
    async fn validate_structure_and_log(
        &self,
        #[tool(aggr)] params: ValidateFilesParams,
    ) -> Result<CallToolResult, McpError> {
        let mut out = serde_json::Map::new();
        if let Some(gro) = params.gro_path {
            let res = validate_gro_structure(Path::new(&gro));
            out.insert(
                "gro_validation".into(),
                serde_json::to_value(res).unwrap_or_default(),
            );
        }
        if let Some(log) = params.log_path {
            let res = validate_md_log(Path::new(&log));
            out.insert(
                "log_validation".into(),
                serde_json::to_value(res).unwrap_or_default(),
            );
        }
        Ok(CallToolResult::success(vec![Content::text(
            serde_json::to_string_pretty(&out).unwrap_or_default(),
        )]))
    }

    #[tool(
        description = "Generate a safe, non-executing dry-run GROMACS MD pipeline (pdb2gmx -> editconf -> solvate -> genion -> EM -> NVT -> NPT -> Production MD) with -maxwarn validation."
    )]
    async fn build_md_pipeline_dry_run(
        &self,
        #[tool(aggr)] params: BuildMdPipelineParams,
    ) -> Result<CallToolResult, McpError> {
        let cfg = MdPipelineConfig {
            gmx: params.gmx_bin.unwrap_or_else(|| "gmx".into()),
            ff: params.ff.unwrap_or_else(|| "amber99sb-ildn".into()),
            water: params.water.unwrap_or_else(|| "tip3p".into()),
            ion_conc: params.ion_conc.unwrap_or(0.15),
            pdb: params.pdb.unwrap_or_else(|| "protein.pdb".into()),
            use_existing_top: params.use_existing_top.unwrap_or(false),
            se_gro: params.se_gro.unwrap_or_default(),
            se_top: params.se_top.unwrap_or_default(),
            skip_editconf: false,
            skip_solvate: false,
            skip_genion: false,
            box_params: vec!["-bt".into(), "cubic".into(), "-d".into(), "1.0".into()],
            extra_em: vec![],
            extra_mdrun: vec![],
            maxwarn: Some(params.maxwarn.unwrap_or(DEFAULT_MAXWARN)),
        };
        match build_full_md_pipeline(&cfg) {
            Ok(cmds) => Ok(CallToolResult::success(vec![Content::text(
                serde_json::to_string_pretty(&cmds).unwrap_or_default(),
            )])),
            Err(e) => Ok(CallToolResult::error(vec![Content::text(e.to_string())])),
        }
    }

    #[tool(
        description = "Check -maxwarn safety policy (default=0, SA<=5, hard cap=10) and optionally record an audit entry to simulation_manifest.json."
    )]
    async fn check_grompp_safety(
        &self,
        #[tool(aggr)] params: CheckGromppSafetyParams,
    ) -> Result<CallToolResult, McpError> {
        match validate_maxwarn(Some(params.maxwarn)) {
            Ok(w) => {
                let warnings_list = params
                    .grompp_stderr
                    .as_deref()
                    .map(extract_grompp_warnings)
                    .unwrap_or_default();
                let mut payload = serde_json::json!({
                    "allowed": true,
                    "maxwarn": w,
                    "default_maxwarn": DEFAULT_MAXWARN,
                    "sa_safe_maxwarn": SA_SAFE_MAXWARN,
                    "hard_cap": MAXWARN_HARD_CAP,
                    "extracted_warnings": warnings_list,
                });
                if w > 0 {
                    if let (Some(ws), Some(reason)) = (params.workspace_dir, params.reason) {
                        let step = params.step_name.unwrap_or_else(|| "grompp".into());
                        let cmd = params.command.unwrap_or_else(|| "gmx grompp".into());
                        match record_maxwarn_override_manifest(
                            Path::new(&ws),
                            &step,
                            w,
                            &reason,
                            &warnings_list,
                            &cmd,
                        ) {
                            Ok(manifest_path) => {
                                payload["manifest_recorded"] = serde_json::json!(true);
                                payload["manifest_path"] =
                                    serde_json::json!(manifest_path.display().to_string());
                            }
                            Err(e) => {
                                payload["manifest_recorded"] = serde_json::json!(false);
                                payload["manifest_error"] = serde_json::json!(e.to_string());
                            }
                        }
                    }
                }
                Ok(CallToolResult::success(vec![Content::text(
                    serde_json::to_string_pretty(&payload).unwrap_or_default(),
                )]))
            }
            Err(e) => Ok(CallToolResult::error(vec![Content::text(e.to_string())])),
        }
    }

    #[tool(
        description = "Parse a GROMACS .ndx index file into group names and/or convert ps time range to 1-based MMPBSA frame indices."
    )]
    async fn parse_ndx_and_convert_mmpbsa(
        &self,
        #[tool(aggr)] params: ParseNdxAndMmpbsaParams,
    ) -> Result<CallToolResult, McpError> {
        let mut out = serde_json::Map::new();
        if let Some(ndx) = params.ndx_path {
            out.insert(
                "ndx_groups".into(),
                serde_json::to_value(parse_ndx_groups(Path::new(&ndx))).unwrap_or_default(),
            );
        }
        if let (Some(start), Some(end), Some(dt)) = (params.start_ps, params.end_ps, params.dt_ps) {
            match convert_ps_to_mmpbsa_frames(start, end, dt) {
                Ok((s_frame, e_frame)) => {
                    out.insert(
                        "mmpbsa_frames".into(),
                        serde_json::json!({
                            "start_frame_1based": s_frame,
                            "end_frame_1based": e_frame,
                            "total_frames": e_frame - s_frame + 1,
                        }),
                    );
                }
                Err(e) => {
                    return Ok(CallToolResult::error(vec![Content::text(e.to_string())]));
                }
            }
        }
        Ok(CallToolResult::success(vec![Content::text(
            serde_json::to_string_pretty(&out).unwrap_or_default(),
        )]))
    }

    #[tool(
        description = "Parse a .gro file into box dimensions and 3D atom coordinates for WebGPU/3D viewport or AI inspection."
    )]
    async fn preview_gro_structure(
        &self,
        #[tool(aggr)] params: PreviewGroParams,
    ) -> Result<CallToolResult, McpError> {
        match parse_gro_preview(Path::new(&params.gro_path), params.max_atoms.unwrap_or(5000)) {
            Ok(preview) => Ok(CallToolResult::success(vec![Content::text(
                serde_json::to_string_pretty(&preview).unwrap_or_default(),
            )])),
            Err(e) => Ok(CallToolResult::error(vec![Content::text(e.to_string())])),
        }
    }

    #[tool(
        description = "Build a safely POSIX-quoted remote SSH command for executing GROMACS on a Linux HPC/cluster node."
    )]
    async fn build_remote_ssh_command(
        &self,
        #[tool(aggr)] params: BuildRemoteSshParams,
    ) -> Result<CallToolResult, McpError> {
        let gmx = params.gmx_bin.unwrap_or_else(|| "gmx".into());
        let inner = CommandSpec::new(&gmx, params.program_args, "Remote GROMACS Command");
        match build_ssh_command(
            &params.host,
            params.port.unwrap_or(22),
            &params.user,
            params.key_path.as_deref(),
            params.remote_env_script.as_deref(),
            &params.remote_workdir,
            &inner,
        ) {
            Ok(spec) => Ok(CallToolResult::success(vec![Content::text(
                serde_json::to_string_pretty(&spec).unwrap_or_default(),
            )])),
            Err(e) => Ok(CallToolResult::error(vec![Content::text(e.to_string())])),
        }
    }

    #[tool(
        description = "Build a GROMACS trajectory analysis command (rmsd, rmsf, gyrate, sasa, hbond, rdf, msd, energy, mindist, cluster, covar, anaeig, sham, density, dipdip, angle, distance, rama, trjconv)."
    )]
    async fn build_analysis_tool_command(
        &self,
        #[tool(aggr)] params: BuildAnalysisParams,
    ) -> Result<CallToolResult, McpError> {
        let gmx = params.gmx_bin.unwrap_or_else(|| "gmx".into());
        match build_analysis_command(
            &params.tool_name,
            &gmx,
            &params.tpr_file,
            &params.traj_file,
            params.edr_file.as_deref().unwrap_or("ener.edr"),
            params.ndx_file.as_deref().unwrap_or(""),
            Path::new(&params.work_dir),
            params.b_ps.unwrap_or(0.0),
            params.e_ps.unwrap_or(0.0),
            params.dt_ps.unwrap_or(0.0),
            params.selection.as_deref().unwrap_or(""),
            params.ref_group.as_deref().unwrap_or(""),
            &params.output_file,
        ) {
            Some(spec) => Ok(CallToolResult::success(vec![Content::text(
                serde_json::to_string_pretty(&spec).unwrap_or_default(),
            )])),
            None => Ok(CallToolResult::error(vec![Content::text(format!(
                "Unsupported analysis tool key: {}",
                params.tool_name
            ))])),
        }
    }
}

#[tool(tool_box)]
impl ServerHandler for GmxMcpServer {
    fn get_info(&self) -> ServerInfo {
        ServerInfo {
            instructions: Some(
                "GROMACS-Studio MCP Server: inspect simulation workspaces, validate .gro/md.log files, build dry-run MD/analysis pipelines, enforce -maxwarn 0 safety policies, convert MMPBSA frames, and construct POSIX-safe SSH commands for Linux HPC nodes."
                    .into(),
            ),
            capabilities: ServerCapabilities::builder().enable_tools().build(),
            ..Default::default()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mcp_server_initializes_cleanly() {
        let server = GmxMcpServer::new();
        let info = server.get_info();
        assert!(info.capabilities.tools.is_some());
    }
}

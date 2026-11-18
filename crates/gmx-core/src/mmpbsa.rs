use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MmpbsaConfig {
    pub startframe: usize,
    pub endframe: usize,
    pub interval: usize,
    pub enable_gb: bool,
    pub igb: u8,
    pub saltcon: f64,
    pub enable_pb: bool,
    pub istrng: f64,
    pub enable_decomp: bool,
    pub enable_ie: bool,
}

impl Default for MmpbsaConfig {
    fn default() -> Self {
        Self {
            startframe: 1,
            endframe: 100,
            interval: 1,
            enable_gb: true,
            igb: 5,
            saltcon: 0.15,
            enable_pb: false,
            istrng: 0.15,
            enable_decomp: false,
            enable_ie: false,
        }
    }
}

pub fn build_mmpbsa_in(cfg: &MmpbsaConfig) -> String {
    let mut lines = vec![
        "&general".to_string(),
        "sys_name=\"GROMACS-Studio-MMPBSA\",".to_string(),
        format!("startframe={},", cfg.startframe.max(1)),
        format!("endframe={},", cfg.endframe.max(cfg.startframe)),
        format!("interval={},", cfg.interval.max(1)),
        "forcefields=\"oldff/leaprc.ff99SB,leaprc.gaff\",".to_string(),
        "/".to_string(),
    ];

    if cfg.enable_gb {
        lines.extend([
            "&gb".to_string(),
            format!("igb={}, saltcon={:.3},", cfg.igb, cfg.saltcon),
            "/".to_string(),
        ]);
    }
    if cfg.enable_pb {
        lines.extend([
            "&pb".to_string(),
            format!("istrng={:.3}, fillratio=4.0,", cfg.istrng),
            "/".to_string(),
        ]);
    }
    if cfg.enable_ie {
        lines.extend([
            "&ie".to_string(),
            "ie_segment=25,".to_string(),
            "/".to_string(),
        ]);
    }
    if cfg.enable_decomp {
        lines.extend([
            "&decomp".to_string(),
            "idecomp=2, dec_verbose=0,".to_string(),
            "/".to_string(),
        ]);
    }

    lines.join("\n") + "\n"
}

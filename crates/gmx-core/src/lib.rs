pub mod ai_bridge;
pub mod mdp;
pub mod jobs;
pub mod mmpbsa;
pub mod runner;
pub mod sa;
pub mod targets;
pub mod telemetry;
pub mod text;
pub mod validation;
pub mod xvg;

use thiserror::Error;

#[derive(Debug, Error)]
pub enum CoreError {
    #[error("{0}")]
    Validation(String),
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),
}

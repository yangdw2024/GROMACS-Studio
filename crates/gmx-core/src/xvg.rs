use serde::{Deserialize, Serialize};
use std::path::Path;

use crate::text::{read_text_file_bounded, MAX_TEXT_READ_BYTES};
use crate::CoreError;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct XvgSeries {
    pub label: String,
    pub points: Vec<[f64; 2]>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct XvgData {
    pub title: String,
    pub x_label: String,
    pub y_label: String,
    pub series: Vec<XvgSeries>,
}

const MAX_XVG_SERIES: usize = 128;
const MAX_XVG_POINTS_RAW: usize = 2_000_000;

/// 解析 GROMACS .xvg 图表文件（支持 @ title / xaxis / yaxis / sN legend，兼容 UTF-16/UTF-8 BOM）
pub fn parse_xvg_file(path: &Path, max_points_per_series: usize) -> Result<XvgData, CoreError> {
    let raw = read_text_file_bounded(path, MAX_TEXT_READ_BYTES)?;
    let mut title = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("XVG Plot")
        .to_string();
    let mut x_label = "Time (ps)".to_string();
    let mut y_label = "Value".to_string();
    let mut legends: Vec<String> = Vec::new();
    let mut cols: Vec<Vec<[f64; 2]>> = Vec::new();

    for line in raw.lines() {
        let t = line.trim();
        if t.is_empty() || t.starts_with('#') {
            continue;
        }
        if t.starts_with('@') {
            let body = t.trim_start_matches('@').trim();
            if let Some(val) = extract_quoted(body, "title") {
                title = val;
            } else if body.contains("xaxis") && body.contains("label") {
                if let Some(val) = extract_quoted(body, "label") {
                    x_label = val;
                }
            } else if body.contains("yaxis") && body.contains("label") {
                if let Some(val) = extract_quoted(body, "label") {
                    y_label = val;
                }
            } else if body.contains("legend") && body.starts_with('s') {
                if let Some(val) = extract_quoted(body, "legend") {
                    legends.push(val);
                }
            }
            continue;
        }

        let nums: Vec<f64> = t
            .split_whitespace()
            .filter_map(|s| s.parse::<f64>().ok())
            .filter(|v| v.is_finite())
            .collect();
        if nums.len() >= 2 {
            let x = nums[0];
            for (idx, &y) in nums[1..].iter().take(MAX_XVG_SERIES).enumerate() {
                if cols.len() <= idx {
                    cols.push(Vec::new());
                }
                if cols[idx].len() < MAX_XVG_POINTS_RAW {
                    cols[idx].push([x, y]);
                }
            }
        }
    }

    let cap = max_points_per_series.max(100);
    let series = cols
        .into_iter()
        .enumerate()
        .map(|(i, pts)| {
            let sampled = if pts.len() > cap {
                let step = (pts.len() as f64 / cap as f64).ceil() as usize;
                pts.into_iter().step_by(step.max(1)).collect()
            } else {
                pts
            };
            let label = legends
                .get(i)
                .cloned()
                .unwrap_or_else(|| format!("Series {}", i + 1));
            XvgSeries {
                label,
                points: sampled,
            }
        })
        .collect();

    Ok(XvgData {
        title,
        x_label,
        y_label,
        series,
    })
}

fn extract_quoted(line: &str, keyword: &str) -> Option<String> {
    let idx = line.find(keyword)?;
    let rest = &line[idx + keyword.len()..];
    let first_q = rest.find('"')?;
    let after = &rest[first_q + 1..];
    let second_q = after.find('"')?;
    Some(after[..second_q].to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn parses_xvg_headers_and_series() {
        let dir = std::env::temp_dir().join("gmx_studio_xvg_test");
        let _ = fs::create_dir_all(&dir);
        let p = dir.join("rmsd.xvg");
        let content = r#"
# comment
@    title "Backbone RMSD"
@    xaxis  label "Time (ns)"
@    yaxis  label "RMSD (nm)"
@ s0 legend "Run 1"
0.0   0.05
1.0   0.18
2.0   0.22
"#;
        fs::write(&p, content).unwrap();
        let data = parse_xvg_file(&p, 1000).unwrap();
        assert_eq!(data.title, "Backbone RMSD");
        assert_eq!(data.x_label, "Time (ns)");
        assert_eq!(data.y_label, "RMSD (nm)");
        assert_eq!(data.series.len(), 1);
        assert_eq!(data.series[0].label, "Run 1");
        assert_eq!(data.series[0].points.len(), 3);
        let _ = fs::remove_dir_all(&dir);
    }
}

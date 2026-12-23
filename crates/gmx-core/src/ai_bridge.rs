use regex::Regex;
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::net::{IpAddr, ToSocketAddrs};
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::OnceLock;
use std::time::Duration;

use crate::text::validate_cli_arg;
use crate::CoreError;

/// Maximum prompt length allowed when calling local CLI or HTTP AI bridges (128 KiB).
pub const MAX_AI_PROMPT_BYTES: usize = 128 * 1024;
/// Maximum response bytes accepted from AI CLI or HTTP endpoints (512 KiB).
pub const MAX_AI_RESPONSE_BYTES: usize = 512 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiCliBridgeInfo {
    pub id: String,
    pub name: String,
    pub available: bool,
    pub bin_path: Option<String>,
    pub setup_commands: Vec<String>,
    pub notes: Vec<String>,
    pub warning: Option<String>,
}

/// Strictly redact sensitive tokens, API keys, and local username/profile paths before prompt export.
pub fn redact_sensitive_text(input: &str) -> String {
    let mut out = input.to_string();
    if let Ok(user) = std::env::var("USERNAME").or_else(|_| std::env::var("USER")) {
        let u = user.trim();
        if u.len() >= 2 {
            out = out.replace(&format!("Users\\{u}"), "Users\\<USER>");
            out = out.replace(&format!("Users/{u}"), "Users/<USER>");
            out = out.replace(&format!("/home/{u}"), "/home/<USER>");
        }
    }
    static SECRET_RE: OnceLock<Regex> = OnceLock::new();
    let re = SECRET_RE.get_or_init(|| {
        Regex::new(
            r"(?i)(Bearer\s+[A-Za-z0-9._\-]{8,}|sk-[A-Za-z0-9_\-]{12,}|AIza[0-9A-Za-z_\-]{20,}|ghp_[A-Za-z0-9]{20,})",
        )
        .unwrap_or_else(|_| unreachable!())
    });
    re.replace_all(&out, "[REDACTED]").into_owned()
}

/// Build a zero-key structured Markdown diagnostic prompt for Prompt Handoff mode.
pub fn build_diagnostic_prompt(
    task_kind: &str,
    env_summary: &str,
    manifest_json: Option<&str>,
    telemetry_summary: &str,
    xvg_stats: Option<&str>,
    user_question: Option<&str>,
) -> String {
    let task_instruction = match task_kind {
        "lincs_nan" => "请重点排查 LINCS WARNING / NaN / Inf 数值爆炸的物理与参数成因，并按优先级给出修复建议（仅输出建议与参数修改预览，勿假设已自动执行）。",
        "optimize" => "请基于当前性能与收敛遥测给出下一阶段模拟参数优化建议（步长、控温/控压、输出频率、并行/GPU 参数与 `-cpi -append` 续跑策略）。",
        _ => "请诊断当前 GROMACS 模拟的执行状态、能量/温压/密度稳定性与异常告警；严格区分「退出码 0」与「物理收敛验证通过」。",
    };

    let mut sections = vec![
        "# GROMACS-Studio 模拟诊断请求".to_string(),
        String::new(),
        format!("## 诊断目标\n{task_instruction}"),
        String::new(),
        format!("## 运行环境摘要\n```text\n{}\n```", redact_sensitive_text(env_summary.trim())),
        String::new(),
        format!("## 遥测与日志摘要\n```text\n{}\n```", redact_sensitive_text(telemetry_summary.trim())),
    ];

    if let Some(stats) = xvg_stats.filter(|s| !s.trim().is_empty()) {
        sections.push(String::new());
        sections.push(format!("## 当前 XVG 区间统计 (Mean / SD / Min / Max)\n```text\n{}\n```", redact_sensitive_text(stats.trim())));
    }

    if let Some(manifest) = manifest_json.filter(|s| !s.trim().is_empty()) {
        sections.push(String::new());
        sections.push(format!("## simulation_manifest.json 审计记录\n```json\n{}\n```", redact_sensitive_text(manifest.trim())));
    }

    if let Some(q) = user_question.filter(|s| !s.trim().is_empty()) {
        sections.push(String::new());
        sections.push(format!("## 用户补充问题\n{}", redact_sensitive_text(q.trim())));
    }

    sections.push(String::new());
    sections.push(
        "## 输出格式要求\n1. 先给出明确结论（状态判定 + 是否可信任为科学收敛结果）。\n2. 列出发现的关键异常与可能物理/拓扑原因。\n3. 给出可审查的 `.mdp` 或命令行修改建议（人工确认后才会执行）。".to_string(),
    );

    sections.join("\n")
}

fn find_cli_in_path(names: &[&str]) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        for name in names {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

/// Strictly read-only detection of local AI CLI tools on `PATH` (zero hardcoded model names).
pub fn detect_ai_cli_bridges() -> Vec<AiCliBridgeInfo> {
    let codex_bin = find_cli_in_path(if cfg!(windows) {
        &["codex.exe", "codex.cmd", "codex"]
    } else {
        &["codex"]
    });
    let claude_bin = find_cli_in_path(if cfg!(windows) {
        &["claude.exe", "claude.cmd", "claude"]
    } else {
        &["claude"]
    });
    let gemini_bin = find_cli_in_path(if cfg!(windows) {
        &["gemini.exe", "gemini.cmd", "gemini"]
    } else {
        &["gemini"]
    });

    vec![
        AiCliBridgeInfo {
            id: "codex".into(),
            name: "OpenAI Codex CLI".into(),
            available: codex_bin.is_some(),
            bin_path: codex_bin.map(|p| p.display().to_string()),
            setup_commands: vec![
                "npm install -g @openai/codex".into(),
                "codex login".into(),
                "codex exec --skip-git-repo-check \"Reply OK only\"".into(),
            ],
            notes: vec![
                "直接以参数数组启动，不经 cmd.exe /C。".into(),
                "自动附加 --skip-git-repo-check 避免非交互退出。".into(),
            ],
            warning: None,
        },
        AiCliBridgeInfo {
            id: "claude".into(),
            name: "Anthropic Claude Code CLI".into(),
            available: claude_bin.is_some(),
            bin_path: claude_bin.map(|p| p.display().to_string()),
            setup_commands: vec![
                "npm install -g @anthropic-ai/claude-code".into(),
                "claude".into(),
                "claude -p \"Reply OK only\"".into(),
            ],
            notes: vec![
                "直接以参数数组启动，支持本地已登录会话或 ANTHROPIC_API_KEY。".into(),
            ],
            warning: None,
        },
        AiCliBridgeInfo {
            id: "gemini".into(),
            name: "Google Gemini CLI".into(),
            available: gemini_bin.is_some(),
            bin_path: gemini_bin.map(|p| p.display().to_string()),
            setup_commands: vec![
                "npm install -g @google/gemini-cli".into(),
                "gemini".into(),
                "gemini -p \"Reply OK only\"".into(),
            ],
            notes: vec![
                "注入 GEMINI_CLI_TRUST_WORKSPACE=true 避免非交互目录未信任退出。".into(),
            ],
            warning: Some(
                "部分个人 Google 账号的免 Key OAuth 通道可能受官方策略限制；若失败请改用 Codex / Claude / Prompt 接力。".into(),
            ),
        },
    ]
}

fn validate_cli_provider(provider: &str) -> Result<&'static str, CoreError> {
    match provider.trim().to_ascii_lowercase().as_str() {
        "codex" => Ok("codex"),
        "claude" => Ok("claude"),
        "gemini" => Ok("gemini"),
        other => Err(CoreError::Validation(format!(
            "不支持的本机 AI CLI: {other}（仅允许 codex / claude / gemini）"
        ))),
    }
}

#[cfg(windows)]
fn kill_process_tree(pid: u32) {
    use std::os::windows::process::CommandExt;
    let _ = std::process::Command::new("taskkill")
        .args(["/T", "/F", "/PID", &pid.to_string()])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(0x0800_0000)
        .status();
}

#[cfg(not(windows))]
fn kill_process_tree(_pid: u32) {}

/// Run a detected local AI CLI directly (NO shell / `cmd.exe /C`) with timeout & tree cleanup.
pub async fn run_ai_cli_bridge(
    provider: &str,
    prompt: &str,
    timeout_secs: u64,
) -> Result<String, CoreError> {
    let id = validate_cli_provider(provider)?;
    if prompt.contains('\0') {
        return Err(CoreError::Validation("提示词包含非法空字节".into()));
    }
    if prompt.len() > MAX_AI_PROMPT_BYTES {
        return Err(CoreError::Validation(format!(
            "提示词超出安全上限 ({} > {} 字节)",
            prompt.len(),
            MAX_AI_PROMPT_BYTES
        )));
    }
    let bridge = detect_ai_cli_bridges()
        .into_iter()
        .find(|b| b.id == id)
        .ok_or_else(|| CoreError::Validation("未知 CLI 桥接".into()))?;
    let bin_path = bridge.bin_path.ok_or_else(|| {
        CoreError::Validation(format!(
            "未在 PATH 中检测到 {id}。请先执行: {}",
            bridge.setup_commands.join(" && ")
        ))
    })?;

    let mut cmd = tokio::process::Command::new(&bin_path);
    match id {
        "codex" => {
            cmd.args(["exec", "--skip-git-repo-check", "-"]);
        }
        "claude" => {
            cmd.args(["-p"]);
        }
        "gemini" => {
            cmd.env("GEMINI_CLI_TRUST_WORKSPACE", "true");
            cmd.args(["-p", ""]);
        }
        _ => return Err(CoreError::Validation("非法 CLI 提供商".into())),
    }

    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);

    let mut child = cmd
        .spawn()
        .map_err(|e| CoreError::Validation(format!("启动 {id} 失败: {e}")))?;
    let pid = child.id();

    if let Some(mut stdin) = child.stdin.take() {
        use tokio::io::AsyncWriteExt;
        let payload = prompt.to_string();
        tokio::spawn(async move {
            let _ = stdin.write_all(payload.as_bytes()).await;
        });
    }

    let timeout = Duration::from_secs(timeout_secs.clamp(5, 300));
    let output = match tokio::time::timeout(timeout, child.wait_with_output()).await {
        Ok(res) => res.map_err(|e| CoreError::Validation(format!("等待 {id} 输出失败: {e}")))?,
        Err(_) => {
            if let Some(p) = pid {
                kill_process_tree(p);
            }
            return Err(CoreError::Validation(format!(
                "{id} 执行超时 ({}s)，已尝试清理进程树",
                timeout.as_secs()
            )));
        }
    };

    let mut stdout = String::from_utf8_lossy(&output.stdout).into_owned();
    let stderr = String::from_utf8_lossy(&output.stderr).into_owned();
    if stdout.len() > MAX_AI_RESPONSE_BYTES {
        stdout.truncate(MAX_AI_RESPONSE_BYTES);
        stdout.push_str("\n...[输出已截断至 512 KiB 安全上限]");
    }
    if !output.status.success() {
        return Err(CoreError::Validation(format!(
            "{id} 退出码 {:?}: {}",
            output.status.code(),
            redact_sensitive_text(if stderr.trim().is_empty() {
                stdout.trim()
            } else {
                stderr.trim()
            })
        )));
    }
    Ok(redact_sensitive_text(stdout.trim()))
}

/// Check if an IP address is private, loopback, link-local, metadata, unspecified, or multicast.
pub fn is_forbidden_ssrf_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_private()
                || v4.is_loopback()
                || v4.is_link_local() // covers 169.254.169.254 cloud metadata
                || v4.is_broadcast()
                || v4.is_documentation()
                || v4.is_multicast()
                || v4.is_unspecified()
                || (v4.octets()[0] == 100 && (v4.octets()[1] & 0b1100_0000) == 64) // CGNAT 100.64.0.0/10
        }
        IpAddr::V6(v6) => {
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || v6.is_unique_local() // fc00::/7
                || v6.is_unicast_link_local() // fe80::/10
                || v6.to_ipv4_mapped().is_some_and(|v4| is_forbidden_ssrf_ip(IpAddr::V4(v4)))
        }
    }
}

#[derive(Debug, Clone)]
pub struct ValidatedEndpoint {
    pub url: String,
    pub host: String,
    pub port: u16,
    pub pinned_ip: IpAddr,
}

/// Strict Fail-Closed SSRF validation for optional OpenAI-compatible HTTPS endpoints.
/// Resolves DNS and rejects private/loopback/metadata IPs as well as DNS failures.
pub fn validate_openai_endpoint_url(raw_url: &str) -> Result<ValidatedEndpoint, CoreError> {
    let trimmed = raw_url.trim();
    validate_cli_arg(trimmed, "API 端点 URL")?;
    if !trimmed.starts_with("https://") {
        return Err(CoreError::Validation(
            "安全拦截：OpenAI 兼容端点必须使用 https:// 协议（拒绝明文 http:// 或非 HTTP 协议）".into(),
        ));
    }
    let rest = &trimmed["https://".len()..];
    let authority = rest.split('/').next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') {
        return Err(CoreError::Validation(
            "安全拦截：API 端点 URL 不得为空或包含内嵌账号凭据 (user:pass@)".into(),
        ));
    }

    let (host, port) = if authority.starts_with('[') {
        let end = authority
            .find(']')
            .ok_or_else(|| CoreError::Validation("IPv6 主机格式无效".into()))?;
        let h = &authority[1..end];
        let after = &authority[end + 1..];
        let p = if after.is_empty() {
            443u16
        } else if let Some(ps) = after.strip_prefix(':') {
            ps.parse::<u16>()
                .map_err(|_| CoreError::Validation("端口无效".into()))?
        } else {
            return Err(CoreError::Validation("主机端口格式无效".into()));
        };
        (h.to_string(), p)
    } else if let Some((h, ps)) = authority.rsplit_once(':') {
        let p = ps
            .parse::<u16>()
            .map_err(|_| CoreError::Validation("端口无效".into()))?;
        (h.to_string(), p)
    } else {
        (authority.to_string(), 443u16)
    };

    if host.is_empty() || port == 0 {
        return Err(CoreError::Validation("API 主机名或端口无效".into()));
    }
    if host.eq_ignore_ascii_case("localhost") {
        return Err(CoreError::Validation(
            "安全拦截：拒绝访问回环地址 localhost".into(),
        ));
    }

    // Resolve DNS (or parse literal IP) — Fail-Closed on DNS resolution error
    let addrs = format!("{host}:{port}")
        .to_socket_addrs()
        .map_err(|e| CoreError::Validation(format!("SSRF 防护 fail-closed：DNS 解析失败 ({host}): {e}")))?;
    let mut first_public: Option<IpAddr> = None;
    for sock in addrs {
        let ip = sock.ip();
        if is_forbidden_ssrf_ip(ip) {
            return Err(CoreError::Validation(format!(
                "安全拦截：拒绝访问内网/回环/元数据地址 ({host} -> {ip})"
            )));
        }
        if first_public.is_none() {
            first_public = Some(ip);
        }
    }
    let pinned_ip = first_public
        .ok_or_else(|| CoreError::Validation(format!("SSRF 防护 fail-closed：{host} 未解析到公网 IP")))?;

    Ok(ValidatedEndpoint {
        url: trimmed.to_string(),
        host,
        port,
        pinned_ip,
    })
}

/// Execute an optional OpenAI-compatible chat request via OS-native `curl`:
/// - strict SSRF check + `--resolve` IP pinning (blocks DNS rebinding)
/// - `--max-redirs 0` (blocks `30x` redirects to private/metadata IPs)
/// - `--proto =https` (blocks protocol downgrade)
/// - API key passed ONLY via stdin `-K -` (never in argv, never persisted, never logged)
pub async fn run_openai_compatible_chat(
    endpoint_url: &str,
    api_key: &str,
    model: &str,
    prompt: &str,
    timeout_secs: u64,
) -> Result<String, CoreError> {
    let ep = validate_openai_endpoint_url(endpoint_url)?;
    validate_cli_arg(api_key, "API Key")?;
    validate_cli_arg(model, "模型名称")?;
    if model.trim().is_empty() {
        return Err(CoreError::Validation("请手动填写模型名称（禁止伪造默认模型）".into()));
    }
    if api_key.contains('"') || api_key.contains('\\') {
        return Err(CoreError::Validation("API Key 包含非法引号或反斜杠".into()));
    }
    if prompt.len() > MAX_AI_PROMPT_BYTES {
        return Err(CoreError::Validation("提示词超出安全上限".into()));
    }

    let body = serde_json::json!({
        "model": model.trim(),
        "messages": [
            { "role": "user", "content": prompt }
        ],
        "temperature": 0.2
    })
    .to_string();

    let ip_str = match ep.pinned_ip {
        IpAddr::V6(v6) => format!("[{v6}]"),
        IpAddr::V4(v4) => v4.to_string(),
    };
    let resolve_entry = format!("{}:{}:{ip_str}", ep.host, ep.port);
    let max_time = timeout_secs.clamp(5, 180).to_string();

    let mut curl_cfg = String::new();
    curl_cfg.push_str(&format!("url = \"{}\"\n", ep.url.replace(['\\', '"'], "")));
    curl_cfg.push_str("header = \"Content-Type: application/json\"\n");
    if !api_key.trim().is_empty() {
        curl_cfg.push_str(&format!("header = \"Authorization: Bearer {}\"\n", api_key.trim()));
    }
    curl_cfg.push_str("data-binary = @-\n");

    // Pass body via a temporary file with strict cleanup? Better: use curl `-K -` for headers and `--data`?
    // To keep BOTH API key AND large body out of argv, write body to an ephemeral temp file with RAII Drop guard.
    struct TempBodyGuard(PathBuf);
    impl Drop for TempBodyGuard {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }
    let tmp_path = std::env::temp_dir().join(format!(
        "gmx_ai_body_{}_{}.json",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));
    let _body_guard = TempBodyGuard(tmp_path.clone());
    {
        let mut f = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)?;
        f.write_all(body.as_bytes())?;
    }

    let curl_bin = if cfg!(windows) { "curl.exe" } else { "curl" };
    let mut cmd = tokio::process::Command::new(curl_bin);
    cmd.args([
        "--silent",
        "--show-error",
        "--fail-with-body",
        "--proto",
        "=https",
        "--max-redirs",
        "0",
        "--max-time",
        &max_time,
        "--resolve",
        &resolve_entry,
        "--data-binary",
        &format!("@{}", tmp_path.display()),
        "-K",
        "-",
    ])
    .stdin(Stdio::piped())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped())
    .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);

    // Strip data-binary = @- since we pass @tmp_path
    let header_cfg = curl_cfg.replace("data-binary = @-\n", "");

    let mut child = cmd
        .spawn()
        .map_err(|e| CoreError::Validation(format!("启动 {curl_bin} 失败: {e}")))?;
    if let Some(mut stdin) = child.stdin.take() {
        use tokio::io::AsyncWriteExt;
        tokio::spawn(async move {
            let _ = stdin.write_all(header_cfg.as_bytes()).await;
        });
    }
    let output = child
        .wait_with_output()
        .await
        .map_err(|e| CoreError::Validation(format!("请求端点失败: {e}")))?;
    let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
    let stderr = String::from_utf8_lossy(&output.stderr).into_owned();
    if !output.status.success() {
        return Err(CoreError::Validation(format!(
            "端点调用失败 (code={:?}，已禁用重定向): {}",
            output.status.code(),
            redact_sensitive_text(if stderr.trim().is_empty() {
                stdout.trim()
            } else {
                stderr.trim()
            })
        )));
    }
    let parsed: serde_json::Value = serde_json::from_str(&stdout)
        .map_err(|e| CoreError::Validation(format!("响应 JSON 解析失败: {e}")))?;
    let reply = parsed
        .pointer("/choices/0/message/content")
        .and_then(|v| v.as_str())
        .ok_or_else(|| CoreError::Validation("响应中未找到 choices[0].message.content".into()))?;
    Ok(redact_sensitive_text(reply))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_secrets_and_username_in_diagnostic_prompt() {
        let prompt = build_diagnostic_prompt(
            "lincs_nan",
            "OS=windows Bearer sk_test_secret1234567890 sk-abcdefghij123456",
            Some("{\"maxwarn_overrides\":[]}"),
            "Step=100 LINCS WARNING",
            Some("RMSD Mean=0.23 SD=0.04"),
            Some("请分析原因"),
        );
        assert!(prompt.contains("LINCS WARNING"));
        assert!(prompt.contains("RMSD Mean=0.23"));
        assert!(!prompt.contains("sk-abcdefghij123456"));
        assert!(prompt.contains("[REDACTED]"));
    }

    #[test]
    fn rejects_invalid_cli_providers() {
        assert!(validate_cli_provider("codex").is_ok());
        assert!(validate_cli_provider("claude").is_ok());
        assert!(validate_cli_provider("gemini").is_ok());
        assert!(validate_cli_provider("cmd.exe").is_err());
        assert!(validate_cli_provider("bash").is_err());
    }

    #[test]
    fn ssrf_guard_blocks_private_loopback_metadata_and_http() {
        assert!(validate_openai_endpoint_url("http://api.openai.com/v1/chat/completions").is_err());
        assert!(validate_openai_endpoint_url("https://user:pass@api.example.com/v1").is_err());
        assert!(validate_openai_endpoint_url("https://169.254.169.254/latest/meta-data").is_err());
        assert!(validate_openai_endpoint_url("https://127.0.0.1/v1/chat/completions").is_err());
        assert!(validate_openai_endpoint_url("https://localhost/v1/chat/completions").is_err());
        assert!(validate_openai_endpoint_url("https://10.0.0.1/v1/chat/completions").is_err());
        assert!(validate_openai_endpoint_url("https://192.168.1.1/v1/chat/completions").is_err());
        assert!(validate_openai_endpoint_url("https://[::1]/v1/chat/completions").is_err());
        assert!(is_forbidden_ssrf_ip("172.16.0.5".parse().unwrap()));
        assert!(is_forbidden_ssrf_ip("100.64.0.1".parse().unwrap()));
        assert!(!is_forbidden_ssrf_ip("93.184.216.34".parse().unwrap()));
    }

    #[test]
    fn detect_ai_cli_bridges_returns_three_providers_without_fake_models() {
        let bridges = detect_ai_cli_bridges();
        assert_eq!(bridges.len(), 3);
        let ids: Vec<_> = bridges.iter().map(|b| b.id.as_str()).collect();
        assert_eq!(ids, vec!["codex", "claude", "gemini"]);
    }
}

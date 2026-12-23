# Changelog

All notable changes to **GROMACS Studio** are documented in this file.
Versioning follows [Semantic Versioning](https://semver.org/).

## [0.3.0] - 2026-12-23

### Added
- **Phase A · Live MD Telemetry Monitor (`crates/gmx-core/src/telemetry.rs` + `src/panels/LiveMonitorPanel.tsx`)**: Incremental byte-offset `md.log` parser (`4 MiB` bounded chunk, partial-line safe, BOM + Windows GBK decoding, `OnceLock<Regex>`, `0 .unwrap()`), anomaly grading (`INFO` / `WARNING` / `CRITICAL` for `NaN`/`Inf` excluding benign `epsilon-rf = inf`, Fatal/LINCS surge, 3-consecutive temp runaway > 20%, box volume collapse > 30%, without false-positiving on NPT pressure fluctuations), 4 KPI cards, ECharts 6 mini trend curve (240-point sliding window, ACS white / follow-theme), collapsible single-line alert bar, and human-confirmed `-cpi <deffnm>.cpt -append` resume command preview.
- **Phase B · Remote SSH / HPC Full Loop (`crates/gmx-core/src/targets.rs` + `src/components/ServerChannelModal.tsx`)**: Non-sensitive multi-node SSH Profile persistence (never stores passwords or private keys), read-only `bash -s` cluster probe (`slurm` / `sge` / `pbs` / `none`, `gmx` version, CPU/GPU), bounded remote `md.log` tail streaming reusing `LiveMonitorPanel`, safe `scp` artifact pull (strict extension allowlist, `..` traversal rejection, local `work_dir` containment, `.bak` backup before overwrite), and real `squeue`/`qstat`/`scancel`/`qdel` controls with strict numeric/array job ID validation.
- **Phase C · Embedded AI Agent & Diagnostics Workspace (`crates/gmx-core/src/ai_bridge.rs` + `src/tabs/McpStudioTab.tsx`)**: WaveCraft-aligned 3-mode workspace (`Prompt 接力` zero-key redacted packager | `本机 CLI 桥接` read-only PATH probe for `codex`/`claude`/`gemini` with direct arg-array spawn and process-tree timeout cleanup | `外部 MCP (14 工具)`). Optional OpenAI-compatible HTTPS endpoint guarded by fail-closed SSRF validation (blocks private/loopback/link-local/`169.254.169.254`, DNS fail-closed, `--resolve` IP pinning, `--max-redirs 0`, API key via `curl -K -` stdin only). Pure-text safe rendering, Markdown report export, and human-confirmation preview for all suggested actions.

### Fixed
- Added missing `list_gromacs_jobs` and `generate_scientific_report` cards in `McpStudioTab.tsx` so UI displays all **14 MCP tools** matching `gmx-mcp`.
- Hardened `write_file_cmd` with extension allowlist, `..` path traversal blocking, and mandatory fail-closed `.bak` backup before overwrite.
- Aligned all 6 manifest versions (`Cargo.toml`, `crates/gmx-mcp/Cargo.toml`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `package.json`, `CITATION.cff`) to `0.3.0`.

## [0.2.0] - 2026-12-22

### Added
- **WaveCraft-aligned UI/UX Design System**: Expanded to 9 runtime CSS-variable themes (3 light: `light`, `ivory`, `cyan`; 6 neutral-charcoal dark: `graphite`, `nord`, `midnight`, `emerald`, `amber`, `obsidian`), 8 scientific font presets (Arial + Microsoft YaHei default), `12–26px` root font scaling, and Windows ClearType fidelity (`-webkit-font-smoothing: auto`).
- **Publication-Grade 2D Plotting**: Added `FloatingPlotCard` (draggable, resizable, viewport-clamped, `localStorage`-persisted, right-click invoked) and `chartTheme.ts` with 4 decoupled presets (`acs_bold`, `nature_minimal`, `transparent_ink`, `dark_talk`), 7 palettes (including Okabe-Ito), paired `reverseX`/`reverseY`, CSV / LaTeX (`booktabs`) / Word three-line table exports, and stale-curve clearing on workspace switch.
- **3D Molecular Viewport Upgrades**: Added `Licorice (0.16 Å)` render style, `Front / Side / Top / Reset` view presets, independent atom labels (off by default, luminance-adaptive ink), and explicit state reset on structure switch.
- **Environment Probing & Rollback**: Added `probe_environment_cmd` (`available_parallelism()`, `PATH` `gmx`, `wsl -l -q`, `~/.ssh/config`), `rollback_backup_cmd` (`.bak` restore), and `read_manifest_cmd` (`simulation_manifest.json`).
- **Security & Cross-Platform Hardening (`crates/gmx-core/src/text.rs`)**: Added BOM + Windows native GBK (CP936) decoding, `64 MiB` bounded reads & `16 MiB` log tail scanning, `MAX_GRO_ATOMS = 5_000_000` OOM guard, `OnceLock<Regex>` caching, `gmx` executable allowlist with workspace-dir exclusion, `ActiveRunGuard` RAII job cleanup, WSL2 `bash -s` stdin quoting, `#SBATCH` control-char sanitization, and Tauri CSP policy.
- **Documentation & Governance**: Added `docs/USER_MANUAL.md`, `docs/VALIDATION.md`, `README_ZH.md`, `docs/images/*` full-feature screenshots & animated `demo_walkthrough.gif`, `CHANGELOG.md`, `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, and `CITATION.cff`.

### Fixed
- Fixed Tauri 2 parameter mismatch in `tauriBridge.ts` (`afterSeq` → `afterSequence`).
- Fixed `build_analysis_command` tool aliases (`rmsd` → `rms`, `mindist`, `rama`).
- Fixed `FileExplorerPanel` search input left padding overlap against the search icon.
- Eliminated all legacy hardcoded `bg-slate-9`/`8`/`border-slate-`/`text-slate-` classes and CSS `uppercase` utilities across `src/`.
- Aligned all 5 manifest versions (`Cargo.toml`, `crates/gmx-mcp/Cargo.toml`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `package.json`) to `0.2.0`.

## [0.1.0] - 2026-12-15

### Added
- Initial public release of `@yangdw2024/gromacs-studio` on npm and automated GitHub Actions CI & release workflows.
- Rust `gmx-core` scientific domain core, `gmx-mcp` official `rmcp` stdio server, Tauri 2 desktop shell, Dockview workspace, 3Dmol WebGL viewport, and ECharts 6 XVG plotting.

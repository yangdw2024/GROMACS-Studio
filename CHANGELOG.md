# Changelog

All notable changes to **GROMACS Studio** are documented in this file.
Versioning follows [Semantic Versioning](https://semver.org/).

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

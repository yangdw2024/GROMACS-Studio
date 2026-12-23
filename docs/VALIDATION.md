# GROMACS-Studio Validation & Scientific Boundaries

This document follows the WaveCraft Ecosystem Engineering Standard (`ECOSYSTEM_DESIGN_AND_ENGINEERING_PLAYBOOK.md`): **internal unit tests passing does NOT equal scientific correctness**.

## 1. Internal Automated Regression Coverage

| Layer | Suite | What is verified |
| :--- | :--- | :--- |
| `crates/gmx-core` | `cargo test --workspace` | `-maxwarn 0` policy & override manifest, GRO/log NaN/Inf/LINCS validation, incremental `md.log` telemetry parser (EM/NPT/partial-line/UTF-16LE/GBK/temp runaway/volume collapse/benign `epsilon-rf = inf`), `-cpi -append` resume validation, remote cluster probe & Slurm/SGE/PBS injection guards, `scp` pull allowlist/traversal/`.bak` backup, AI prompt secret redaction & CLI allowlist, fail-closed SSRF guard (`169.254.169.254`/private/loopback/http/userinfo), SA spatial `z_top`/`z_bottom`, XVG parsing, `ActiveRunGuard` lifecycle |
| `crates/gmx-mcp` | `cargo test --workspace` | MCP server initialization & exact 14-tool schema exposure |
| Frontend contract | `tests/test_frontend_themes_and_palettes.py` | 9 UI themes, ClearType `auto`, 8 font presets + `12–26px` scaling, zero legacy hardcoded `bg-slate-9`/`border-slate-`/`text-slate-`/CSS `uppercase`, `FloatingPlotCard`, decoupled ACS/Nature/transparent/dark presets, 7 palettes, `LiveMonitorPanel`, 14 MCP tool cards, Phase B/C bridge contracts, unified `0.3.0` across all 6 manifests (incl. `CITATION.cff`) |
| TypeScript & Bundle | `npm run build` | `tsc` strict compilation & Vite production bundle |
| Headless Browser | Chrome CDP (`1920×1080` & `1280×720`) | Multi-panel & 9-theme sweep including `Live Monitor`, `SSH Profile` modal, and `AI Agent Workspace`: `docOverflow === 0`, contrast `>= 2.2:1`, `legacySlate === 0`, zero console/page/HTTP >= 400 errors |

## 2. External Engine Verification Status

- **Live `v0.3.0` end-to-end checks (sanitized — zero credentials or private hostnames recorded)**:
  - **OpenAI-compatible HTTPS API (stdin `-K -` + `--proto =https --max-redirs 0`)**: Verified against an external HTTPS DeepSeek endpoint (`model: deepseek-chat` → `deepseek-flash`, exit `0`, accurate `LINCS WARNING` diagnosis). API key was held solely in ephemeral process memory and passed via `curl.exe -K -` stdin (never logged, persisted, or passed in argv).
  - **WSL2 `bash -s` read-only cluster probe (`Ubuntu`)**: Returned `SCHEDULER=none`, `CPU_CORES=4`, `GPU_INFO=NVIDIA GeForce RTX 5060 Ti`, `GMX_BIN=none` (exit `0`).
  - **Live remote SGE HPC cluster (`BatchMode=yes` + `StrictHostKeyChecking=yes` + `bash -s`)**: Verified read-only cluster probe accurately identified `SCHEDULER=sge` (distinguished from PBS via `qstat -help`) and `CPU_CORES=16`; `find -maxdepth 1` directory listing and `qstat -u "$USER"` queue query succeeded (exit `0`). Unauthenticated alias failed closed cleanly with exit `255` (no interactive hang).
- **Historical real GROMACS run (recorded in `docs/development/2026-11-18/JOBS.md`)**:
  - Windows `2025.1-SM120-AVX512` and `2026.1-plumed-CUDA` ran ALA-ALA dipeptide smoke tests (`tests/mcp_job_smoke.py`) to exit code `0`.
  - Known upstream runtime issue documented: Windows `2026.3` crashed (`0xC0000142`/`0xC0000005`) on the local GPU environment.
- **Browser preview mode (`!isTauriRuntime()`)**:
  - Displays synthetic example data (clearly marked `浏览器预览`) solely for UI inspection. It **never** claims real molecular dynamics results.

## 3. Honest Limitations & Remaining Scope

1. **Live remote HPC cluster coverage**: Read-only probe, directory listing, and `qstat` query have now been verified against a live **SGE** cluster and **WSL2** (`Ubuntu`). Live job **submission/cancellation** (`sbatch`/`qsub`/`scancel`/`qdel`) and live `scp` artifact pull on production **Slurm/PBS** clusters have **not** yet been executed from this workspace (to avoid mutating shared queues). Stopping a direct (non-scheduler) WSL2/SSH job terminates the local wrapper process and reminds users to verify detached remote descendants.
2. **Optional AI CLI & HTTPS endpoint live calls**: An external OpenAI-compatible HTTPS API call (`curl.exe -K - --proto =https --max-redirs 0`) has been verified live with an ephemeral key; local `codex`/`claude`/`gemini` CLI invocation depends on user-installed auth state and has not been run in CI.
3. **Non-Windows GBK decoding & process tree kill**: Windows builds decode CP936 GBK natively via `kernel32!MultiByteToWideChar` and clean CLI timeout trees via `taskkill /T /F /PID`. Linux/macOS builds currently fall back to UTF-8 lossy for non-BOM GBK files and rely on `kill_on_drop(true)`.
4. **Bounded file parsing**: `.gro`/`.pdb`/`.xvg` parsing caps reads at `64 MiB` (`MAX_GRO_ATOMS = 5_000_000`); incremental `md.log` telemetry reads up to `4 MiB` per poll (retaining at most `2000` points in Rust / `240` points in UI window); remote `tail -c` caps at `1 MiB`. True chunked streaming `.xtc`/`.trr` trajectory playback is not yet implemented.
5. **Platform CI matrix**: Current `.github/workflows/ci.yml` runs on `windows-latest`; Linux/macOS Tauri & WebKitGTK verification has not yet been executed on real runners.
6. **Rollback vs. Reuse**:
   - **Rollback** restores `.bak` files created automatically before overwriting disk outputs (`write_file_cmd`, `pull_remote_artifact_cmd`, `delete_solvent_molecules_gro`).
   - **Reuse** loads pre-existing `.xvg`/`.gro` artifacts directly into the 2D/3D viewers without re-running GROMACS.

# GROMACS-Studio Validation & Scientific Boundaries

This document follows the WaveCraft Ecosystem Engineering Standard (`ECOSYSTEM_DESIGN_AND_ENGINEERING_PLAYBOOK.md`): **internal unit tests passing does NOT equal scientific correctness**.

## 1. Internal Automated Regression Coverage

| Layer | Suite | What is verified |
| :--- | :--- | :--- |
| `crates/gmx-core` | `cargo test --workspace` | `-maxwarn 0` policy & override manifest, GRO/log NaN/Inf/LINCS validation, SA spatial `z_top`/`z_bottom` vs record order, XVG parsing & downsampling, analysis aliases (`rmsd` → `rms`, `mindist`, `rama`), BOM & Windows GBK (CP936) text decoding (`UTF-16LE/BE BOM` → `UTF-8 BOM` → `UTF-8` → `GBK`), `gmx` executable allowlist & workspace-dir block, bounded tail reader, WSL2 `bash -s` stdin quoting & SSH validation, `ActiveRunGuard` lifecycle & orphan reconciliation |
| `crates/gmx-mcp` | `cargo test --workspace` | MCP server initialization & tool schema exposure |
| Frontend contract | `tests/test_frontend_themes_and_palettes.py` | 9 UI themes, ClearType `auto` font smoothing, 8 font presets + `12–26px` scaling, zero legacy hardcoded `bg-slate-9`/`border-slate-`/`text-slate-` classes across `src/`, `FloatingPlotCard`, decoupled ACS/Nature/transparent/dark presets, 7 palettes (incl. Okabe-Ito), paired `reverseX`/`reverseY`, CSV/LaTeX/Word exports, `Licorice` 3D style & independent label scope, `afterSequence` Tauri bridge contract, unified `0.1.0` manifest versions |
| TypeScript & Bundle | `npm run build` | `tsc` strict compilation & Vite production bundle |
| Headless Browser | Chrome CDP (`1920×1080` & `1280×720`) | Multi-tab & light/dark theme sweep: `docOverflow === 0`, zero console errors, zero page errors, zero HTTP >= 400 responses |

## 2. External Engine Verification Status

- **Historical real GROMACS run (recorded in `docs/development/2026-11-18/JOBS.md`)**:
  - Windows `2025.1-SM120-AVX512` and `2026.1-plumed-CUDA` ran ALA-ALA dipeptide smoke tests (`tests/mcp_job_smoke.py`) to exit code `0`.
  - Known upstream runtime issue documented: Windows `2026.3` crashed (`0xC0000142`/`0xC0000005`) on the local GPU environment.
- **Browser preview mode (`!isTauriRuntime()`)**:
  - Displays synthetic example data (clearly marked `浏览器预览`) solely for UI inspection. It **never** claims real molecular dynamics results.

## 3. Honest Limitations & Remaining Scope

1. **Detached remote HPC cancellation**: Stopping a WSL2/SSH job terminates the local `wsl.exe` / `ssh.exe` wrapper process and emits an explicit reminder; detached remote SLURM/nohup descendants still require cluster-side `scancel` or manual check.
2. **Non-Windows GBK decoding**: Windows builds decode CP936 GBK natively via `kernel32!MultiByteToWideChar` with zero extra crates. Linux/macOS builds currently fall back to UTF-8 lossy for non-BOM GBK files.
3. **Bounded file parsing**: `.gro`/`.pdb`/`.xvg` parsing caps reads at `64 MiB` (`MAX_GRO_ATOMS = 5_000_000`); `md.log` scans the trailing `16 MiB` when logs exceed `16 MiB` (emitting `LOG_TAIL_SCANNED`). True chunked streaming `.xtc`/`.trr` trajectory playback is not yet implemented.
4. **Platform CI matrix**: Current `.github/workflows/ci.yml` runs on `windows-latest`; Linux/macOS Tauri & WebKitGTK verification has not yet been executed on real runners.
5. **Rollback vs. Reuse**:
   - **Rollback** restores `.bak` files created automatically before overwriting disk outputs (`write_file_cmd`, `delete_solvent_molecules_gro`).
   - **Reuse** loads pre-existing `.xvg`/`.gro` artifacts directly into the 2D/3D viewers without re-running GROMACS.

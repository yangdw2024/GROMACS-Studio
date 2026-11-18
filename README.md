# GROMACS Studio (Next-Gen)

> **Next-Generation Molecular Dynamics Workbench & AI Agent MCP Infrastructure**  
> Built with **Rust + Tauri 2 + React 19 + TypeScript + WebGPU (WGSL)**.

---

## 🌟 Overview & Key Innovations

GROMACS Studio is a ground-up reimagination of molecular dynamics simulation software for desktop and HPC environments. It completely modernizes the archived PyQt5 project (`v4.4.0-pyqt5-archive`), retaining **100% of all scientific features** while delivering industry-leading UI/UX, robust concurrency, GPU acceleration, and AI Agent integration.

### Core Architectural Highlights

1. **Rust Core Architecture (`crates/gmx-core`)**:
   - Zero-overhead, type-safe simulation primitives for MDP generation, GROMACS pipeline orchestrations, and MMPBSA calculations.
   - **Strict Scientific Safety Policy**: Enforces `-maxwarn 0` by default. When an override is requested (capped strictly at $\le 10$, with $\le 5$ for Solvent Annealing), the researcher is prompted for a scientific justification, and every override is cryptographically and contextually logged into `simulation_manifest.json`.
   - **Spatial Z-Coordinate vs. GRO Record Order Disambiguation**: The Solvent Annealing (SA) evaporation engine strictly distinguishes real 3D spatial coordinates (`z_top`, `z_bottom`) from arbitrary `.gro` line orders (`top`, `bottom`), preventing methodology pitfalls in film formation.
   - **Physical Simulation Convergence Auditing**: Validates `.gro` geometry and `md.log` energy/LINCS status with explicit domain rules (e.g. pressure fluctuation standard deviation exemptions for NPT steps).

2. **Official Model Context Protocol (MCP) Server (`crates/gmx-mcp`)**:
   - Implements the Model Context Protocol using the official Rust `rmcp` SDK.
   - Exposes 8 specialized tools to AI Agents (Antigravity, Claude Desktop, Cursor, Goose, etc.) over high-performance `stdio` and streamable interfaces:
     - `inspect_workspace`: Scans workspaces and detects existing SA film loops.
     - `validate_structure_and_log`: Checks coordinate sanity and LINCS convergence.
     - `build_md_pipeline_dry_run`: Generates safe, non-executing GROMACS pipeline commands.
     - `check_grompp_safety`: Validates `-maxwarn` policies and writes manifest audits.
     - `parse_ndx_and_convert_mmpbsa`: Parses index groups and calculates 1-based MMPBSA frame ranges from picoseconds.
     - `preview_gro_structure`: Extracts box geometry and sampled 3D atom coordinates.
     - `build_remote_ssh_command`: Creates safely POSIX-escaped remote cluster commands.
     - `build_analysis_tool_command`: Builds commands for all 19 trajectory analysis utilities.

3. **Multi-Target Execution Engine (Local / WSL2 / Linux SSH / SLURM)**:
   - Direct execution on Windows host without terminal popups (`CREATE_NO_WINDOW`).
   - Seamless bridge to WSL2 Linux distros with automatic Windows-to-WSL POSIX path conversion (`/mnt/c/...`).
   - Remote Linux HPC execution via OpenSSH and SLURM (`sbatch` job submission script generator).

4. **WebGPU & Canvas 3D Interactive Viewport (`src/components/MoleculeViewport.tsx`)**:
   - Direct hardware-accelerated 3D rendering using WGSL vertex & fragment compute shaders.
   - Graceful fallback to isometric Canvas 3D for headless or WebKitGTK Linux nodes lacking WebGPU drivers.
   - Real-time SA Z-slice plane visualization, interactive rotation, camera zoom, and solvent visibility toggle.

5. **Modern 3-Pane Workbench Interface**:
   - React 19 + TypeScript + Vite + Tailwind CSS.
   - Quick command palette (`Ctrl+K`), Slate Dark & Light theme switching, and seamless `zh`/`en` internationalization.
   - Interactive SVG/Canvas XVG chart plotter with cursor inspection and auto-scaling.

---

## 🛠 Project Structure

```text
GROMACS-Studio/
├── Cargo.toml                  # Cargo Workspace Root
├── package.json                # Frontend Package Manifest
├── vite.config.ts              # Vite + Tailwind v4 config
├── tsconfig.json               # TypeScript Compiler Config
│
├── crates/
│   ├── gmx-core/               # Pure Rust Scientific Core
│   │   ├── src/lib.rs
│   │   ├── src/validation.rs   # -maxwarn 0, GRO/md.log physical rules, manifest
│   │   ├── src/runner.rs       # 8-stage MD DAG, 19 analysis tools, ndx parser
│   │   ├── src/mdp.rs          # Simple & Annealing MDP, PLUMED MetaD/ABF
│   │   ├── src/sa.rs           # Solvent Annealing Z-top/bottom evaporation
│   │   ├── src/mmpbsa.rs       # gmx_MMPBSA input generator & frame converter
│   │   ├── src/targets.rs      # WSL2, SSH POSIX escaping, SLURM sbatch
│   │   └── src/xvg.rs          # XVG parser & downsampling
│   │
│   └── gmx-mcp/                # Official Rust rmcp Server
│       ├── src/lib.rs          # 8 MCP Tool implementations & JSON Schema
│       └── src/main.rs         # Stdio server entrypoint
│
├── src-tauri/                  # Tauri 2 Desktop Host
│   ├── Cargo.toml
│   ├── tauri.conf.json         # Window & capability definitions
│   └── src/
│       ├── main.rs
│       └── lib.rs              # 17 Tauri invoke commands & process streaming
│
└── src/                        # Modern Frontend UI
    ├── components/
    │   ├── MoleculeViewport.tsx # WebGPU 3D Viewport with WGSL shaders
    │   ├── XvgChart.tsx        # Interactive XVG Plotter
    │   ├── MaxwarnAuditModal.tsx# Scientific audit dialog for -maxwarn > 0
    │   ├── ServerChannelModal.tsx# WSL2 & Linux SSH config
    │   └── CommandPalette.tsx  # Ctrl+K command search
    ├── tabs/
    │   ├── MdPipelineTab.tsx   # Part 1: MD Pipeline DAG & SA loop
    │   ├── StructureTab.tsx    # Part 2: 13 Structure & topology tools
    │   ├── AdvancedSamplingTab.tsx # Part 3: MDP & PLUMED MetaD/ABF
    │   ├── TrajectoryTab.tsx   # Part 4: 5-step PBC & 7 trajectory tools
    │   ├── AnalysisPlottingTab.tsx # Part 5: 19 Analysis tools & XVG
    │   ├── MmpbsaTab.tsx       # Part 6: MMPBSA free energy
    │   ├── ScriptTab.tsx       # Part 7: Dry-Run scripts & SLURM sbatch
    │   └── McpStudioTab.tsx    # AI Agent MCP connection & testing
    ├── services/
    │   └── tauriBridge.ts      # Typed bridge with browser demo fallback
    ├── i18n/
    │   └── translations.ts     # Complete Chinese & English i18n
    └── App.tsx                 # 3-Pane Workbench Shell
```

---

## 🚀 Getting Started

### Prerequisites

- **Rust**: 1.80+ (`rustc --version`, `cargo --version`)
- **Node.js**: 20+ (`node -v`, `npm -v`)
- **GROMACS** (Optional for local dry-run, required for physical execution): 2020 ~ 2025.

### Building & Running

```bash
# 1. Install frontend dependencies
npm install

# 2. Run unit tests across all Rust crates
cargo test --workspace

# 3. Build frontend bundle
npm run build

# 4. Run desktop application in dev mode
npm run tauri dev
```

### AI Agent MCP Configuration

To connect GROMACS Studio to Antigravity, Claude Desktop, or Cursor, add the following to your MCP client config (`claude_desktop_config.json` or Antigravity config):

```json
{
  "mcpServers": {
    "gromacs-studio": {
      "command": "D:/YDW/GROMACS-Studio/target/debug/gmx-mcp.exe",
      "args": []
    }
  }
}
```

---

## 📄 License

MIT License. Copyright (c) 2024-2026 yangdw2024.

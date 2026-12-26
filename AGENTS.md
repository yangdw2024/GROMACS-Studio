# GROMACS-Studio 工程与生态协同规范（AGENTS.md）

本文件为接入 `GROMACS-Studio` 仓库的 AI 编程 Agent（Antigravity、Codex、Claude Code 等）提供最高执行约束：

1. **零硬编码与零凭据泄露**：严禁在源码、测试、文档或 CI 中写入本机盘符路径、用户名、私网地址或 API Token；外部工具一律通过 `PATH` / 环境变量 / 配置向导动态探测。
2. **真实验证与洁净室合规**：单元测试通过不等于科学正确；所有物理/化学/渲染改动必须附带可复现基准校验或视觉质检；推送前通过 `repo_redlines_audit.py .`（`ERRORS=0`）。

---

<!-- OPV-ECOSYSTEM-GOVERNANCE-V1 -->
## OPV 全链路生态协同与顶刊出图执行规范

> 本仓库属于 **yangdw2024 有机光电（OPV/OSC）8 仓库一体化计算生态**（`osc-papers-daily` → `MolForge` → `CalChem`/外部量化 → `WaveCraft` → `DynaMol`/`GROMACS-GUI`/`GROMACS-Studio`/`LAMMPS` → `MolNova`）。完整架构图、3 份跨仓库 JSON 契约与跨仓执行提示词请务必先阅读 **[`docs/OPV_ECOSYSTEM_BLUEPRINT.md`](docs/OPV_ECOSYSTEM_BLUEPRINT.md)**。

- **本仓库唯一核心定位（`GROMACS-Studio`）**：下一代 Tauri 2 + React 19 + Rust MCP 分子动力学工作台，原生支持 `GROMACS (gmx)` 与 `DynaMol (dynamol)` 双引擎及 AI Agent 编排
- **本仓库必须承担的职责**：
  - 在桌面端与 `gmx-mcp` 14 工具集中扩展 `engine: 'gromacs' | 'dynamol'` 双引擎适配器，支持通过 `dynamol.run_bundle.v1` 与 `telemetry.jsonl` 无缝驱动 DynaMol
  - 保持 `FloatingPlotCard`（ECharts）与 `WaveCraft` 的 `ecofig.style.v1` 100% 同步（含 OPV `dynamol analyze`/`transport` CSV 出版级作图）
  - 支持一键导出 `molnova.scene.v1` 将大体系 MD 轨迹与相分离形貌移交 `MolNova` 渲染 600 DPI 顶刊大图
- **本仓库严禁越界的红线**：
  - 严禁在 Studio 内重写底层 MD 引擎或破坏 `-maxwarn 0` / Fail-Closed 安全基线
- **跨仓库数据与出图契约**：消费/产出 `dynamol.run_bundle.v1`；消费 `telemetry.jsonl`；同步 `ecofig.style.v1`；产出 `molnova.scene.v1`。
- **顶刊出版级出图强制标准（对齐 WaveCraft `ecofig.style.v1` & MolNova `molnova.scene.v1`）**：
  - 2D 图表一律与深色 UI 壳层解耦，默认纯白底 `#FFFFFF`（或 Alpha 透明底 `transparent-pub`），采用 Bold Arial/Helvetica（中文配宋体/微软雅黑）+ 真数学/LaTeX 符号排版（禁代码下划线与 `uppercase` 破坏符号），默认采用 `okabe-ito` / `classic-br` 顶刊色盲友好调色板（禁用 Matplotlib 默认 `tab10`），同步支持 600 DPI PNG/TIFF + 真矢量 SVG + Origin CSV / 三线表导出；
  - 3D 顶刊渲染统一遵循线性色彩空间与 `molnova.scene.v1` 场景移交契约，交由 `MolNova` 输出超越 VMD + Tachyon 质感的 600 DPI 透明/白底高光 AO 大图。

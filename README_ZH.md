# GROMACS Studio

[![CI](https://github.com/yangdw2024/GROMACS-Studio/actions/workflows/ci.yml/badge.svg)](https://github.com/yangdw2024/GROMACS-Studio/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/yangdw2024/GROMACS-Studio)](https://github.com/yangdw2024/GROMACS-Studio/releases)
[![npm](https://img.shields.io/npm/v/@yangdw2024/gromacs-studio)](https://www.npmjs.com/package/@yangdw2024/gromacs-studio)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

[English](README.md) | [中文说明](README_ZH.md) | [完整使用说明书](docs/USER_MANUAL.md) | [验证与科学边界](docs/VALIDATION.md)

**GROMACS Studio** 是下一代分子动力学科研工作台与官方 Rust MCP 服务器（`Tauri 2 + React 19 + Dockview + 3Dmol WebGL + ECharts 6 + Rust`），对齐 **WaveCraft 工程与 UI/UX 生态规范**，提供 `-maxwarn 0` 安全审计、出版级 2D/3D 可视化与 AI Agent 自动化能力。

> **科学诚实声明**：进程退出码 `0` 仅表示外部命令运行结束，不代表力场、系综或平衡判据已通过科学验证；请务必核查 `.gro`、`md.log` 与收敛指标。

![GROMACS Studio 功能演示动画](docs/images/demo_walkthrough.gif)

---

## 核心特性

- **自由停靠无死面板**：基于 Dockview 实现任意分屏拖拽、一键布局预设（`模拟工作流` / `3D 结构检视` / `数据分析出图` / `自由双屏`）、最大化与独立浮窗。
- **9 套主题 + 8 套字体 + Windows ClearType 保真**：3 套浅色（`科研纯白` / `暖纸护眼` / `清朗青白`）+ 6 套中性炭底暗色（`暗岩灰` / `北欧冰川` / `深空蓝` / `翡翠极光` / `日暮琥珀` / `曜石黑`），支持 `12–26px` 全站字号缩放与 Arial + 微软雅黑默认搭配。
- **出版级 2D XVG 绘图与调参浮窗**：出图主题与暗色 UI 解耦（默认 `ACS 粗体` 纯白），支持 7 套文献配色（含 Okabe-Ito 色盲友好）、成对 `X/Y 轴反转`、右键呼出可拖拽缩放 `FloatingPlotCard`、`600 DPI PNG`、真矢量 `SVG` 与 `CSV / LaTeX / Word 三线表` 导出。
- **交互式 3D 分子视口**：支持 `球棍` / **`甘草棒 (Licorice 0.16Å)`** / `棍状` / `飘带` / `范德华球` / `线框`，一键 `正/侧/顶/复位`，独立原子标签（默认关、亮度自适应反色）与 SA Z-切片。
- **安全 MD 流程与 SA 蒸发**：默认严格 `-maxwarn 0` 并留痕于 `simulation_manifest.json`；严格区分空间 Z 坐标（`z_top`/`z_bottom`）与 GRO 记录顺序；明确区分「回滚（恢复 `.bak`）」与「复用（载入已有产物）」。
- **加固 Rust 内核与 14 工具 MCP 服务**：`UTF-16LE/BE BOM → UTF-8 BOM → UTF-8 → GBK (CP936)` 解码、`64 MiB` 有界读取 + `16 MiB` 日志尾扫、`ActiveRunGuard` RAII 守护、`gmx` 白名单且禁落工作目录、WSL2 `bash -s` stdin、真实环境探测（`PATH` / `wsl -l -q` / `~/.ssh/config`）。

## 全功能截图展示

| MD 12 步安全流程（科研纯白） | 3D 分子视口 |
| :---: | :---: |
| ![Workbench Light](docs/images/01_workbench_light.png) | ![3D Viewport](docs/images/02_viewer3d_licorice.png) |
| **出版级 2D XVG + 调参浮窗** | **翡翠极光暗色主题 + 纯白 ACS 画布** |
| ![XVG Floating Card](docs/images/03_xvg_acs_floatcard.png) | ![Emerald Theme](docs/images/04_theme_emerald.png) |
| **GROMACS 全命令库 (90+)** | **AI Agent · MCP 工作室** |
| ![Omni Commands](docs/images/05_omni_commands.png) | ![MCP Studio](docs/images/09_mcp_studio.png) |
| **增强采样 / PLUMED** | **MMPBSA 自由能 / 脚本与 SLURM** |
| ![PLUMED](docs/images/06_sampling_plumed.png) | ![Script SLURM](docs/images/08_script_slurm.png) |

## 快速开始

```bash
npm ci
npm run build
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
python -m unittest discover -s tests -p "test_*.py" -v
npm run tauri dev
```

更多说明请查阅：[完整使用说明书 (docs/USER_MANUAL.md)](docs/USER_MANUAL.md) · [验证与边界 (docs/VALIDATION.md)](docs/VALIDATION.md) · [更新日志 (CHANGELOG.md)](CHANGELOG.md)。

## 开源许可

MIT License · Copyright (c) 2024–2026 `yangdw2024`。

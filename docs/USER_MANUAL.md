# GROMACS-Studio 使用说明书（v0.3.0）

> 面向分子动力学（MD）科研用户的桌面与 Web 预览工作台完整操作手册。  
> 设计与工程规范对齐 [WaveCraft 生态规范](https://github.com/yangdw2024/WaveCraft)。  
> **科学声明**：本工具旨在降低操作摩擦并强化可复现护栏；进程退出码为 `0` **不等同于**力场、系综或平衡判据通过科学校验。

---

## 目录

1. [快速入门与运行模式](#1-快速入门与运行模式)
2. [外观系统：9 套主题、8 套字体与 ClearType 保真](#2-外观系统9-套主题8-套字体与-cleartype-保真)
3. [自由停靠工作台与快捷操作](#3-自由停靠工作台与快捷操作)
4. [MD 12 步安全流程与 `-maxwarn 0` 审计](#4-md-12-步安全流程与--maxwarn-0-审计)
5. [溶剂挥发（SA）与「回滚 vs 复用」区分](#5-溶剂挥发sa与回滚-vs-复用区分)
6. [出版级 2D XVG 绘图与调参浮窗](#6-出版级-2d-xvg-绘图与调参浮窗)
7. [3D 分子视口（3Dmol WebGL）](#7-3d-分子视口3dmol-webgl)
8. [全命令库、增强采样、MMPBSA 与脚本/SLURM](#8-全命令库增强采样mmpbsa-与脚本slurm)
9. [AI Agent MCP 14 工具接入指南](#9-ai-agent-mcp-14-工具接入指南)
10. [计算通道探测（Local / WSL2 / Linux SSH）](#10-计算通道探测local--wsl2--linux-ssh)
11. [故障排查与已知边界](#11-故障排查与已知边界)

---

## 1. 快速入门与运行模式

### 1.1 两种运行模式

| 模式 | 启动方式 | 能力范围 |
| :--- | :--- | :--- |
| **桌面端（推荐）** | `npm run tauri dev` 或构建后的 Tauri 桌面程序 | 真实文件系统扫描、原生弹窗、Local / WSL2 / SSH 提交 `gmx` 任务、日志持久化、自动 `.bak` 备份与回滚 |
| **浏览器预览模式** | `npm run dev` 或 `npm run preview`（打开 `http://localhost:1420`） | 界面与交互完整可用，使用明确标记为 `浏览器预览` 的示例数据展示 3D/XVG 效果，**不会**伪造真实模拟结果 |

### 1.2 从源码构建与测试

```bash
npm ci
npm run build
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
python -m unittest discover -s tests -p "test_*.py" -v
```

### 1.3 使用 npm 包（前端静态资源）

```bash
npm install @yangdw2024/gromacs-studio@0.3.0
```

---

## 2. 外观系统：9 套主题、8 套字体与 ClearType 保真

点击顶栏右侧 **主题按钮（如 `科研纯白 ▾`）** 即可实时切换并自动保存到 `localStorage`：

- **浅色 3 套**：`科研纯白`（投影/论文首选）、`暖纸护眼`（米白久读）、`清朗青白`
- **暗色 6 套**：`暗岩灰`（中性炭底+蓝）、`北欧冰川`、`深空蓝`、`翡翠极光`（中性炭底+翠绿）、`日暮琥珀`（中性炭底+暖橙）、`曜石黑`（纯黑 OLED）
- **字体预设 8 套**：默认 `Arial + 微软雅黑`，可选系统默认、微软雅黑/苹方、楷体、宋体、Times New Roman、Georgia、等宽编程字体
- **全站字号缩放**：`12px – 26px` 滑块实时缩放，一键复位 `14px`
- **Windows ClearType 保真**：全局禁用导致中文小字发虚的灰度 `antialiased`，保持 `-webkit-font-smoothing: auto`。

![暗色翡翠极光主题 + 纯白 ACS 出版级绘图与调参浮窗](images/04_theme_emerald.png)

---

## 3. 自由停靠工作台与快捷操作

工作台基于 **Dockview** 构建，彻底摒弃固定死面板：

- **拖拽分隔线**：所有左右/上下分隔条支持自由拉伸
- **一键预设**：顶栏提供 `模拟工作流` / `3D 结构检视` / `数据分析出图` / `自由双屏` 4 套布局预设
- **面板最大化 / 独立浮窗**：每个面板标题栏右上角均可点击「最大化」或「弹出为独立自由浮窗」
- **命令面板**：按 `Ctrl+K` 快速检索并跳转任意面板、切换主题或打开计算通道配置
- **科学边界提示**：底栏左侧点击 `科学边界提示 ▾` 可展开/收起当前运行模式与安全护栏说明

![MD 12 步安全工作流主界面（科研纯白）](images/01_workbench_light.png)

---

## 4. MD 12 步安全流程与 `-maxwarn 0` 审计

1. **标准流程**：`pdb2gmx` → `editconf` → `solvate` → `genion` → `EM` → `NVT` → `NPT` → `Production MD`
2. **默认零容忍策略**：所有 `grompp` 命令默认强制 `-maxwarn 0`；硬上限为 `10`
3. **非零放行留痕**：如确需 `-maxwarn > 0`（如部分 SA 阶段电荷舍入警告），必须在弹窗中填写科学依据，系统自动追加写入工作区 `simulation_manifest.json`
4. **运行实时监控**：底部「运行终端 & 作业中心」实时显示**当前阶段、已运行秒数、最新 GROMACS `step`**，并提供 `审计清单` 标签页直接查看真实 `simulation_manifest.json`

---

## 5. 溶剂挥发（SA）与「回滚 vs 复用」区分

- **空间 Z 坐标与记录顺序严格区分**：
  - `z_top` / `z_bottom`：按真实三维 Z 坐标排序移除最顶部或最底部溶剂分子
  - `top` / `bottom`：按 `.gro` 文件记录顺序移除
- **原地覆盖保护**：输入与输出 `.gro`/`.top` 路径相同时直接拒绝执行
- **清晰区分两个易混淆概念**：
  - **回滚（Rollback）**：从覆盖前自动生成的 `.bak` 备份文件恢复磁盘状态（支持 `write_file_cmd` 与 `rollback_backup_cmd`）
  - **复用（Reuse）**：直接读取工作区已有的 `.gro` / `.xvg` 产物进行检视与出图，**零重复计算**

---

## 6. 出版级 2D XVG 绘图与调参浮窗

- **出图主题与 UI 深浅色彻底解耦**：即使界面使用 `翡翠极光` 暗色主题，默认导出的仍为 **`ACS 粗体 (白底)`**
- **调参浮窗（`FloatingPlotCard`）**：点击工具栏 `调参浮窗` 或 **右键点击图表区域** 呼出；支持标题栏拖动、右/下/右下角拉伸、视口边界钳制并持久化位置与尺寸
- **4 套出图预设**：`ACS 粗体 (白底)`、`Nature 极简`、`透明黑字 (PPT/AI)`、`暗色汇报`
- **7 套科研配色**：`OPV 二元体系`、`OPV 三元体系`、`Okabe-Ito (色盲友好)`、`Nature (NPG)`、`Adv. Mater.`、`JACS / ACS`、`Science (AAAS)`
- **成对反轴开关**：同时提供 `X 轴反转` 与 `Y 轴反转`
- **多格式导出**：
  - `600 DPI PNG`（`pixelRatio: 4`）与真矢量 `SVG`（`renderToSVGString()`）
  - 统计区间表一键导出 **`CSV`**、**`LaTeX (booktabs)`**、**`Word 三线表 (.doc)`**
- **切换工作区自动清零**：切换 `workDir` 时自动清空上一个目录的叠加曲线，防止跨目录混画

![出版级 2D XVG 绘图与可拖拽调参浮窗](images/03_xvg_acs_floatcard.png)

---

## 7. 3D 分子视口（3Dmol WebGL）

- **渲染风格**：`球棍 (Ball & Stick)`、`甘草棒 (Licorice 0.16Å)`、`棍状`、`飘带 (Cartoon)`、`范德华球`、`线框`
- **独立原子标签开关**：默认关闭（`关 / 非氢 / 全部`），与着色方案解耦，且标签文字根据背景亮度自动黑白反转
- **标准视角**：一键切换 `正 / 侧 / 顶 / 复位`
- **溶剂与切片**：一键开关水分子显示、晶胞边框与 SA Z-蒸发切割平面
- **切分子清残留**：切换结构文件时自动清空上一个分子的点击原子信息与错误提示

![3D 分子视口（ALA-ALA 二肽）](images/02_viewer3d_licorice.png)

---

## 8. 全命令库、增强采样、MMPBSA 与脚本/SLURM

- **GROMACS 全命令库**：分类检索并自由编辑执行命令行（`gmx help <cmd>` 内置预览）
- **分析工具别名对齐**：`rmsd` 自动映射为 `gmx rms`，`mindist` 使用 `-od`，同时支持 `rama`、`rdf`、`hbond`、`gyrate`、`sasa`、`msd`、`density`、`cluster`、`energy` 等
- **增强采样 / PLUMED**：一键生成 `em`/`nvt`/`npt`/`md`/`anneal.mdp` 及 `PLUMED MetaD / ABF` 输入模板
- **gmx_MMPBSA**：`ps → 1-based 帧索引` 自动换算并生成 `mmpbsa.in`（含 `dt_ps <= 0` 拦截）
- **脚本与 SLURM**：内置 14 套标准与科研流程模板，支持真实读取本地脚本文件；保存 `.bat` 时自动使用 CRLF 换行

| 全命令库 | 增强采样 / PLUMED |
| :---: | :---: |
| ![全命令库](images/05_omni_commands.png) | ![增强采样](images/06_sampling_plumed.png) |
| **MMPBSA 自由能** | **脚本与 14 套模板** |
| ![MMPBSA](images/07_mmpbsa_energy.png) | ![脚本与模板](images/08_script_slurm.png) |

---

## 9. AI 智能体诊断闭环与 MCP 14 工具接入指南

`v0.3.0` 将「AI 智能体 · MCP」面板升级为三模式工作台（对齐 WaveCraft `AiAgentWorkspace`）：

1. **`Prompt 接力 (零 Key)`（默认）**：一键将脱敏后的 `simulation_manifest.json`、最近 `md.log` 遥测与告警、XVG 统计（Mean/SD/Min/Max）及运行环境打包为 Markdown 诊断提示词；严禁包含宿主用户名与密钥，支持复制、粘贴回复及导出 Markdown 报告。
2. **`本机 CLI 桥接`**：只读探测 `PATH` 中的 `codex` / `claude` / `gemini`（直接参数数组 spawn，**不经 `cmd.exe /C`**，超时清理进程树）。可选折叠式 OpenAI 兼容 HTTPS 端点强制 SSRF 防护（拦截私网/回环/`169.254.169.254`、禁用 `30x` 重定向、`--resolve` IP 钉死防 DNS 重绑定），API Key 仅经 `curl -K -` stdin 内存转发，绝不落盘。
3. **`外部 MCP (14 工具)`**：`gmx-mcp.exe` 基于官方 Rust `rmcp` SDK（`stdio` 传输），UI 卡片与服务端实露 **14 个工具**完全一致（含 `list_gromacs_jobs` 与 `generate_scientific_report`）。

所有 AI 建议的写入或执行操作（如 `.mdp` 修改、`-cpi -append` 断点续跑）均以「预览 + 人工确认」卡片呈现，绝不静默执行。

### 实时动力学监督驾驶舱（Live Monitor）

在底部「运行终端 & 作业中心」切换至 **`实时监控`** 标签页：
- 增量有界解析 `md.log`（支持本地与远端 SSH 复用同一套界面），展示 4 张 KPI 卡（`Step/Time`、`Temp/Press`、`ns/day + ETA`、`LINCS/健康度`）；
- ECharts 实时迷你趋势曲线（支持切换指标、`ACS 白底 / 跟随主题`，保留最近 240 点窗口）；
- 异常告警单行折叠条（出现 `CRITICAL` 如 `NaN/Inf`、连续温偏 >20%、体积骤降 >30%、`LINCS` 激增时自动展开高亮）；
- 一键预览并人工确认 `-cpi <deffnm>.cpt -append` 断点续跑命令。

### 多节点 SSH & HPC 队列闭环

在顶栏「计算通道配置」中支持：
- 保存多个非敏感 SSH 节点 Profile（绝不保存密码或私钥内容）；
- 一键探测远端调度器（`slurm` / `sge` / `pbs` / `direct`）、`gmx` 版本与 CPU/GPU；
- 安全列出远端白名单产物（`.xvg/.gro/.pdb/.log/.edr/.top/.itp/.mdp/.json`）并通过 `scp` 拉回本地工作区（覆盖前写 `.bak`）；
- 队列作业支持真实 `squeue`/`qstat`/`scancel`/`qdel`（严格校验数字/安全字符 Job ID）。

`gmx-mcp.exe` 暴露的 **14 个工具**：

`submit_mdrun`、`gromacs_job_status`、`list_gromacs_jobs`、`cancel_gromacs_job`、`gromacs_job_report`、`generate_scientific_report`、`inspect_workspace`、`validate_structure_and_log`、`build_md_pipeline_dry_run`、`check_grompp_safety`、`parse_ndx_and_convert_mmpbsa`、`preview_gro_structure`、`build_remote_ssh_command`、`build_analysis_tool_command`。

在 MCP 客户端配置 `GMX_STUDIO_JOB_PROFILE` 环境变量指向操作者维护的 JSON 配置文件：

```json
{
  "mcpServers": {
    "gromacs-studio": {
      "command": "<path-to>/gmx-mcp.exe",
      "args": [],
      "env": {
        "GMX_STUDIO_JOB_PROFILE": "<path-to>/profile.json"
      }
    }
  }
}
```

![AI Agent MCP Studio](images/09_mcp_studio.png)

---

## 10. 计算通道探测（Local / WSL2 / Linux SSH）

打开顶栏 **计算通道按钮** 后自动调用 `probe_environment_cmd`，零假默认值：

- 动态探测 OS / 架构 / CPU 并行线程数（`available_parallelism()`）
- 动态查找 `PATH` 中的 `gmx` 可执行文件（禁止指向工作目录内部防上传执行链）
- Windows 下自动执行 `wsl -l -q` 获取真实 WSL 发行版列表；WSL 调用无 stdin 命令时走 **`bash -s` stdin** 并双引号包裹 `"$PATH"`
- 自动解析 `~/.ssh/config` 别名；强制 `StrictHostKeyChecking=yes`、`BatchMode=yes` 与 POSIX 单引号安全转义

---

## 11. 故障排查与已知边界

完整验证证据与科学边界披露见 [VALIDATION.md](VALIDATION.md)。

- **Windows 下 `gmx` 日志乱码**：已内置 `UTF-16LE/BE BOM → UTF-8 BOM → UTF-8 → GBK (CP936)` 自动解码。
- **远端作业取消**：点击停止会立即终止本地 `wsl.exe`/`ssh.exe` 代理进程；若远端已提交 SLURM/nohup 脱离会话作业，请登录集群用 `scancel` 确认。
- **超大文件保护**：`.gro`/`.pdb`/`.xvg` 单次读取上限 `64 MiB`（`MAX_GRO_ATOMS = 5_000_000`）；超过 `16 MiB` 的 `md.log` 自动启用有界尾扫模式。
- **Windows 2026.3 GPU 崩溃**：见 [JOBS.md](development/2026-11-18/JOBS.md) 记录；本机实测 `2025.1-SM120-AVX512` 与 `2026.1-plumed-CUDA` 正常运行。

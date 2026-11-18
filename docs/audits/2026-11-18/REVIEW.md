# GROMACS Studio 代码审计（2026-11-18）

## 结论

当前提交 `0fc4e3f` 能通过前端构建和现有 Rust 单元测试，但仍是可运行界面与部分后端原语的组合，不能认定为“完整真实科研流程”或可直接用于重要模拟数据。以下为源码可定位的问题；本轮未运行真实 MD、未改动现有模拟数据。

## 主要发现（按影响排序）

### P0-1：SA 单轮删除可生成不匹配或缺失的拓扑，并覆盖既有输出

`crates/gmx-core/src/sa.rs:61-69` 对短于 44 字符的原子行直接跳过，Z 坐标解析失败当作 0；`139-146` 先直接写目标 GRO，再尝试读写拓扑。输入 `.top` 不存在时仍返回成功且报告输出 `.top` 路径。`159-185` 只按残基名匹配 `[ molecules ]` 名称，没有验证匹配到恰好一项、输入计数与 GRO 一致，也没有处理残基名与 moleculetype 名称不同的情形。界面把固定 `sa_loop_N.gro/.top` 直接作为目标（`src/tabs/MdPipelineTab.tsx:165-182`），无存在性检查、暂存文件或原子提交。结果可能是损坏的坐标和拓扑组合、假成功、或覆盖旧轮次。应先完整验证输入与映射，计算后写入同目录临时文件，双文件校验通过后再提交，并拒绝覆盖或提供显式备份。

### P0-2：停止按钮无法停止计算，且允许重入执行

`src/App.tsx:365-372` 的停止按钮只追加日志；`249-274` 可被多个按钮并行调用，没有作业互斥或取消令牌。`src-tauri/src/lib.rs:309-447` 将子进程作为局部变量等待结束，没有进程登记/kill 命令。用户点击“停止”后 GROMACS 仍继续写文件；切换标签还可启动另一条写同名输出的流水线。应由 Rust 管理作业 ID、取消和进程树终止，并在 UI 禁止冲突作业。

### P1-1：MD 参数控件未驱动生成和运行

`src/tabs/MdPipelineTab.tsx:67-70,101-119` 的温度、压力、步长、步数没有进入 `MdPipelineConfig`；生成的流水线只引用已有 `em/nvt/npt/md.mdp`（`crates/gmx-core/src/runner.rs:145-197`），没有生成或保存这些文件。阶段卡片展示 `{tempK}`、`{pressBar}` 和时长（`src/tabs/MdPipelineTab.tsx:353-456`），但运行实际取决于磁盘上既有 MDP，显示值可以与真实计算参数相反。应将参数写入可审查的 MDP 快照并核对实际运行输入；已有 MDP 模式应明确显示解析后的值。

### P1-2：SA 连续循环和退火运行是日志按钮

`src/tabs/MdPipelineTab.tsx:864-872` 的“全自动 SA”只打印启动消息，不循环删除、grompp、mdrun 或记录断点；`986-994` 的“运行退火模拟”也只打印消息。退火“生成 anneal.mdp”仅放入组件 state (`188-203,997-1001`)，没有写入工作目录。应在实现前将这些操作标为预览/未就绪，正式实现需阶段状态、输入输出检查、断点与取消。

### P1-3：`-maxwarn` 审计记录缺少实际警告，执行器可绕过护栏

`src/App.tsx:790-805` 调用审计接口时传 `gromppOutput: ""`、固定 `command: "gmx grompp"` 和固定步骤名，记录发生在运行之前；因此 manifest 无法包含本次 grompp 的实际警告与准确命令。`src-tauri/src/lib.rs:309-447` 对任意 `CommandSpec` 直接执行，不检查 `grompp -maxwarn`；脚本工作台可运行任意文本（`src/tabs/ScriptTab.tsx:95-112`）。`crates/gmx-core/src/validation.rs:483-504` 对损坏的旧 manifest 静默重置并直接覆写，也无哈希/签名；README 所称“cryptographically logged”不成立。应在统一执行层校验阈值，并在完成后把实际命令、警告、退出码和理由关联保存；损坏清单应报错并保留原件。

### P1-4：浏览器预览返回假成功，先前提供的 URL 无法验收原生功能

`src/services/tauriBridge.ts:18-37` 在普通浏览器虚构工作区文件；`85-101` 校验固定 PASS；`245-254` 的 `runCommandTarget` 固定返回 0；文件选择退化为 prompt (`257-279`)。因此在 `http://127.0.0.1:1420/` 刷新只能验收部分前端交互，不能验收原生目录对话框、真实计算、文件与审计。应在浏览器模式显著标记“演示/不可执行”，对执行和验证返回不可用错误，桌面功能使用 Tauri 客户端验收。

### P1-5：脚本模板的名称与实际脚本不符

`src/services/scriptTemplates.ts:10-27` 列出 14 个模板，但 Shell 分支只有 EM、完整 MD 的专门实现，其余均落入通用 `${key}.mdp` + grompp/mdrun (`231-267`)；Batch 全部使用同一通用模板 (`270-278`)。例如选择“RDF 分析”或“ClFFCl SA蒸发”的 Shell/Batch 模板不会执行相应分析/蒸发流程。PowerShell SA 模板调用未在本仓库提供的 `gmx-studio-sa-delete` (`111-143`)，并直接覆盖工作文件。应按语言逐模板实现与测试，缺失的语言版本禁用；SA 删除应通过受控后端接口。

### P1-6：脚本“加载”和“管理自定义模板”未实现

`src/tabs/ScriptTab.tsx:69-77` 选择文件后只打印路径，没有读入脚本内容；`232-239` 自定义模板管理只写日志。保存用浏览器下载 (`79-93`)，无法选择工作目录或覆盖策略。`40-53` 的 effect 在切换脚本类型时重建 Dry-Run 文本，可能覆盖用户编辑。应增加受控文件读写/持久化，明确编辑状态与覆盖确认。

### P1-7：任务目标和脚本语言没有端到端对齐

`src/tabs/ScriptTab.tsx:95-112` 在 Windows Local 默认执行 `bash -c`，机器未安装 Bash 即失败；PowerShell 模板用 `Set-Location $PSScriptRoot` (`src/services/scriptTemplates.ts:35-45`)，但运行采用 `powershell -Command <文本>`，该变量不是脚本文件目录。`crates/gmx-core/src/targets.rs:75-110` 会将脚本包装成 WSL `bash -c`，即使用户在工作台选了 PowerShell/Batch。目标配置中的本地/远程 GMX 路径和 scheduler 也没有接入执行命令（`crates/gmx-core/src/targets.rs:9-30`，`src-tauri/src/lib.rs:316-348`）。应建立明确的目标 × 语言兼容矩阵，拒绝不兼容组合并使用配置的可执行文件。

### P2-1：分析与轨迹工具覆盖面被高估

`src/tabs/AnalysisPlottingTab.tsx:14-18` 列 19 项，`crates/gmx-core/src/runner.rs:225-281` 的 builder 只支持其中一部分，而且键值不一致（例如 UI `rmsd`，builder 用 `rms`；`mindist/anaeig/sham/dipdip/rama/trjconv` 不在 builder 分支），选择后会报“未找到工具”。`src/tabs/TrajectoryTab.tsx:7-27` 列 5 步，但一次只执行所选的一步，且硬编码 stdin `1\n0\n`；未实现声明的 7 项格式转换。应统一工具注册表、每个工具的参数与选择组协议，并提供实际链式 PBC 工作流。

### P2-2：状态与审计面板显示静态断言

`src/App.tsx:426-437,705-724` 将 GROMACS 版本、GPU、OpenMP、WSL、MCP 活跃状态和 manifest 内容写死为成功文案，没有探测后端或读取清单。工作区切换时 `dryRunCommands` 未清空 (`241-247`)，顶部“一键运行”可在新工作区重放旧命令 (`374-381`)。应来自实时探测与文件读取，切换工作区时失效旧计划并要求重新确认输入。

### P2-3：README 和版本/许可证信息不一致

README 声称 100% 科学功能、加密审计和 MIT 许可；仓库 `Cargo.toml` 声明非商业 LicenseRef，`src-tauri/tauri.conf.json` 与 `package.json` 为 `0.1.0`，UI 为 `5.0.0-alpha`。应在确定实际授权和交付边界后统一文档、界面与元数据。README 的功能表应以已通过端到端验收的功能为准。

## 验证与限制

- `npm run build`：通过，TypeScript 与 Vite 成功构建。
- `cargo test --workspace --offline`：通过，Rust 9 个单元测试；Tauri 主程序 0 个测试。测试不证明真实 GROMACS/WSL/SSH/SA 连续运行正确。
- 使用本机 `gmx genion -h` 做只读帮助检查；本轮未运行任何物理模拟、未打开原生桌面交互，也未验证 WebGPU 渲染或拖拽行为。
- 新增文档之外没有修改源代码；没有备份必要。审计的 `.audit_tmp` 仅用于 D 盘临时环境。尝试清理该目录时，自动执行审查拒绝了递归删除命令；目录保留为未跟踪的 Node 编译缓存，未强行绕过拦截。

## 建议修复顺序与验收门槛

1. 先修 SA 原子/拓扑一致性、事务写入和覆盖保护，并用多残基、名称不一致、损坏输入与中断场景测试。
2. 建立作业生命周期：唯一 ID、互斥、取消、进程树终止、完成后文件与日志校验。
3. 使 MDP 参数与磁盘文件一致；每步执行前展示并冻结输入快照，再跑一套小型、可复现的 GROMACS 参考体系。
4. 统一 `-maxwarn` 审计到执行器，记录真实警告及命令；浏览器演示与桌面计算明确区分。
5. 逐项实现或降级标注脚本模板、SA 连续流程、退火、分析工具和诊断，完成 Windows Local、WSL2、SSH 的分别验收。

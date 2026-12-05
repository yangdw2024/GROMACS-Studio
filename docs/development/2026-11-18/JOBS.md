# 作业执行与 MCP 接入

## 桌面工作台

桌面端通过 Rust 提交整个命令序列。顶部显示实际作业状态、当前阶段和 GROMACS 输出中最近报告的步数。终端显示带顺序编号的 stdout/stderr 尾部，遇到非零退出码停止后续阶段。停止按钮终止当前本地直接子进程。由脚本另行启动的后代进程和 Linux/WSL 远端进程需要后续接入相应的作业取消机制。

SSH 设置中的测试会检查配置的工作目录、环境脚本和 `gmx --version`。使用已信任主机密钥和已有 SSH 认证。直接 SSH 计算要求输入文件已经位于远端工作目录。SSH 返回 255 时记录连接丢失，需要在服务器确认作业状态。

## MCP 接入

构建 `gmx-mcp` 后，将 MCP 客户端的 stdio 命令指向 `<gromacs-studio-root>/target/debug/gmx-mcp.exe`。在客户端配置的环境变量中设置 `GMX_STUDIO_JOB_PROFILE`，其值为操作者维护的 JSON 文件路径。现有报告目录可以配置在独立数据盘目录。

本地配置示例，路径应改为实际目录和程序。

```json
{
  "work_dir": "D:/GROMACS/jobs",
  "report_dir": "D:/GROMACS/reports",
  "target": {
    "kind": "local",
    "gmx_path": "D:/GROMACS/bin/gmx.exe"
  }
}
```

Linux SSH 配置示例，其中工作目录应预先放好 TPR，SSH 主机密钥应由操作者核对后加入信任库。这里的域名仅为示例。

```json
{
  "work_dir": "D:/GROMACS/jobs",
  "report_dir": "D:/GROMACS/reports",
  "target": {
    "kind": "linux_ssh",
    "id": "research",
    "label": "Research Linux",
    "host": "compute.example.org",
    "port": 22,
    "username": "researcher",
    "identity_file": "D:/SSH/research_ed25519",
    "remote_gmx_path": "/opt/gromacs/bin/gmx",
    "remote_env_script": null,
    "remote_workdir": "/home/researcher/gromacs-jobs",
    "scheduler": "direct",
    "slurm_partition": null,
    "slurm_gpus": null
  }
}
```

1. `submit_mdrun` 接受该目录下的 .tpr 基名与明确指定的步数，返回作业 ID 和本轮独有的输出前缀。步数参数会覆盖 TPR 中的运行步数。
2. Agent 可轮询 `gromacs_job_status`，按日志的 sequence 去重，读取阶段、最近报告步数和错误。每个 MCP 会话当前只接受一个活动作业。
3. Job 完成后调用 `gromacs_job_report` 获取执行证据。设置 `report_dir` 后，进程结束时自动写入 JSON 报告，写入错误通过 `report_error` 返回。
4. Agent 应结合实际 GROMACS 产物分析。报告中的 `scientific_validation` 当前为 `not_performed`，普通退出码不能判断结构、能量或平衡是否符合科研要求。

桌面与 MCP 使用相同执行模块，各自管理进程内作业。报告文件可独立读取。跨进程作业查询、后台守护与重启恢复、SFTP、调度器、远程取消和自动触发大模型分析仍需接入。连续 SA 和退火运行已标为待迁移。旧版参数、文件及模板的完整迁移仍以基线计划为准。

## 操作记录

- 核对两仓库基线，归档新仓库代码并校验快照哈希。
- 修复桌面通道参数序列化。用真实作业状态替换静态运行提示，接入本地取消与 SSH 环境探测。
- 新增 MCP 作业工具及 stdio 测试。测试验证拒绝越出配置目录的文件名、进程真实错误与报告一致性。
- 成功定位并彻底解决 Windows GROMACS 执行 I/O 错误与 GPU 资源分配问题：
  1. 权限隔离根因：原 `<legacy-gromacs-gui-root>/gromacs/` 目录附带了沙盒进程信任标签（Process Trust / AppContainer SID `S-1-4-1002438418-408463671`），限制其子进程只能写入该根目录以内。为此在 `<gromacs-studio-root>/gromacs/` 部署了纯净的 2025.1 运行环境，解除 ACL 限制。
  2. GROMACS 版本问题：2026.3 在本机 Windows GPU 环境下直接异常退出（0xC0000005），验证确认 2025.1-SM120-AVX512 和 2026.1-plumed-CUDA 均 100% 正常。
  3. GPU 资源匹配：在开启 GPU 运算时，`gmx mdrun` 仅指定 `-ntomp 1` 会因 MPI rank 未指定引发 GROMACS 报错退出。已在 `crates/gmx-mcp/src/lib.rs` 中补充 `-ntmpi 1 -ntomp 1` 参数。
- 本地与 MCP 端到端真实模拟验证（`tests/mcp_job_smoke.py`）顺利跑通，退出码为 0，成功生成坐标产物并输出 JSON 执行报告（参见 `mcp-smoke-result.json`）。
- 工作区 10 个 Rust 单元测试和生产构建全部通过。前端生产构建通过。
- 审计基线之后发现工作树另有 `vite.config.ts` 的监视规则改动。本轮保留了该改动。

命令参数参考 [GROMACS 2026.3 mdrun 手册](https://manual.gromacs.org/documentation/2026.3/onlinehelp/gmx-mdrun.html)。

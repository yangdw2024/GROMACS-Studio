import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  Download,
  FolderSearch,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import type { ExecutionTarget, Language, SchedulerKind, SshProfile } from "../types/gromacs";
import {
  listRemoteDir,
  loadSshProfiles,
  probeEnvironment,
  probeRemoteCluster,
  pullRemoteArtifact,
  saveSshProfiles,
  schedulerCancel,
  schedulerStatus,
  testSshConnection,
  type EnvironmentProbe,
} from "../services/tauriBridge";

interface ServerChannelModalProps {
  open: boolean;
  lang: Language;
  workDir?: string;
  target: ExecutionTarget;
  onChangeTarget: (t: ExecutionTarget) => void;
  onOpenStructure3D?: (file: string) => void;
  onOpenXvg?: (file: string) => void;
  onRefreshWorkspace?: () => void;
  onLog?: (stream: "stdout" | "stderr" | "system", text: string) => void;
  onClose: () => void;
}

const ALLOWED_PULL_EXTS = [".xvg", ".gro", ".pdb", ".log", ".edr", ".top", ".itp", ".mdp", ".json"];

export const ServerChannelModal: React.FC<ServerChannelModalProps> = ({
  open,
  lang,
  workDir = ".",
  target,
  onChangeTarget,
  onOpenStructure3D,
  onOpenXvg,
  onRefreshWorkspace,
  onLog,
  onClose,
}) => {
  const [mode, setMode] = useState<ExecutionTarget["type"]>(target.type);
  const [distro, setDistro] = useState(target.type === "Wsl2" ? target.distro : "");
  const [gromacsRoot, setGromacsRoot] = useState(
    target.type === "Wsl2" ? target.gromacs_root : ""
  );
  const [wslEnv, setWslEnv] = useState(
    target.type === "Wsl2" ? target.env_script ?? "" : ""
  );

  // Multi-node SSH profile state (ZERO passwords or private key contents persisted!)
  const [profiles, setProfiles] = useState<SshProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState<string>("");
  const [label, setLabel] = useState(target.type === "LinuxSsh" ? target.label ?? "" : "");
  const [host, setHost] = useState(target.type === "LinuxSsh" ? target.host : "");
  const [port, setPort] = useState(target.type === "LinuxSsh" ? target.port : 22);
  const [username, setUsername] = useState(
    target.type === "LinuxSsh" ? target.username : ""
  );
  const [identityFile, setIdentityFile] = useState(
    target.type === "LinuxSsh" ? target.identity_file ?? "" : ""
  );
  const [remoteEnv, setRemoteEnv] = useState(
    target.type === "LinuxSsh" ? target.remote_env_script ?? "" : ""
  );
  const [remoteWorkdir, setRemoteWorkdir] = useState(
    target.type === "LinuxSsh" ? target.remote_workdir : ""
  );
  const [scheduler, setScheduler] = useState<SchedulerKind>(
    target.type === "LinuxSsh" && target.scheduler ? target.scheduler : "direct"
  );

  const [envProbe, setEnvProbe] = useState<EnvironmentProbe | null>(null);
  const [probeMsg, setProbeMsg] = useState<string | null>(null);
  const [clusterReport, setClusterReport] = useState<string | null>(null);
  const [remoteFiles, setRemoteFiles] = useState<string[]>([]);
  const [hpcJobId, setHpcJobId] = useState("");
  const [schedulerMsg, setSchedulerMsg] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);
  const [pullingFile, setPullingFile] = useState<string | null>(null);
  const [probeFailed, setProbeFailed] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const runEnvProbe = async () => {
    try {
      const info = await probeEnvironment();
      setEnvProbe(info);
    } catch {
      setEnvProbe(null);
    }
  };

  useEffect(() => {
    if (open) {
      setFormError(null);
      runEnvProbe();
      loadSshProfiles()
        .then((list) => setProfiles(list))
        .catch(() => setProfiles([]));
    }
  }, [open]);

  if (!open) return null;

  const handleLoadProfile = (id: string) => {
    setSelectedProfileId(id);
    const p = profiles.find((x) => x.id === id);
    if (!p) return;
    setLabel(p.label);
    setHost(p.host);
    setPort(p.port);
    setUsername(p.username);
    setIdentityFile(p.identity_file ?? "");
    setRemoteEnv(p.remote_env_script ?? "");
    setRemoteWorkdir(p.remote_workdir);
    setScheduler(p.scheduler);
    setFormError(null);
  };

  const handleSaveProfile = async () => {
    if (!host.trim() || !username.trim()) {
      setFormError("保存节点 Profile 前请填写 Host 与 Username。");
      return;
    }
    const id = selectedProfileId || `node-${Date.now()}`;
    const entry: SshProfile = {
      id,
      label: label.trim() || `${username.trim()}@${host.trim()}`,
      host: host.trim(),
      port: Number(port) || 22,
      username: username.trim(),
      identity_file: identityFile.trim() || null,
      remote_env_script: remoteEnv.trim() || null,
      remote_workdir: remoteWorkdir.trim() || "~",
      scheduler,
    };
    const next = profiles.some((x) => x.id === id)
      ? profiles.map((x) => (x.id === id ? entry : x))
      : [...profiles, entry];
    try {
      await saveSshProfiles(next);
      setProfiles(next);
      setSelectedProfileId(id);
      setProbeFailed(false);
      setProbeMsg(`已保存节点「${entry.label}」（仅非敏感元数据，不含密码或私钥内容）`);
    } catch (err) {
      setFormError(String(err));
    }
  };

  const handleDeleteProfile = async (id: string) => {
    const next = profiles.filter((x) => x.id !== id);
    try {
      await saveSshProfiles(next);
      setProfiles(next);
      if (selectedProfileId === id) setSelectedProfileId("");
    } catch (err) {
      setFormError(String(err));
    }
  };

  const apply = () => {
    setFormError(null);
    if (mode === "Local") {
      onChangeTarget({ type: "Local" });
    } else if (mode === "Wsl2") {
      if (!distro.trim()) {
        setFormError(
          lang === "zh"
            ? "请填写或从探测结果中选择一个 WSL2 发行版名称。"
            : "Specify or pick a detected WSL2 distro."
        );
        return;
      }
      onChangeTarget({
        type: "Wsl2",
        distro: distro.trim(),
        gromacs_root: gromacsRoot.trim(),
        env_script: wslEnv.trim() || null,
      });
    } else {
      if (!host.trim() || !username.trim()) {
        setFormError(
          lang === "zh"
            ? "SSH 主机与用户名不能为空（拒绝假默认值静默连接）。"
            : "SSH host and username are required."
        );
        return;
      }
      onChangeTarget({
        type: "LinuxSsh",
        id: selectedProfileId || `${username.trim()}@${host.trim()}`,
        label: label.trim() || `${username.trim()}@${host.trim()}`,
        host: host.trim(),
        port,
        username: username.trim(),
        identity_file: identityFile.trim() || null,
        remote_env_script: remoteEnv.trim() || null,
        remote_workdir: remoteWorkdir.trim(),
        scheduler,
      });
    }
    onClose();
  };

  const sshParams = {
    host: host.trim(),
    port,
    username: username.trim(),
    identityFile: identityFile.trim() || null,
  };

  const canQuerySsh = Boolean(host.trim() && username.trim() && !probing);

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
      <div
        className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl overflow-hidden"
        style={{
          backgroundColor: "var(--bg-panel)",
          border: "1px solid var(--border-strong)",
          boxShadow: "var(--shadow-md)",
          color: "var(--text-primary)",
        }}
      >
        <div
          className="flex items-center justify-between px-5 py-3.5 shrink-0"
          style={{
            borderBottom: "1px solid var(--border-subtle)",
            backgroundColor: "var(--bg-subtle)",
          }}
        >
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Server className="w-4 h-4" style={{ color: "var(--accent)" }} />
            <span>
              {lang === "zh"
                ? "计算通道配置 (Local / WSL2 / 多节点 SSH & HPC)"
                : "Compute Target Channel (Local / WSL2 / Multi-Node SSH & HPC)"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={runEnvProbe}
              title="重新探测本机 PATH / WSL / ~/.ssh/config"
              className="gmx-btn gmx-btn-sm"
            >
              <RefreshCw className="w-3 h-3" />
              重新探测
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded hover:bg-[var(--bg-hover)]"
              style={{ color: "var(--text-secondary)" }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4 text-xs overflow-y-auto flex-1">
          {envProbe && (
            <div
              className="rounded-lg px-3 py-2 flex flex-wrap items-center gap-3 text-[11px] font-mono"
              style={{
                backgroundColor: "var(--bg-subtle)",
                border: "1px solid var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              <span>OS: {envProbe.os}/{envProbe.arch}</span>
              <span>CPU 线程: {envProbe.cpu_threads}</span>
              <span>
                PATH gmx:{" "}
                <strong style={{ color: envProbe.detected_gmx ? "var(--ok)" : "var(--warn)" }}>
                  {envProbe.detected_gmx ?? "未检测到"}
                </strong>
              </span>
              <span>WSL: {envProbe.wsl_distros.length}</span>
              <span>SSH config: {envProbe.ssh_hosts.length}</span>
            </div>
          )}

          <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2">
            {(
              [
                { id: "Local", label: lang === "zh" ? "本机环境" : "Local Host", icon: Cpu },
                { id: "Wsl2", label: "WSL2 Linux", icon: Terminal },
                { id: "LinuxSsh", label: lang === "zh" ? "远程 Linux SSH / HPC" : "Remote SSH / HPC", icon: Server },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setMode(opt.id);
                    setFormError(null);
                  }}
                  className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border font-medium transition"
                  style={{
                    backgroundColor: active ? "var(--accent-soft)" : "var(--bg-subtle)",
                    borderColor: active ? "var(--accent)" : "var(--border-subtle)",
                    color: active ? "var(--accent)" : "var(--text-secondary)",
                  }}
                >
                  <Icon className="w-4 h-4" />
                  {opt.label}
                </button>
              );
            })}
          </div>

          {formError && (
            <div
              className="rounded-lg px-3 py-2 text-[11.5px]"
              style={{
                backgroundColor: "var(--danger-soft)",
                border: "1px solid var(--danger)",
                color: "var(--danger)",
              }}
            >
              {formError}
            </div>
          )}

          {mode === "Wsl2" && (
            <div
              className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3 rounded-xl p-4"
              style={{
                backgroundColor: "var(--bg-subtle)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <label className="space-y-1">
                <span className="gmx-label">WSL Distro</span>
                <input
                  value={distro}
                  list="detected-wsl-list"
                  onChange={(e) => setDistro(e.target.value)}
                  placeholder="运行 wsl -l -q 探测结果"
                  className="gmx-input font-mono"
                />
                <datalist id="detected-wsl-list">
                  {(envProbe?.wsl_distros ?? []).map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </label>
              <label className="space-y-1">
                <span className="gmx-label">GROMACS Root (可选)</span>
                <input
                  value={gromacsRoot}
                  onChange={(e) => setGromacsRoot(e.target.value)}
                  placeholder="例如 /usr/local/gromacs"
                  className="gmx-input font-mono"
                />
              </label>
              <label className="col-span-full space-y-1">
                <span className="gmx-label">GMXRC 环境脚本 (可选)</span>
                <input
                  value={wslEnv}
                  onChange={(e) => setWslEnv(e.target.value)}
                  placeholder="留空则使用 PATH 或 GROMACS Root/bin"
                  className="gmx-input font-mono"
                />
              </label>
            </div>
          )}

          {mode === "LinuxSsh" && (
            <div className="space-y-3">
              {/* Multi-Node Saved Profiles Bar */}
              <div
                className="rounded-xl p-3 space-y-2"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold flex items-center gap-1.5 text-[11.5px]">
                    <ShieldCheck className="w-3.5 h-3.5" style={{ color: "var(--ok)" }} />
                    多节点 Profile（仅存非敏感元数据，绝不保存密码或私钥内容）
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProfileId("");
                        setLabel("");
                        setHost("");
                        setUsername("");
                        setIdentityFile("");
                        setRemoteEnv("");
                        setRemoteWorkdir("");
                        setScheduler("direct");
                      }}
                      className="gmx-btn gmx-btn-sm h-[25px] text-[10.5px]"
                    >
                      <Plus className="w-3 h-3" />
                      新建
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveProfile}
                      className="gmx-btn gmx-btn-sm h-[25px] text-[10.5px]"
                    >
                      保存节点
                    </button>
                  </div>
                </div>
                {profiles.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {profiles.map((p) => {
                      const active = selectedProfileId === p.id;
                      return (
                        <div
                          key={p.id}
                          className="inline-flex items-center rounded-md border text-[11px] overflow-hidden"
                          style={{
                            backgroundColor: active ? "var(--accent-soft)" : "var(--bg-panel)",
                            borderColor: active ? "var(--accent)" : "var(--border-subtle)",
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => handleLoadProfile(p.id)}
                            className="px-2 py-1 font-medium"
                            style={{ color: active ? "var(--accent)" : "var(--text-primary)" }}
                          >
                            {p.label} ({p.scheduler})
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProfile(p.id)}
                            title="删除节点"
                            className="px-1.5 py-1 hover:bg-[var(--danger-soft)]"
                            style={{ color: "var(--text-muted)" }}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    暂无已保存节点，填写下方字段后点击「保存节点」即可复用。
                  </div>
                )}
              </div>

              {/* Connection Form */}
              <div
                className="space-y-3 rounded-xl p-4"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div className="grid grid-cols-[repeat(auto-fit,minmax(165px,1fr))] gap-3">
                  <label className="space-y-1">
                    <span className="gmx-label">节点备注名 (Label)</span>
                    <input
                      value={label}
                      onChange={(e) => setLabel(e.target.value)}
                      placeholder="例如 校内 Slurm GPU"
                      className="gmx-input"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="gmx-label">Host / ~/.ssh/config 别名</span>
                    <input
                      value={host}
                      list="detected-ssh-list"
                      onChange={(e) => setHost(e.target.value)}
                      placeholder="主机名或 SSH config 别名"
                      className="gmx-input font-mono"
                    />
                    <datalist id="detected-ssh-list">
                      {(envProbe?.ssh_hosts ?? []).map((h) => (
                        <option key={h} value={h} />
                      ))}
                    </datalist>
                  </label>
                  <label className="space-y-1">
                    <span className="gmx-label">Port</span>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={port}
                      onChange={(e) => setPort(Number(e.target.value))}
                      className="gmx-input font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="gmx-label">Username</span>
                    <input
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="远端用户名"
                      className="gmx-input font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="gmx-label">调度器 (Scheduler)</span>
                    <select
                      value={scheduler}
                      onChange={(e) => setScheduler(e.target.value as SchedulerKind)}
                      className="gmx-select font-mono"
                    >
                      <option value="direct">direct (直连)</option>
                      <option value="slurm">slurm (sbatch/squeue/scancel)</option>
                      <option value="sge">sge (qsub/qstat/qdel)</option>
                      <option value="pbs">pbs (qsub/qstat/qdel)</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="gmx-label">SSH Key 路径 (可选)</span>
                    <input
                      value={identityFile}
                      onChange={(e) => setIdentityFile(e.target.value)}
                      placeholder="留空使用 ssh-agent"
                      className="gmx-input font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="gmx-label">Remote GMXRC (可选)</span>
                    <input
                      value={remoteEnv}
                      onChange={(e) => setRemoteEnv(e.target.value)}
                      placeholder="远端 GMXRC 路径"
                      className="gmx-input font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="gmx-label">Remote Workdir</span>
                    <input
                      value={remoteWorkdir}
                      onChange={(e) => setRemoteWorkdir(e.target.value)}
                      placeholder="~/gromacs_runs"
                      className="gmx-input font-mono"
                    />
                  </label>
                </div>

                <div className="text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                  安全基线：强制 <code>BatchMode=yes</code> + <code>StrictHostKeyChecking=yes</code> + POSIX 单引号转义；停止直连作业终止本地 ssh 代理后请核查远端脱离进程，队列作业调用真实 <code>scancel/qdel</code>。
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={!canQuerySsh}
                    onClick={async () => {
                      setProbing(true);
                      setProbeFailed(false);
                      setProbeMsg(null);
                      try {
                        const res = await testSshConnection({
                          ...sshParams,
                          remoteEnvScript: remoteEnv.trim() || null,
                          remoteWorkdir: remoteWorkdir.trim(),
                        });
                        setProbeMsg(res);
                      } catch (err) {
                        setProbeFailed(true);
                        setProbeMsg(String(err));
                      } finally {
                        setProbing(false);
                      }
                    }}
                    className="gmx-btn gmx-btn-sm"
                  >
                    {probing ? "探测中..." : "测试 SSH 连通性"}
                  </button>
                  <button
                    type="button"
                    disabled={!canQuerySsh}
                    onClick={async () => {
                      setProbing(true);
                      setClusterReport(null);
                      setProbeFailed(false);
                      try {
                        const report = await probeRemoteCluster({
                          ...sshParams,
                          remoteEnvScript: remoteEnv.trim() || null,
                        });
                        setClusterReport(report.trim());
                        const m = report.match(/^SCHEDULER=(slurm|sge|pbs|none)/m);
                        if (m) {
                          setScheduler(m[1] === "none" ? "direct" : (m[1] as SchedulerKind));
                        }
                      } catch (err) {
                        setProbeFailed(true);
                        setProbeMsg(String(err));
                      } finally {
                        setProbing(false);
                      }
                    }}
                    className="gmx-btn gmx-btn-sm"
                  >
                    探测远端集群 (Slurm/SGE/PBS)
                  </button>
                  <button
                    type="button"
                    disabled={!canQuerySsh || !remoteWorkdir.trim()}
                    onClick={async () => {
                      setProbing(true);
                      try {
                        const files = await listRemoteDir({
                          ...sshParams,
                          remoteDir: remoteWorkdir.trim(),
                        });
                        setRemoteFiles(
                          files.filter((f) =>
                            ALLOWED_PULL_EXTS.some((ext) => f.toLowerCase().endsWith(ext))
                          )
                        );
                        setProbeFailed(false);
                        setProbeMsg(`远端目录返回 ${files.length} 个文件（仅展示白名单扩展名）`);
                      } catch (err) {
                        setProbeFailed(true);
                        setProbeMsg(String(err));
                      } finally {
                        setProbing(false);
                      }
                    }}
                    className="gmx-btn gmx-btn-sm"
                  >
                    <FolderSearch className="w-3 h-3" />
                    列出远端产物
                  </button>
                </div>

                {probeMsg && (
                  <div
                    className="flex items-center gap-1.5 text-[11px]"
                    style={{ color: probeFailed ? "var(--danger)" : "var(--ok)" }}
                  >
                    {!probeFailed && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                    <span className="break-all">{probeMsg}</span>
                  </div>
                )}

                {clusterReport && (
                  <pre
                    className="rounded-lg p-2.5 font-mono text-[11px] overflow-x-auto"
                    style={{
                      backgroundColor: "var(--bg-code)",
                      border: "1px solid var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  >
                    {clusterReport}
                  </pre>
                )}

                {/* Remote Artifact Pull */}
                {remoteFiles.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-[11px] font-semibold" style={{ color: "var(--text-secondary)" }}>
                      远端白名单产物（安全 <code>scp</code> 拉回至本地工作区，覆盖前写 <code>.bak</code>）
                    </div>
                    <div className="max-h-36 overflow-y-auto space-y-1">
                      {remoteFiles.map((fname) => (
                        <div
                          key={fname}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg"
                          style={{
                            backgroundColor: "var(--bg-panel)",
                            border: "1px solid var(--border-subtle)",
                          }}
                        >
                          <span className="font-mono text-[11px] truncate">{fname}</span>
                          <button
                            type="button"
                            disabled={pullingFile === fname}
                            onClick={async () => {
                              setPullingFile(fname);
                              try {
                                const remoteFull = `${remoteWorkdir.trim().replace(/\/+$/, "")}/${fname}`;
                                const msg = await pullRemoteArtifact({
                                  ...sshParams,
                                  remoteFile: remoteFull,
                                  localWorkDir: workDir,
                                  localFilename: fname,
                                });
                                setProbeFailed(false);
                                setProbeMsg(msg);
                                onLog?.("system", msg);
                                onRefreshWorkspace?.();
                                if (fname.toLowerCase().endsWith(".xvg")) onOpenXvg?.(fname);
                                if (fname.toLowerCase().endsWith(".gro") || fname.toLowerCase().endsWith(".pdb")) {
                                  onOpenStructure3D?.(fname);
                                }
                              } catch (err) {
                                setProbeFailed(true);
                                setProbeMsg(String(err));
                              } finally {
                                setPullingFile(null);
                              }
                            }}
                            className="gmx-btn gmx-btn-sm h-[24px] text-[10.5px] shrink-0"
                          >
                            <Download className="w-3 h-3" />
                            {pullingFile === fname ? "拉取中..." : "拉回本地"}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Scheduler Job Status & Cancel */}
                {scheduler !== "direct" && (
                  <div
                    className="rounded-lg p-3 space-y-2"
                    style={{
                      backgroundColor: "var(--bg-panel)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <div className="text-[11px] font-semibold">
                      队列作业控制 ({scheduler})
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={hpcJobId}
                        onChange={(e) => setHpcJobId(e.target.value)}
                        placeholder="输入数字 Job ID"
                        className="gmx-input h-[28px] w-40 font-mono text-[11px]"
                      />
                      <button
                        type="button"
                        disabled={!canQuerySsh || !hpcJobId.trim()}
                        onClick={async () => {
                          try {
                            const out = await schedulerStatus({
                              ...sshParams,
                              scheduler,
                              jobId: hpcJobId.trim(),
                            });
                            setSchedulerMsg(out.trim() || "队列无返回内容");
                          } catch (err) {
                            setSchedulerMsg(String(err));
                          }
                        }}
                        className="gmx-btn gmx-btn-sm"
                      >
                        查询状态 ({scheduler === "slurm" ? "squeue" : "qstat"})
                      </button>
                      <button
                        type="button"
                        disabled={!canQuerySsh || !hpcJobId.trim()}
                        onClick={async () => {
                          try {
                            const out = await schedulerCancel({
                              ...sshParams,
                              scheduler,
                              jobId: hpcJobId.trim(),
                            });
                            setSchedulerMsg(out.trim() || "已发送取消指令");
                          } catch (err) {
                            setSchedulerMsg(String(err));
                          }
                        }}
                        className="gmx-btn gmx-btn-sm"
                        style={{ color: "var(--danger)", borderColor: "var(--danger)" }}
                      >
                        取消作业 ({scheduler === "slurm" ? "scancel" : "qdel"})
                      </button>
                    </div>
                    {schedulerMsg && (
                      <pre
                        className="font-mono text-[10.5px] p-2 rounded overflow-x-auto"
                        style={{ backgroundColor: "var(--bg-code)" }}
                      >
                        {schedulerMsg}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div
          className="flex items-center justify-end gap-2 px-5 py-3 shrink-0"
          style={{
            borderTop: "1px solid var(--border-subtle)",
            backgroundColor: "var(--bg-subtle)",
          }}
        >
          <button type="button" onClick={onClose} className="gmx-btn">
            {lang === "zh" ? "取消" : "Cancel"}
          </button>
          <button type="button" onClick={apply} className="gmx-btn gmx-btn-primary">
            {lang === "zh" ? "应用计算通道" : "Apply Target"}
          </button>
        </div>
      </div>
    </div>
  );
};

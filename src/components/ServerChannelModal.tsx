import React, { useEffect, useState } from "react";
import { CheckCircle2, Cpu, RefreshCw, Server, Terminal, X } from "lucide-react";
import type { ExecutionTarget, Language } from "../types/gromacs";
import { probeEnvironment, testSshConnection, type EnvironmentProbe } from "../services/tauriBridge";

interface ServerChannelModalProps {
  open: boolean;
  lang: Language;
  target: ExecutionTarget;
  onChangeTarget: (t: ExecutionTarget) => void;
  onClose: () => void;
}

export const ServerChannelModal: React.FC<ServerChannelModalProps> = ({
  open,
  lang,
  target,
  onChangeTarget,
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

  const [envProbe, setEnvProbe] = useState<EnvironmentProbe | null>(null);
  const [probeMsg, setProbeMsg] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);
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
    }
  }, [open]);

  if (!open) return null;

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
        host: host.trim(),
        port,
        username: username.trim(),
        identity_file: identityFile.trim() || null,
        remote_env_script: remoteEnv.trim() || null,
        remote_workdir: remoteWorkdir.trim(),
      });
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
      <div
        className="w-full max-w-2xl rounded-2xl overflow-hidden"
        style={{
          backgroundColor: "var(--bg-panel)",
          border: "1px solid var(--border-strong)",
          boxShadow: "var(--shadow-md)",
          color: "var(--text-primary)",
        }}
      >
        <div
          className="flex items-center justify-between px-5 py-3.5"
          style={{
            borderBottom: "1px solid var(--border-subtle)",
            backgroundColor: "var(--bg-subtle)",
          }}
        >
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Server className="w-4 h-4" style={{ color: "var(--accent)" }} />
            <span>
              {lang === "zh"
                ? "计算通道配置 (Local / WSL2 / Linux SSH)"
                : "Compute Target Channel (Local / WSL2 / Linux SSH)"}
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

        <div className="p-5 space-y-4 text-xs">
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
                { id: "LinuxSsh", label: lang === "zh" ? "远程 Linux SSH" : "Remote Linux SSH", icon: Server },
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
            <div
              className="space-y-3 rounded-xl p-4"
              style={{
                backgroundColor: "var(--bg-subtle)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3">
                <label className="space-y-1">
                  <span className="gmx-label">Host / ~/.ssh/config 别名</span>
                  <input
                    value={host}
                    list="detected-ssh-list"
                    onChange={(e) => setHost(e.target.value)}
                    placeholder="填写主机名或从 SSH config 选择"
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
                  <span className="gmx-label">SSH Key Path (可选)</span>
                  <input
                    value={identityFile}
                    onChange={(e) => setIdentityFile(e.target.value)}
                    placeholder="留空则使用默认 ssh agent"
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

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={probing || !host.trim() || !username.trim()}
                  onClick={async () => {
                    setProbing(true);
                    setProbeFailed(false);
                    setProbeMsg(null);
                    try {
                      const res = await testSshConnection({
                        host: host.trim(),
                        port,
                        username: username.trim(),
                        identityFile: identityFile.trim() || null,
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
                  {probing
                    ? lang === "zh"
                      ? "正在测试连接..."
                      : "Testing..."
                    : lang === "zh"
                    ? "测试 SSH 连通性"
                    : "Test SSH Connection"}
                </button>
                {probeMsg && (
                  <span
                    className="flex items-center gap-1 text-[11px]"
                    style={{ color: probeFailed ? "var(--danger)" : "var(--ok)" }}
                  >
                    {!probeFailed && <CheckCircle2 className="w-3.5 h-3.5" />}
                    {probeMsg}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        <div
          className="flex items-center justify-end gap-2 px-5 py-3"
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

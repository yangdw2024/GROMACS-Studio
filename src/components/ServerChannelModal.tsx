import React, { useState } from "react";
import { CheckCircle2, Cpu, Server, Terminal, X } from "lucide-react";
import type { ExecutionTarget, Language } from "../types/gromacs";
import { testSshConnection } from "../services/tauriBridge";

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
  const [distro, setDistro] = useState(
    target.type === "Wsl2" ? target.distro : "Ubuntu"
  );
  const [gromacsRoot, setGromacsRoot] = useState(
    target.type === "Wsl2" ? target.gromacs_root : "/usr/local/gromacs"
  );
  const [wslEnv, setWslEnv] = useState(
    target.type === "Wsl2" ? target.env_script ?? "" : ""
  );

  const [host, setHost] = useState(
    target.type === "LinuxSsh" ? target.host : "hpc.university.edu"
  );
  const [port, setPort] = useState(
    target.type === "LinuxSsh" ? target.port : 22
  );
  const [username, setUsername] = useState(
    target.type === "LinuxSsh" ? target.username : "researcher"
  );
  const [identityFile, setIdentityFile] = useState(
    target.type === "LinuxSsh" ? target.identity_file ?? "" : "~/.ssh/id_ed25519"
  );
  const [remoteEnv, setRemoteEnv] = useState(
    target.type === "LinuxSsh"
      ? target.remote_env_script ?? ""
      : "/opt/gromacs/2024.3/bin/GMXRC"
  );
  const [remoteWorkdir, setRemoteWorkdir] = useState(
    target.type === "LinuxSsh" ? target.remote_workdir : "~/gromacs_runs/project1"
  );
  const [probeMsg, setProbeMsg] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);
  const [probeFailed, setProbeFailed] = useState(false);

  if (!open) return null;

  const apply = () => {
    if (mode === "Local") {
      onChangeTarget({ type: "Local" });
    } else if (mode === "Wsl2") {
      onChangeTarget({
        type: "Wsl2",
        distro,
        gromacs_root: gromacsRoot,
        env_script: wslEnv.trim() || null,
      });
    } else {
      onChangeTarget({
        type: "LinuxSsh",
        host,
        port,
        username,
        identity_file: identityFile.trim() || null,
        remote_env_script: remoteEnv.trim() || null,
        remote_workdir: remoteWorkdir,
      });
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Server className="w-4 h-4 text-sky-400" />
            <span>
              {lang === "zh"
                ? "计算通道配置 (Local / WSL2 / Linux SSH HPC)"
                : "Compute Target Channel (Local / WSL2 / Linux SSH HPC)"}
            </span>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: "Local", label: lang === "zh" ? "本机 Windows" : "Local Host", icon: Cpu },
                { id: "Wsl2", label: "WSL2 Linux", icon: Terminal },
                { id: "LinuxSsh", label: lang === "zh" ? "远程 Linux / HPC" : "Remote Linux SSH", icon: Server },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.id}
                  onClick={() => setMode(opt.id)}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border font-medium transition ${
                    mode === opt.id
                      ? "bg-sky-500/15 border-sky-500 text-sky-300"
                      : "bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-700"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {opt.label}
                </button>
              );
            })}
          </div>

          {mode === "Wsl2" && (
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <label className="space-y-1">
                <span className="text-slate-400">WSL Distro</span>
                <input
                  value={distro}
                  onChange={(e) => setDistro(e.target.value)}
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">GROMACS Root</span>
                <input
                  value={gromacsRoot}
                  onChange={(e) => setGromacsRoot(e.target.value)}
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100 font-mono"
                />
              </label>
              <label className="col-span-2 space-y-1">
                <span className="text-slate-400">GMXRC Env Script (Optional)</span>
                <input
                  value={wslEnv}
                  onChange={(e) => setWslEnv(e.target.value)}
                  placeholder="/usr/local/gromacs/bin/GMXRC"
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100 font-mono"
                />
              </label>
            </div>
          )}

          {mode === "LinuxSsh" && (
            <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <div className="grid grid-cols-3 gap-3">
                <label className="col-span-2 space-y-1">
                  <span className="text-slate-400">Host / IP</span>
                  <input
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">Port</span>
                  <input
                    type="number"
                    value={port}
                    onChange={(e) => setPort(Number(e.target.value))}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100 font-mono"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-400">Username</span>
                  <input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">SSH Key Path</span>
                  <input
                    value={identityFile}
                    onChange={(e) => setIdentityFile(e.target.value)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100 font-mono"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-400">Remote GMXRC / Env Script</span>
                  <input
                    value={remoteEnv}
                    onChange={(e) => setRemoteEnv(e.target.value)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">Remote Workdir</span>
                  <input
                    value={remoteWorkdir}
                    onChange={(e) => setRemoteWorkdir(e.target.value)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100 font-mono"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  disabled={probing}
                  onClick={async () => {
                    setProbing(true);
                     setProbeFailed(false);
                    setProbeMsg(null);
                    try {
                      const res = await testSshConnection({
                        host,
                        port,
                        username,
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
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 font-medium"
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
                   <span className={`flex items-center gap-1 text-[11px] ${probeFailed ? "text-rose-300" : "text-emerald-300"}`}>
                     {!probeFailed && <CheckCircle2 className="w-3.5 h-3.5" />}
                    {probeMsg}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-800">
          <button
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg text-xs border border-slate-700 text-slate-300 hover:bg-slate-800"
          >
            {lang === "zh" ? "取消" : "Cancel"}
          </button>
          <button
            onClick={apply}
            className="px-4 py-1.5 rounded-lg text-xs font-medium bg-sky-500 text-slate-950 hover:bg-sky-400"
          >
            {lang === "zh" ? "应用计算通道" : "Apply Target"}
          </button>
        </div>
      </div>
    </div>
  );
};

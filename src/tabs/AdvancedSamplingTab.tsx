import React, { useState } from "react";
import { Flame, Sliders } from "lucide-react";
import type { Language } from "../types/gromacs";
import { buildMdpFile } from "../services/tauriBridge";

interface AdvancedSamplingTabProps {
  lang: Language;
  onLog: (stream: "stdout" | "stderr" | "system", text: string) => void;
}

export const AdvancedSamplingTab: React.FC<AdvancedSamplingTabProps> = ({ lang, onLog }) => {
  const [kind, setKind] = useState("npt");
  const [tempK, setTempK] = useState(300);
  const [nsteps, setNsteps] = useState(50000);
  const [dt, setDt] = useState(0.002);
  const [tauT, setTauT] = useState(0.1);
  const [annealTemps, setAnnealTemps] = useState("300 450 300");
  const [annealTimes, setAnnealTimes] = useState("0 500 1000");
  const [preview, setPreview] = useState("");

  const generate = async (targetKind: string) => {
    setKind(targetKind);
    const content = await buildMdpFile({
      kind: targetKind,
      tempK,
      nsteps,
      dt,
      tauT,
      annealTemps,
      annealTimes,
    });
    setPreview(content);
    onLog("system", `已生成模板: ${targetKind}`);
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="gmx-section space-y-3">
        <div
          className="font-semibold flex items-center gap-2"
          style={{ color: "var(--text-primary)" }}
        >
          <Sliders className="w-4 h-4 shrink-0" style={{ color: "var(--accent)" }} />
          <span>
            {lang === "zh"
              ? "MDP 参数生成器 & PLUMED 增强采样 (MetaD / ABF)"
              : "MDP Generator & PLUMED Enhanced Sampling"}
          </span>
        </div>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(145px,1fr))] gap-2.5">
          <label className="space-y-1">
            <span className="gmx-label">Temperature (K)</span>
            <input
              type="number"
              value={tempK}
              onChange={(e) => setTempK(Number(e.target.value))}
              className="gmx-input font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="gmx-label">nsteps</span>
            <input
              type="number"
              value={nsteps}
              onChange={(e) => setNsteps(Number(e.target.value))}
              className="gmx-input font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="gmx-label">dt (ps)</span>
            <input
              type="number"
              step={0.001}
              value={dt}
              onChange={(e) => setDt(Number(e.target.value))}
              className="gmx-input font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="gmx-label">tau_t (ps)</span>
            <input
              type="number"
              step={0.05}
              value={tauT}
              onChange={(e) => setTauT(Number(e.target.value))}
              className="gmx-input font-mono"
            />
          </label>
        </div>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2.5">
          <label className="space-y-1">
            <span className="gmx-label">Annealing Temps (K)</span>
            <input
              value={annealTemps}
              onChange={(e) => setAnnealTemps(e.target.value)}
              className="gmx-input font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="gmx-label">Annealing Times (ps)</span>
            <input
              value={annealTimes}
              onChange={(e) => setAnnealTimes(e.target.value)}
              className="gmx-input font-mono"
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          {[
            { id: "em", label: "em.mdp" },
            { id: "nvt", label: "nvt.mdp" },
            { id: "npt", label: "npt.mdp" },
            { id: "md", label: "md.mdp" },
            { id: "anneal", label: "anneal.mdp" },
            { id: "plumed_metad", label: "PLUMED MetaD" },
            { id: "plumed_abf", label: "PLUMED ABF" },
          ].map((btn) => {
            const active = kind === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => generate(btn.id)}
                className="gmx-btn gmx-btn-sm font-mono whitespace-nowrap"
                style={
                  active
                    ? {
                        backgroundColor: "var(--accent-soft)",
                        borderColor: "var(--accent)",
                        color: "var(--accent)",
                      }
                    : undefined
                }
              >
                <Flame className="w-3 h-3" style={{ color: "var(--warn)" }} />
                {btn.label}
              </button>
            );
          })}
        </div>
      </div>

      {preview && (
        <pre
          className="rounded-xl p-4 font-mono text-[11px] overflow-x-auto max-h-72"
          style={{
            backgroundColor: "var(--bg-code)",
            border: "1px solid var(--border-subtle)",
            color: "var(--text-primary)",
          }}
        >
          {preview}
        </pre>
      )}
    </div>
  );
};

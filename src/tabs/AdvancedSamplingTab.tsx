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
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
        <div className="font-semibold text-slate-200 flex items-center gap-2">
          <Sliders className="w-4 h-4 text-sky-400" />
          <span>
            {lang === "zh"
              ? "MDP 参数生成器 & PLUMED 增强采样 (MetaD / ABF)"
              : "MDP Generator & PLUMED Enhanced Sampling"}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <label className="space-y-1">
            <span className="text-slate-400">Temperature (K)</span>
            <input
              type="number"
              value={tempK}
              onChange={(e) => setTempK(Number(e.target.value))}
              className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">nsteps</span>
            <input
              type="number"
              value={nsteps}
              onChange={(e) => setNsteps(Number(e.target.value))}
              className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">dt (ps)</span>
            <input
              type="number"
              step={0.001}
              value={dt}
              onChange={(e) => setDt(Number(e.target.value))}
              className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">tau_t (ps)</span>
            <input
              type="number"
              step={0.05}
              value={tauT}
              onChange={(e) => setTauT(Number(e.target.value))}
              className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="space-y-1">
            <span className="text-slate-400">Annealing Temps (K)</span>
            <input
              value={annealTemps}
              onChange={(e) => setAnnealTemps(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">Annealing Times (ps)</span>
            <input
              value={annealTimes}
              onChange={(e) => setAnnealTimes(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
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
          ].map((btn) => (
            <button
              key={btn.id}
              onClick={() => generate(btn.id)}
              className={`px-3 py-1.5 rounded-lg border font-mono text-[11px] flex items-center gap-1 ${
                kind === btn.id
                  ? "bg-sky-500/20 border-sky-500 text-sky-200"
                  : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700"
              }`}
            >
              <Flame className="w-3 h-3 text-amber-400" />
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      {preview && (
        <pre className="rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-[11px] text-emerald-200 overflow-x-auto max-h-72">
          {preview}
        </pre>
      )}
    </div>
  );
};

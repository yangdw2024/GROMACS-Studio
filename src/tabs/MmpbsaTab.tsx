import React, { useState } from "react";
import { Calculator, FileCode2 } from "lucide-react";
import type { Language, MmpbsaConfig } from "../types/gromacs";
import { buildMmpbsaIn, convertMmpbsaFrames } from "../services/tauriBridge";

interface MmpbsaTabProps {
  lang: Language;
  onLog: (stream: "stdout" | "stderr" | "system", text: string) => void;
}

export const MmpbsaTab: React.FC<MmpbsaTabProps> = ({ lang, onLog }) => {
  const [startPs, setStartPs] = useState(1000);
  const [endPs, setEndPs] = useState(5000);
  const [dtPs, setDtPs] = useState(10);
  const [cfg, setCfg] = useState<MmpbsaConfig>({
    startframe: 101,
    endframe: 501,
    interval: 1,
    enable_gb: true,
    igb: 5,
    saltcon: 0.15,
    enable_pb: false,
    istrng: 0.15,
    enable_decomp: false,
    enable_ie: false,
  });
  const [mmpbsaIn, setMmpbsaIn] = useState("");

  const convertFrames = async () => {
    try {
      const [s, e] = await convertMmpbsaFrames(startPs, endPs, dtPs);
      setCfg((prev) => ({ ...prev, startframe: s, endframe: e }));
      onLog("system", `ps -> 1-based 帧索引换算完成: [${s}, ${e}]`);
    } catch (err) {
      onLog("stderr", String(err));
    }
  };

  const generateIn = async () => {
    const txt = await buildMmpbsaIn(cfg);
    setMmpbsaIn(txt);
    onLog("system", "已生成 gmx_MMPBSA 输入文件 mmpbsa.in");
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
        <div className="font-semibold text-slate-200 flex items-center gap-2">
          <Calculator className="w-4 h-4 text-sky-400" />
          <span>
            {lang === "zh"
              ? "gmx_MMPBSA 结合自由能 (ps -> 1-based 帧索引自动换算)"
              : "gmx_MMPBSA Free Energy (ps -> 1-based Frames)"}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <label className="space-y-1">
            <span className="text-slate-400">Start (ps)</span>
            <input
              type="number"
              value={startPs}
              onChange={(e) => setStartPs(Number(e.target.value))}
              className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">End (ps)</span>
            <input
              type="number"
              value={endPs}
              onChange={(e) => setEndPs(Number(e.target.value))}
              className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">traj dt (ps)</span>
            <input
              type="number"
              value={dtPs}
              onChange={(e) => setDtPs(Number(e.target.value))}
              className="w-full rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-1 text-slate-300">
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={cfg.enable_gb}
              onChange={(e) => setCfg({ ...cfg, enable_gb: e.target.checked })}
              className="accent-sky-500"
            />
            GB (igb={cfg.igb})
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={cfg.enable_pb}
              onChange={(e) => setCfg({ ...cfg, enable_pb: e.target.checked })}
              className="accent-sky-500"
            />
            PB
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={cfg.enable_ie}
              onChange={(e) => setCfg({ ...cfg, enable_ie: e.target.checked })}
              className="accent-sky-500"
            />
            IE Entropy
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={cfg.enable_decomp}
              onChange={(e) => setCfg({ ...cfg, enable_decomp: e.target.checked })}
              className="accent-sky-500"
            />
            Residue Decomp
          </label>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={convertFrames}
            className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
          >
            {lang === "zh" ? "换算帧范围" : "Convert ps -> Frames"} ({cfg.startframe}~{cfg.endframe})
          </button>
          <button
            onClick={generateIn}
            className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold flex items-center gap-1.5"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            {lang === "zh" ? "生成 mmpbsa.in" : "Generate mmpbsa.in"}
          </button>
        </div>
      </div>

      {mmpbsaIn && (
        <pre className="rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-[11px] text-sky-200 overflow-x-auto">
          {mmpbsaIn}
        </pre>
      )}
    </div>
  );
};

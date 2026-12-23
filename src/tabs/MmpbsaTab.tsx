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
      <div className="gmx-section space-y-3">
        <div
          className="font-semibold flex items-center gap-2"
          style={{ color: "var(--text-primary)" }}
        >
          <Calculator className="w-4 h-4 shrink-0" style={{ color: "var(--accent)" }} />
          <span>
            {lang === "zh"
              ? "gmx_MMPBSA 结合自由能 (ps -> 1-based 帧索引自动换算)"
              : "gmx_MMPBSA Free Energy (ps -> 1-based Frames)"}
          </span>
        </div>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(145px,1fr))] gap-2.5">
          <label className="space-y-1">
            <span className="gmx-label">Start (ps)</span>
            <input
              type="number"
              value={startPs}
              onChange={(e) => setStartPs(Number(e.target.value))}
              className="gmx-input font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="gmx-label">End (ps)</span>
            <input
              type="number"
              value={endPs}
              onChange={(e) => setEndPs(Number(e.target.value))}
              className="gmx-input font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="gmx-label">traj dt (ps)</span>
            <input
              type="number"
              value={dtPs}
              onChange={(e) => setDtPs(Number(e.target.value))}
              className="gmx-input font-mono"
            />
          </label>
        </div>

        <div
          className="flex flex-wrap items-center gap-4 pt-1"
          style={{ color: "var(--text-secondary)" }}
        >
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.enable_gb}
              onChange={(e) => setCfg({ ...cfg, enable_gb: e.target.checked })}
            />
            GB (igb={cfg.igb})
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.enable_pb}
              onChange={(e) => setCfg({ ...cfg, enable_pb: e.target.checked })}
            />
            PB
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.enable_ie}
              onChange={(e) => setCfg({ ...cfg, enable_ie: e.target.checked })}
            />
            IE Entropy
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.enable_decomp}
              onChange={(e) => setCfg({ ...cfg, enable_decomp: e.target.checked })}
            />
            Residue Decomp
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={convertFrames} className="gmx-btn">
            {lang === "zh" ? "换算帧范围" : "Convert ps -> Frames"} ({cfg.startframe}~{cfg.endframe})
          </button>
          <button type="button" onClick={generateIn} className="gmx-btn gmx-btn-primary">
            <FileCode2 className="w-3.5 h-3.5" />
            {lang === "zh" ? "生成 mmpbsa.in" : "Generate mmpbsa.in"}
          </button>
        </div>
      </div>

      {mmpbsaIn && (
        <pre
          className="rounded-xl p-4 font-mono text-[11px] overflow-x-auto"
          style={{
            backgroundColor: "var(--bg-code)",
            border: "1px solid var(--border-subtle)",
            color: "var(--text-primary)",
          }}
        >
          {mmpbsaIn}
        </pre>
      )}
    </div>
  );
};

import React, { useState } from "react";
import { AlertTriangle, ShieldAlert, X } from "lucide-react";
import type { Language } from "../types/gromacs";

interface MaxwarnAuditModalProps {
  open: boolean;
  lang: Language;
  requestedMaxwarn: number;
  rawWarnings: string;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}

export const MaxwarnAuditModal: React.FC<MaxwarnAuditModalProps> = ({
  open,
  lang,
  requestedMaxwarn,
  rawWarnings,
  onClose,
  onConfirm,
}) => {
  const [reason, setReason] = useState("");
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl rounded-2xl border border-amber-500/40 bg-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-amber-500/10">
          <div className="flex items-center gap-2.5 text-amber-300 font-semibold text-sm">
            <ShieldAlert className="w-5 h-5" />
            <span>
              {lang === "zh"
                ? `科研安全审计：确认放行 -maxwarn ${requestedMaxwarn}`
                : `Scientific Safety Audit: Confirm -maxwarn ${requestedMaxwarn}`}
            </span>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs text-slate-300">
          <div className="flex items-start gap-2 rounded-lg bg-slate-950/70 border border-slate-800 p-3">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              {lang === "zh"
                ? "GROMACS Studio 默认严格执行 -maxwarn 0。跳过 grompp 警告可能掩盖力场参数、电荷净值或物理模型问题。若确需放行，必须填写科研理由，系统将自动记录至 simulation_manifest.json 审计清单。"
                : "GROMACS Studio enforces -maxwarn 0 by default. Overriding grompp warnings can mask force-field or net-charge errors. Provide a scientific justification to log into simulation_manifest.json."}
            </p>
          </div>

          {rawWarnings && (
            <div>
              <div className="text-[11px] font-medium text-slate-400 mb-1">
                {lang === "zh" ? "grompp 警告原文" : "Raw grompp Warnings"}
              </div>
              <pre className="max-h-32 overflow-auto rounded-lg bg-slate-950 border border-slate-800 p-2.5 font-mono text-[11px] text-amber-200 whitespace-pre-wrap">
                {rawWarnings}
              </pre>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-medium text-slate-300 mb-1.5">
              {lang === "zh" ? "放行确认理由（必填）*" : "Override Justification (Required)*"}
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                lang === "zh"
                  ? "例如：SA 蒸发中仅剩极少数非整数电荷残基，已人工核对拓扑与盒子电荷..."
                  : "e.g. Verified net charge & non-bonded cutoff for SA film step..."
              }
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-800 bg-slate-900/90">
          <button
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg text-xs border border-slate-700 text-slate-300 hover:bg-slate-800"
          >
            {lang === "zh" ? "取消" : "Cancel"}
          </button>
          <button
            disabled={reason.trim().length < 4}
            onClick={() => {
              onConfirm(reason.trim());
              setReason("");
            }}
            className="px-4 py-1.5 rounded-lg text-xs font-medium bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {lang === "zh" ? "记录至 Manifest 并放行" : "Log to Manifest & Proceed"}
          </button>
        </div>
      </div>
    </div>
  );
};

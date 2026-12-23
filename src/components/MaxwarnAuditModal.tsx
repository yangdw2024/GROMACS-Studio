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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
      <div
        className="w-full max-w-xl rounded-2xl overflow-hidden"
        style={{
          backgroundColor: "var(--bg-panel)",
          border: "1px solid var(--warn)",
          boxShadow: "var(--shadow-md)",
          color: "var(--text-primary)",
        }}
      >
        <div
          className="flex items-center justify-between px-5 py-3.5"
          style={{
            borderBottom: "1px solid var(--border-subtle)",
            backgroundColor: "var(--warn-soft)",
          }}
        >
          <div className="flex items-center gap-2.5 font-semibold text-sm" style={{ color: "var(--warn)" }}>
            <ShieldAlert className="w-5 h-5" />
            <span>
              {lang === "zh"
                ? `科研安全审计：确认放行 -maxwarn ${requestedMaxwarn}`
                : `Scientific Safety Audit: Confirm -maxwarn ${requestedMaxwarn}`}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[var(--bg-hover)]"
            style={{ color: "var(--text-secondary)" }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs" style={{ color: "var(--text-secondary)" }}>
          <div
            className="flex items-start gap-2 rounded-lg p-3"
            style={{
              backgroundColor: "var(--bg-subtle)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "var(--warn)" }} />
            <p className="leading-relaxed">
              {lang === "zh"
                ? "GROMACS Studio 默认严格执行 -maxwarn 0。跳过 grompp 警告可能掩盖力场参数、电荷净值或物理模型问题。若确需放行，必须填写科研理由，系统将自动记录至 simulation_manifest.json 审计清单。"
                : "GROMACS Studio enforces -maxwarn 0 by default. Overriding grompp warnings can mask force-field or net-charge errors. Provide a scientific justification to log into simulation_manifest.json."}
            </p>
          </div>

          {rawWarnings && (
            <div>
              <div className="text-[11px] font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                {lang === "zh" ? "grompp 警告原文" : "Raw grompp Warnings"}
              </div>
              <pre
                className="max-h-32 overflow-auto rounded-lg p-2.5 font-mono text-[11px] whitespace-pre-wrap"
                style={{
                  backgroundColor: "var(--bg-code)",
                  border: "1px solid var(--border-subtle)",
                  color: "var(--warn)",
                }}
              >
                {rawWarnings}
              </pre>
            </div>
          )}

          <div>
            <label className="gmx-label">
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
              className="w-full rounded-lg px-3 py-2 text-xs focus:outline-none"
              style={{
                backgroundColor: "var(--bg-input)",
                border: "1px solid var(--border-strong)",
                color: "var(--text-primary)",
              }}
            />
          </div>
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
          <button
            type="button"
            disabled={reason.trim().length < 4}
            onClick={() => {
              onConfirm(reason.trim());
              setReason("");
            }}
            className="gmx-btn font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              backgroundColor: "var(--warn)",
              borderColor: "var(--warn)",
              color: "#111827",
            }}
          >
            {lang === "zh" ? "记录至 Manifest 并放行" : "Log to Manifest & Proceed"}
          </button>
        </div>
      </div>
    </div>
  );
};

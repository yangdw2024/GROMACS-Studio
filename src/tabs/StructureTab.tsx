import React, { useState } from "react";
import { Boxes, CheckCircle2, FileCheck2, Play } from "lucide-react";
import type { CommandSpec, Language, ValidationResult } from "../types/gromacs";
import { validateGro, validateLog } from "../services/tauriBridge";

interface StructureTabProps {
  lang: Language;
  workDir: string;
  onExecuteCommands: (cmds: CommandSpec[]) => void;
  onLoadGroPreview: (groPath: string) => void;
  onLog: (stream: "stdout" | "stderr" | "system", text: string) => void;
}

const STRUCTURE_TOOLS = [
  { key: "pdb2gmx", label: "pdb2gmx 拓扑生成" },
  { key: "editconf", label: "editconf 盒子与平移" },
  { key: "solvate", label: "solvate 填充溶剂" },
  { key: "genion", label: "genion 添加抗衡离子" },
  { key: "insert-molecules", label: "insert-molecules 插入分子" },
  { key: "genconf", label: "genconf 阵列复制" },
  { key: "make_ndx", label: "make_ndx 交互式索引" },
  { key: "select", label: "select 动态几何选区" },
  { key: "genrestr", label: "genrestr 位置限制 posre" },
  { key: "confrms", label: "confrms 构象叠合 RMSD" },
  { key: "check", label: "gmx check 文件完整性" },
  { key: "dump", label: "gmx dump 底层结构转储" },
  { key: "packmol", label: "Packmol 混合成膜建盒" },
];

export const StructureTab: React.FC<StructureTabProps> = ({
  lang,
  workDir,
  onExecuteCommands,
  onLoadGroPreview,
  onLog,
}) => {
  const [selectedTool, setSelectedTool] = useState("editconf");
  const [groFile, setGroFile] = useState("em.gro");
  const [logFile, setLogFile] = useState("md.log");
  const [extraArgs, setExtraArgs] = useState("-c -d 1.2 -bt cubic");
  const [valResult, setValResult] = useState<ValidationResult | null>(null);

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
        <div className="font-semibold text-slate-200 flex items-center gap-2">
          <Boxes className="w-4 h-4 text-sky-400" />
          <span>
            {lang === "zh" ? "13 项结构与拓扑工具箱" : "13 Structure & Topology Tools"}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
          {STRUCTURE_TOOLS.map((t) => (
            <button
              key={t.key}
              onClick={() => setSelectedTool(t.key)}
              className={`px-2.5 py-2 rounded-lg border text-left transition ${
                selectedTool === t.key
                  ? "bg-sky-500/15 border-sky-500 text-sky-200"
                  : "bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700"
              }`}
            >
              <div className="font-mono font-semibold text-[11px]">{t.key}</div>
              <div className="text-[10px] text-slate-400 truncate">{t.label}</div>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-2">
          <input
            value={groFile}
            onChange={(e) => setGroFile(e.target.value)}
            placeholder="input.gro"
            className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
          />
          <input
            value={extraArgs}
            onChange={(e) => setExtraArgs(e.target.value)}
            placeholder="Extra CLI flags"
            className="md:col-span-2 rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono text-slate-100"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() =>
              onExecuteCommands([
                {
                  program: selectedTool === "packmol" ? "packmol" : "gmx",
                  args:
                    selectedTool === "packmol"
                      ? []
                      : [selectedTool, "-f", groFile, ...extraArgs.split(/\s+/).filter(Boolean)],
                  stdin: null,
                  description: `Structure Tool: ${selectedTool}`,
                },
              ])
            }
            className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold flex items-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5" />
            {lang === "zh" ? `运行 ${selectedTool}` : `Run ${selectedTool}`}
          </button>

          <button
            onClick={() => onLoadGroPreview(`${workDir}/${groFile}`)}
            className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
          >
            {lang === "zh" ? "刷新 3D WebGPU 视口" : "Load in 3D Viewport"}
          </button>

          <button
            onClick={async () => {
              const res = await validateGro(`${workDir}/${groFile}`);
              setValResult(res);
              onLog("system", `GRO 校验 [${res.status}]: ${res.summary}`);
            }}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 flex items-center gap-1.5"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            {lang === "zh" ? "校验 GRO 结构" : "Validate GRO"}
          </button>

          <div className="flex items-center gap-1.5 ml-auto">
            <input
              value={logFile}
              onChange={(e) => setLogFile(e.target.value)}
              className="w-28 rounded-lg bg-slate-950 border border-slate-800 px-2 py-1 font-mono text-slate-100"
            />
            <button
              onClick={async () => {
                const res = await validateLog(`${workDir}/${logFile}`);
                setValResult(res);
                onLog("system", `md.log 校验 [${res.status}]: ${res.summary}`);
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center gap-1"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              {lang === "zh" ? "校验 md.log" : "Validate md.log"}
            </button>
          </div>
        </div>
      </div>

      {valResult && (
        <div
          className={`rounded-xl border p-3.5 ${
            valResult.status === "PASS"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
              : valResult.status === "WARNING"
              ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
              : "border-rose-500/40 bg-rose-500/10 text-rose-200"
          }`}
        >
          <div className="font-semibold">
            [{valResult.status}] {valResult.summary}
          </div>
          {valResult.issues.map((iss, i) => (
            <div key={i} className="mt-1.5 text-[11px] opacity-90">
              • [{iss.code}] {iss.message} → {iss.recommendation}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

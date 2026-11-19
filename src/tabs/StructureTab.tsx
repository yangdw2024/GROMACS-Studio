import React, { useState } from "react";
import { Boxes, CheckCircle2, FileCheck2, Play, Terminal, Eye } from "lucide-react";
import type { CommandSpec, Language, ValidationResult } from "../types/gromacs";
import { validateGro, validateLog } from "../services/tauriBridge";
import { FilePathInput } from "../components/FilePathInput";

interface StructureTabProps {
  lang: Language;
  workDir: string;
  onExecuteCommands: (cmds: CommandSpec[]) => void;
  onLoadGroPreview: (groPath: string) => void;
  onLog: (stream: "stdout" | "stderr" | "system", text: string) => void;
}

interface ToolPreset {
  key: string;
  label: string;
  defaultIn: string;
  defaultOut: string;
  inFlag: string;
  outFlag: string;
  defaultArgs: string;
  needsOut: boolean;
}

const STRUCTURE_TOOLS: ToolPreset[] = [
  { key: "pdb2gmx", label: "拓扑生成 (pdb2gmx)", defaultIn: "protein.pdb", defaultOut: "processed.gro", inFlag: "-f", outFlag: "-o", defaultArgs: "-p topol.top -ff amber99sb-ildn -water tip3p -ignh", needsOut: true },
  { key: "editconf", label: "盒子与平移 (editconf)", defaultIn: "processed.gro", defaultOut: "newbox.gro", inFlag: "-f", outFlag: "-o", defaultArgs: "-c -d 1.2 -bt cubic", needsOut: true },
  { key: "solvate", label: "填充溶剂 (solvate)", defaultIn: "newbox.gro", defaultOut: "solv.gro", inFlag: "-cp", outFlag: "-o", defaultArgs: "-cs spc216.gro -p topol.top", needsOut: true },
  { key: "genion", label: "添加离子 (genion)", defaultIn: "ions.tpr", defaultOut: "ions.gro", inFlag: "-s", outFlag: "-o", defaultArgs: "-p topol.top -pname NA -nname CL -conc 0.15 -neutral", needsOut: true },
  { key: "insert-molecules", label: "插入小分子 (insert-molecules)", defaultIn: "newbox.gro", defaultOut: "inserted.gro", inFlag: "-f", outFlag: "-o", defaultArgs: "-ci ligand.gro -nmol 10", needsOut: true },
  { key: "genconf", label: "阵列复制 (genconf)", defaultIn: "unit.gro", defaultOut: "array.gro", inFlag: "-f", outFlag: "-o", defaultArgs: "-nbox 2 2 2", needsOut: true },
  { key: "make_ndx", label: "交互式索引 (make_ndx)", defaultIn: "em.gro", defaultOut: "index.ndx", inFlag: "-f", outFlag: "-o", defaultArgs: "", needsOut: true },
  { key: "select", label: "动态几何选区 (select)", defaultIn: "md.tpr", defaultOut: "sel.ndx", inFlag: "-s", outFlag: "-on", defaultArgs: "-select 'resname SOL and z > 4'", needsOut: true },
  { key: "genrestr", label: "位置限制 (genrestr)", defaultIn: "em.gro", defaultOut: "posre_lig.itp", inFlag: "-f", outFlag: "-o", defaultArgs: "-fc 1000 1000 1000", needsOut: true },
  { key: "confrms", label: "构象叠合 RMSD (confrms)", defaultIn: "em.gro", defaultOut: "fit.pdb", inFlag: "-f1", outFlag: "-o", defaultArgs: "-f2 npt.gro", needsOut: true },
  { key: "check", label: "文件完整性检查 (check)", defaultIn: "md.xtc", defaultOut: "", inFlag: "-f", outFlag: "", defaultArgs: "", needsOut: false },
  { key: "dump", label: "底层结构转储 (dump)", defaultIn: "em.tpr", defaultOut: "", inFlag: "-s", outFlag: "", defaultArgs: "", needsOut: false },
  { key: "packmol", label: "Packmol 混合建盒", defaultIn: "packmol.inp", defaultOut: "packed.pdb", inFlag: "<", outFlag: "", defaultArgs: "", needsOut: false },
];

export const StructureTab: React.FC<StructureTabProps> = ({
  lang,
  workDir,
  onExecuteCommands,
  onLoadGroPreview,
  onLog,
}) => {
  const [selectedTool, setSelectedTool] = useState<ToolPreset>(STRUCTURE_TOOLS[1]);
  const [inFile, setInFile] = useState(STRUCTURE_TOOLS[1].defaultIn);
  const [outFile, setOutFile] = useState(STRUCTURE_TOOLS[1].defaultOut);
  const [extraArgs, setExtraArgs] = useState(STRUCTURE_TOOLS[1].defaultArgs);
  const [stdinText, setStdinText] = useState("");
  const [logFile, setLogFile] = useState("md.log");
  const [valResult, setValResult] = useState<ValidationResult | null>(null);

  const handleSelectTool = (tool: ToolPreset) => {
    setSelectedTool(tool);
    setInFile(tool.defaultIn);
    setOutFile(tool.defaultOut);
    setExtraArgs(tool.defaultArgs);
    setStdinText(tool.key === "genion" ? "SOL\n" : tool.key === "make_ndx" ? "q\n" : "");
  };

  const buildCurrentSpec = (): CommandSpec => {
    if (selectedTool.key === "packmol") {
      return {
        program: "packmol",
        args: [],
        stdin: null,
        description: `Packmol (${inFile})`,
      };
    }
    const args: string[] = [selectedTool.key];
    if (inFile.trim() && selectedTool.inFlag) {
      args.push(selectedTool.inFlag, inFile.trim());
    }
    if (selectedTool.needsOut && outFile.trim() && selectedTool.outFlag) {
      args.push(selectedTool.outFlag, outFile.trim());
    }
    args.push(...extraArgs.split(/\s+/).filter(Boolean));
    return {
      program: "gmx",
      args,
      stdin: stdinText.trim() ? `${stdinText.trim()}\n` : null,
      description: `Structure Tool: gmx ${selectedTool.key}`,
    };
  };

  const spec = buildCurrentSpec();

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3.5">
        <div className="font-semibold text-slate-200 flex items-center gap-2">
          <Boxes className="w-4 h-4 text-sky-400" />
          <span>
            {lang === "zh"
              ? "13 项结构、索引与拓扑工具箱"
              : "13 Structure, Index & Topology Tools"}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
          {STRUCTURE_TOOLS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => handleSelectTool(t)}
              className={`px-2.5 py-2 rounded-lg border text-left transition ${
                selectedTool.key === t.key
                  ? "bg-sky-500/15 border-sky-500 text-sky-200"
                  : "bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700"
              }`}
            >
              <div className="font-mono font-semibold text-[11px]">{t.key}</div>
              <div className="text-[10px] text-slate-400 truncate">{t.label}</div>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
          <FilePathInput
            label="输入文件 (结构 / TPR / 轨迹)"
            flagHint={selectedTool.inFlag}
            value={inFile}
            onChange={setInFile}
            extensions={["gro", "pdb", "tpr", "xtc", "inp"]}
            workDir={workDir}
          />
          {selectedTool.needsOut && (
            <FilePathInput
              label="输出文件"
              flagHint={selectedTool.outFlag}
              value={outFile}
              onChange={setOutFile}
              extensions={["gro", "pdb", "ndx", "itp"]}
              workDir={workDir}
            />
          )}
          <label className="space-y-1">
            <span className="text-[11px] text-slate-400">附加 CLI 参数</span>
            <input
              value={extraArgs}
              onChange={(e) => setExtraArgs(e.target.value)}
              placeholder="例如: -c -d 1.2 -bt cubic"
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-[11px] text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-slate-400">
              标准输入交互 (stdin，可选，如 SOL 或 q)
            </span>
            <input
              value={stdinText}
              onChange={(e) => setStdinText(e.target.value)}
              placeholder="留空则不传 stdin"
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-[11px] text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </label>
        </div>

        {/* 实时命令预览 */}
        <div className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-2 font-mono text-[11px] text-sky-200/90 flex items-center gap-2">
          <Terminal className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="break-all">
            {spec.stdin ? `echo "${spec.stdin.trim()}" | ` : ""}
            {spec.program} {spec.args.join(" ")}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onExecuteCommands([spec])}
            className="px-4 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold flex items-center gap-1.5 transition"
          >
            <Play className="w-3.5 h-3.5" />
            {lang === "zh"
              ? `运行 ${selectedTool.key}`
              : `Run ${selectedTool.key}`}
          </button>

          <button
            type="button"
            onClick={() => onLoadGroPreview(`${workDir}/${outFile || inFile}`)}
            className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center gap-1.5 transition"
          >
            <Eye className="w-3.5 h-3.5 text-sky-400" />
            {lang === "zh" ? "在 3D 视口预览" : "Preview in 3D"}
          </button>

          <button
            type="button"
            onClick={async () => {
              const target = inFile.endsWith(".gro") ? inFile : outFile || inFile;
              const res = await validateGro(`${workDir}/${target}`);
              setValResult(res);
              onLog("system", `GRO 校验 [${res.status}]: ${res.summary}`);
            }}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 flex items-center gap-1.5 transition"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            {lang === "zh" ? "校验 GRO 结构完整性" : "Validate GRO"}
          </button>
        </div>
      </div>

      {/* 日志收敛诊断卡片 */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
        <div className="font-semibold text-slate-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{lang === "zh" ? "模拟日志 (md.log) 科学收敛校验" : "MD Log Convergence Audit"}</span>
        </div>
        <div className="flex flex-wrap items-end gap-2.5">
          <div className="flex-1 min-w-[240px]">
            <FilePathInput
              label="GROMACS 运行日志文件 (.log)"
              value={logFile}
              onChange={setLogFile}
              extensions={["log"]}
              workDir={workDir}
            />
          </div>
          <button
            type="button"
            onClick={async () => {
              const res = await validateLog(`${workDir}/${logFile}`);
              setValResult(res);
              onLog("system", `LOG 校验 [${res.status}]: ${res.summary}`);
            }}
            className="px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold transition"
          >
            执行收敛与 LINCS 校验
          </button>
        </div>

        {valResult && (
          <div
            className={`p-3 rounded-lg border font-mono text-[11px] space-y-1 ${
              valResult.status === "PASS"
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
                : valResult.status === "WARNING"
                ? "bg-amber-500/10 border-amber-500/30 text-amber-200"
                : "bg-rose-500/10 border-rose-500/30 text-rose-200"
            }`}
          >
            <div className="font-semibold">
              [{valResult.status}] {valResult.summary}
            </div>
            {valResult.issues.map((issue, idx) => (
              <div key={idx} className="text-[10.5px] opacity-90">
                • [{issue.code}] {issue.message}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

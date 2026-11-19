import React, { useState } from "react";
import { Boxes, CheckCircle2, Eye, FileCheck2, Play, Terminal } from "lucide-react";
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
  { key: "pdb2gmx", label: "拓扑生成", defaultIn: "protein.pdb", defaultOut: "processed.gro", inFlag: "-f", outFlag: "-o", defaultArgs: "-p topol.top -ff amber99sb-ildn -water tip3p -ignh", needsOut: true },
  { key: "editconf", label: "盒子与平移", defaultIn: "processed.gro", defaultOut: "newbox.gro", inFlag: "-f", outFlag: "-o", defaultArgs: "-c -d 1.2 -bt cubic", needsOut: true },
  { key: "solvate", label: "填充溶剂", defaultIn: "newbox.gro", defaultOut: "solv.gro", inFlag: "-cp", outFlag: "-o", defaultArgs: "-cs spc216.gro -p topol.top", needsOut: true },
  { key: "genion", label: "添加离子", defaultIn: "ions.tpr", defaultOut: "ions.gro", inFlag: "-s", outFlag: "-o", defaultArgs: "-p topol.top -pname NA -nname CL -conc 0.15 -neutral", needsOut: true },
  { key: "insert-molecules", label: "插入小分子", defaultIn: "newbox.gro", defaultOut: "inserted.gro", inFlag: "-f", outFlag: "-o", defaultArgs: "-ci ligand.gro -nmol 10", needsOut: true },
  { key: "genconf", label: "阵列复制", defaultIn: "unit.gro", defaultOut: "array.gro", inFlag: "-f", outFlag: "-o", defaultArgs: "-nbox 2 2 2", needsOut: true },
  { key: "make_ndx", label: "交互式索引", defaultIn: "em.gro", defaultOut: "index.ndx", inFlag: "-f", outFlag: "-o", defaultArgs: "", needsOut: true },
  { key: "select", label: "动态几何选区", defaultIn: "md.tpr", defaultOut: "sel.ndx", inFlag: "-s", outFlag: "-on", defaultArgs: "-select 'resname SOL and z > 4'", needsOut: true },
  { key: "genrestr", label: "位置限制", defaultIn: "em.gro", defaultOut: "posre_lig.itp", inFlag: "-f", outFlag: "-o", defaultArgs: "-fc 1000 1000 1000", needsOut: true },
  { key: "confrms", label: "构象叠合", defaultIn: "em.gro", defaultOut: "fit.pdb", inFlag: "-f1", outFlag: "-o", defaultArgs: "-f2 npt.gro", needsOut: true },
  { key: "check", label: "完整性检查", defaultIn: "md.xtc", defaultOut: "", inFlag: "-f", outFlag: "", defaultArgs: "", needsOut: false },
  { key: "dump", label: "底层结构转储", defaultIn: "em.tpr", defaultOut: "", inFlag: "-s", outFlag: "", defaultArgs: "", needsOut: false },
  { key: "packmol", label: "Packmol 建盒", defaultIn: "packmol.inp", defaultOut: "packed.pdb", inFlag: "<", outFlag: "", defaultArgs: "", needsOut: false },
];

export const StructureTab: React.FC<StructureTabProps> = ({
  workDir,
  onExecuteCommands,
  onLoadGroPreview,
  onLog,
}) => {
  const [gmxBin, setGmxBin] = useState(
    "D:/YDW/GROMACS-Studio/gromacs/gromacs-2025.1-SM120-AVX512/bin/gmx.exe"
  );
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
      return { program: "packmol", args: [], stdin: null, description: `Packmol (${inFile})` };
    }
    const args: string[] = [selectedTool.key];
    if (inFile.trim() && selectedTool.inFlag) args.push(selectedTool.inFlag, inFile.trim());
    if (selectedTool.needsOut && outFile.trim() && selectedTool.outFlag) args.push(selectedTool.outFlag, outFile.trim());
    args.push(...extraArgs.split(/\s+/).filter(Boolean));
    return {
      program: gmxBin,
      args,
      stdin: stdinText.trim() ? `${stdinText.trim()}\n` : null,
      description: `Structure Tool: gmx ${selectedTool.key}`,
    };
  };

  const spec = buildCurrentSpec();

  return (
    <div className="gmx-panel p-4 md:p-5 space-y-4">
      <div className="gmx-section space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-sm flex items-center gap-2">
            <Boxes className="w-4 h-4" style={{ color: "var(--accent)" }} />
            <span>结构、索引与拓扑工具箱 (13 项)</span>
          </div>
          <input
            value={gmxBin}
            onChange={(e) => setGmxBin(e.target.value)}
            className="gmx-input font-mono h-7 max-w-[340px] text-[11px]"
            title="GMX 路径"
          />
        </div>

        <div className="gmx-grid-4">
          {STRUCTURE_TOOLS.map((t) => {
            const active = selectedTool.key === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => handleSelectTool(t)}
                className="px-3 py-2 rounded-lg text-left transition"
                style={{
                  backgroundColor: active ? "var(--bg-active)" : "var(--bg-panel)",
                  border: `1px solid ${active ? "var(--accent)" : "var(--border-subtle)"}`,
                  color: active ? "var(--accent)" : "var(--text-primary)",
                }}
              >
                <div className="font-mono font-semibold text-xs">{t.key}</div>
                <div className="text-[11px] truncate" style={{ color: "var(--text-secondary)" }}>
                  {t.label}
                </div>
              </button>
            );
          })}
        </div>

        <div className="gmx-grid-2 pt-2" style={{ borderTop: "1px solid var(--border-subtle)" }}>
          <FilePathInput label="输入文件" flagHint={selectedTool.inFlag} value={inFile} onChange={setInFile} extensions={["gro", "pdb", "tpr", "xtc", "inp"]} workDir={workDir} />
          {selectedTool.needsOut && (
            <FilePathInput label="输出文件" flagHint={selectedTool.outFlag} value={outFile} onChange={setOutFile} extensions={["gro", "pdb", "ndx", "itp"]} workDir={workDir} />
          )}
          <div>
            <label className="gmx-label">附加 CLI 参数</label>
            <input value={extraArgs} onChange={(e) => setExtraArgs(e.target.value)} className="gmx-input font-mono" />
          </div>
          <div>
            <label className="gmx-label">标准输入交互 (stdin，可选)</label>
            <input value={stdinText} onChange={(e) => setStdinText(e.target.value)} placeholder="留空不传" className="gmx-input font-mono" />
          </div>
        </div>

        <div
          className="rounded-lg px-3 py-2 font-mono text-[11.5px] flex items-center gap-2"
          style={{ backgroundColor: "var(--bg-code)", border: "1px solid var(--border-subtle)" }}
        >
          <Terminal className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--accent)" }} />
          <span className="break-all">
            {spec.stdin ? `echo "${spec.stdin.trim()}" | ` : ""}
            {spec.program} {spec.args.join(" ")}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onExecuteCommands([spec])} className="gmx-btn gmx-btn-primary">
            <Play className="w-3.5 h-3.5" />
            运行 {selectedTool.key}
          </button>
          <button type="button" onClick={() => onLoadGroPreview(outFile || inFile)} className="gmx-btn">
            <Eye className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
            在 3D 视口打开
          </button>
          <button
            type="button"
            onClick={async () => {
              const target = inFile.endsWith(".gro") ? inFile : outFile || inFile;
              const res = await validateGro(`${workDir}/${target}`);
              setValResult(res);
              onLog("system", `GRO 校验 [${res.status}]: ${res.summary}`);
            }}
            className="gmx-btn"
          >
            <FileCheck2 className="w-3.5 h-3.5" style={{ color: "var(--ok)" }} />
            校验 GRO 结构
          </button>
        </div>
      </div>

      {/* Scientific Log Audit */}
      <div className="gmx-section space-y-3">
        <div className="font-semibold text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" style={{ color: "var(--ok)" }} />
          <span>模拟日志 (md.log / em.log) 科学收敛校验</span>
        </div>
        <div className="flex flex-wrap items-end gap-2.5">
          <div className="flex-1 min-w-[240px]">
            <FilePathInput label="GROMACS 日志文件 (.log)" value={logFile} onChange={setLogFile} extensions={["log"]} workDir={workDir} />
          </div>
          <button
            type="button"
            onClick={async () => {
              const res = await validateLog(`${workDir}/${logFile}`);
              setValResult(res);
              onLog("system", `LOG 校验 [${res.status}]: ${res.summary}`);
            }}
            className="gmx-btn gmx-btn-primary"
          >
            执行收敛与 LINCS 校验
          </button>
        </div>

        {valResult && (
          <div
            className="p-3 rounded-lg font-mono text-xs space-y-1"
            style={{
              backgroundColor:
                valResult.status === "PASS"
                  ? "var(--ok-soft)"
                  : valResult.status === "WARNING"
                  ? "var(--warn-soft)"
                  : "var(--danger-soft)",
              color:
                valResult.status === "PASS"
                  ? "var(--ok)"
                  : valResult.status === "WARNING"
                  ? "var(--warn)"
                  : "var(--danger)",
            }}
          >
            <div className="font-semibold">
              [{valResult.status}] {valResult.summary}
            </div>
            {valResult.issues.map((issue, idx) => (
              <div key={idx} className="text-[11px]">
                • [{issue.code}] {issue.message}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

import type { CommandSpec } from "../types/gromacs";

/**
 * 将命令行字符串安全拆分为参数数组，支持双引号与单引号包裹的带空格参数
 */
export function splitCommandLineArgs(line: string): string[] {
  const args: string[] = [];
  let current = "";
  let inDouble = false;
  let inSingle = false;

  for (let i = 0; i < line.length; i++) {
    const c = line[i];

    if (c === '"' && !inSingle) {
      inDouble = !inDouble;
    } else if (c === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if ((c === " " || c === "\t") && !inDouble && !inSingle) {
      if (current.length > 0) {
        args.push(current);
        current = "";
      }
    } else {
      current += c;
    }
  }

  if (current.length > 0) {
    args.push(current);
  }

  return args;
}

/**
 * 解析用户手动输入的任意 GROMACS 命令行字符串，自动识别管道 stdin（如 echo "SOL" | gmx genion ...）
 * 若 program 为 "gmx" 或 "gmx.exe" 且提供了 defaultGmxBin，则自动采用配置的 GROMACS 实际绝对路径
 */
export function parseCommandLineToSpec(
  rawCmd: string,
  fallbackDescription = "Custom GROMACS Command",
  defaultGmxBin?: string
): CommandSpec {
  const trimmed = rawCmd.trim().replace(/^[$#]\s*/, "");
  if (!trimmed) {
    return {
      program: defaultGmxBin || "gmx",
      args: [],
      stdin: null,
      description: fallbackDescription,
    };
  }

  let stdin: string | null = null;
  let cmdPart = trimmed;

  // 检测是否存在管道符 | (例如 echo "SOL" | gmx ... 或 printf "1\n0" | gmx ...)
  const pipeIdx = trimmed.indexOf("|");
  if (pipeIdx !== -1) {
    const left = trimmed.slice(0, pipeIdx).trim();
    cmdPart = trimmed.slice(pipeIdx + 1).trim();

    // 尝试提取 echo 或 printf 后的输入内容
    const echoMatch = left.match(/^(?:echo|printf)\s+(?:-e\s+)?["']?([^"']+)["']?$/i);
    if (echoMatch) {
      stdin = echoMatch[1].replace(/\\n/g, "\n") + "\n";
    } else {
      stdin = left + "\n";
    }
  }

  const tokens = splitCommandLineArgs(cmdPart);
  if (tokens.length === 0) {
    return {
      program: defaultGmxBin || "gmx",
      args: [],
      stdin,
      description: fallbackDescription,
    };
  }

  let program = tokens[0];
  const args = tokens.slice(1);

  if (defaultGmxBin && (program.toLowerCase() === "gmx" || program.toLowerCase() === "gmx.exe")) {
    program = defaultGmxBin;
  }

  return {
    program,
    args,
    stdin,
    description: fallbackDescription,
  };
}

export type ChartPresetId = "acs_bold" | "nature_minimal" | "transparent_ink" | "dark_talk";

export type PaletteId =
  | "opv_binary"
  | "opv_ternary"
  | "okabe_ito"
  | "nature_npg"
  | "adv_mater"
  | "jacs_acs"
  | "science_aaas";

export const PUBLICATION_FONT = 'Arial, "Microsoft YaHei", "Microsoft YaHei UI", sans-serif';

export const CHART_PRESETS: Record<
  ChartPresetId,
  {
    label: string;
    bg: string;
    textColor: string;
    axisColor: string;
    splitColor: string;
    fontWeight: number;
    titleWeight: number;
    spineWidth: number;
    lineWidth: number;
    fontScale: number;
  }
> = {
  acs_bold: {
    label: "ACS 粗体 (白底)",
    bg: "#ffffff",
    textColor: "#0f172a",
    axisColor: "#0f172a",
    splitColor: "#cbd5e1",
    fontWeight: 700,
    titleWeight: 700,
    spineWidth: 1.8,
    lineWidth: 2.3,
    fontScale: 1.08,
  },
  nature_minimal: {
    label: "Nature 极简",
    bg: "#ffffff",
    textColor: "#111827",
    axisColor: "#1f2937",
    splitColor: "#e2e8f0",
    fontWeight: 600,
    titleWeight: 600,
    spineWidth: 1.4,
    lineWidth: 2.0,
    fontScale: 1.02,
  },
  transparent_ink: {
    label: "透明黑字 (PPT/AI)",
    bg: "transparent",
    textColor: "#000000",
    axisColor: "#000000",
    splitColor: "#94a3b8",
    fontWeight: 700,
    titleWeight: 700,
    spineWidth: 1.8,
    lineWidth: 2.3,
    fontScale: 1.08,
  },
  dark_talk: {
    label: "暗色汇报",
    bg: "#111827",
    textColor: "#f1f5f9",
    axisColor: "#cbd5e1",
    splitColor: "#334155",
    fontWeight: 600,
    titleWeight: 700,
    spineWidth: 1.6,
    lineWidth: 2.4,
    fontScale: 1.05,
  },
};

export const SCIENTIFIC_PALETTES: Record<PaletteId, { label: string; colors: string[] }> = {
  opv_binary: {
    label: "OPV 二元体系",
    colors: ["#17304C", "#D95F43", "#1F6F78", "#8A7DB3", "#D5A44C", "#5C6B73"],
  },
  opv_ternary: {
    label: "OPV 三元体系",
    colors: ["#17304C", "#1F6F78", "#E07A5F", "#7A5195", "#D5A44C", "#4D9078"],
  },
  okabe_ito: {
    label: "Okabe-Ito (色盲友好)",
    colors: ["#0072B2", "#D55E00", "#009E73", "#CC79A7", "#E69F00", "#56B4E9"],
  },
  nature_npg: {
    label: "Nature (NPG)",
    colors: ["#E64B35", "#4DBBD5", "#00A087", "#3C5488", "#F39B7F", "#8491B4"],
  },
  adv_mater: {
    label: "Adv. Mater.",
    colors: ["#1D3557", "#E63946", "#2A9D8F", "#E9C46A", "#457B9D", "#6D597A"],
  },
  jacs_acs: {
    label: "JACS / ACS",
    colors: ["#003F5C", "#BC5090", "#FF6361", "#FFA600", "#58508D", "#2F4B7C"],
  },
  science_aaas: {
    label: "Science (AAAS)",
    colors: ["#3B4992", "#EE0000", "#008B45", "#631879", "#008280", "#BB0021"],
  },
};

export interface StatSummaryRow {
  name: string;
  count: number;
  mean: number;
  sd: number;
  min: number;
  max: number;
}

function escapeCsvCell(val: string | number): string {
  const s = String(val);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function escapeLatex(raw: string): string {
  return raw
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/([_%#$&{}])/g, "\\$1")
    .replace(/~/g, "\\textasciitilde{}")
    .replace(/\^/g, "\\textasciicircum{}");
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildStatsCsv(rows: StatSummaryRow[], rangeLabel: string): string {
  const header = ["Series", "Window", "N", "Mean", "SD", "Min", "Max"].join(",");
  const lines = rows.map((r) =>
    [
      escapeCsvCell(r.name),
      escapeCsvCell(rangeLabel),
      r.count,
      r.mean.toFixed(6),
      r.sd.toFixed(6),
      r.min.toFixed(6),
      r.max.toFixed(6),
    ].join(",")
  );
  return [header, ...lines].join("\r\n");
}

export function buildStatsLatexTable(rows: StatSummaryRow[], rangeLabel: string): string {
  const body = rows
    .map(
      (r) =>
        `${escapeLatex(r.name)} & ${r.count} & ${r.mean.toFixed(4)} & ${r.sd.toFixed(4)} & ${r.min.toFixed(4)} & ${r.max.toFixed(4)} \\\\`
    )
    .join("\n");
  return [
    "\\begin{table}[htbp]",
    "\\centering",
    `\\caption{Trajectory statistics (${escapeLatex(rangeLabel)}).}`,
    "\\begin{tabular}{lrrrrr}",
    "\\toprule",
    "Series & $N$ & Mean & SD & Min & Max \\\\",
    "\\midrule",
    body,
    "\\bottomrule",
    "\\end{tabular}",
    "\\end{table}",
  ].join("\n");
}

export function buildStatsWordThreeLineHtml(rows: StatSummaryRow[], rangeLabel: string): string {
  const trs = rows
    .map(
      (r) =>
        `<tr><td style="text-align:left;padding:4px 8px;">${escapeHtml(r.name)}</td><td style="text-align:right;padding:4px 8px;">${r.count}</td><td style="text-align:right;padding:4px 8px;">${r.mean.toFixed(4)}</td><td style="text-align:right;padding:4px 8px;">${r.sd.toFixed(4)}</td><td style="text-align:right;padding:4px 8px;">${r.min.toFixed(4)}</td><td style="text-align:right;padding:4px 8px;">${r.max.toFixed(4)}</td></tr>`
    )
    .join("");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{font-family:Arial,"Microsoft YaHei",sans-serif;font-size:10.5pt;color:#0f172a;}
table{border-collapse:collapse;width:100%;border-top:1.5pt solid #000;border-bottom:1.5pt solid #000;}
th{border-bottom:1pt solid #000;padding:5px 8px;font-weight:bold;text-align:right;}
th:first-child{text-align:left;}
</style></head><body><p><b>Table 1.</b> Trajectory statistics (${escapeHtml(rangeLabel)}).</p><table><thead><tr><th>Series</th><th>N</th><th>Mean</th><th>SD</th><th>Min</th><th>Max</th></tr></thead><tbody>${trs}</tbody></table></body></html>`;
}

export function triggerTextDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

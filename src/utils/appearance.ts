import type { ThemeMode } from "../types/gromacs";

export interface ThemeMeta {
  id: ThemeMode;
  label: string;
  polarity: "light" | "dark";
  swatch: string;
  desc: string;
}

export const THEME_OPTIONS: ThemeMeta[] = [
  { id: "light", label: "科研纯白", polarity: "light", swatch: "#2563eb", desc: "Lab Light · 投影与论文首选" },
  { id: "ivory", label: "暖纸护眼", polarity: "light", swatch: "#1f6f78", desc: "Ivory Paper · 米白低眩光" },
  { id: "cyan", label: "清朗青白", polarity: "light", swatch: "#0891b2", desc: "Clear Cyan · 清爽高对比" },
  { id: "graphite", label: "暗岩灰", polarity: "dark", swatch: "#3b82f6", desc: "Graphite Dark · 中性炭底蓝强调" },
  { id: "nord", label: "北欧冰川", polarity: "dark", swatch: "#88c0d0", desc: "Nord Frost · 柔蓝护眼" },
  { id: "midnight", label: "深空蓝", polarity: "dark", swatch: "#38bdf8", desc: "Deep Space · 经典科研暗色" },
  { id: "emerald", label: "翡翠极光", polarity: "dark", swatch: "#10b981", desc: "Emerald Dark · 中性炭底翠绿" },
  { id: "amber", label: "日暮琥珀", polarity: "dark", swatch: "#f59e0b", desc: "Amber Dark · 中性炭底暖橙" },
  { id: "obsidian", label: "曜石黑", polarity: "dark", swatch: "#a78bfa", desc: "Obsidian OLED · 纯黑高专注" },
];

export interface FontPreset {
  id: string;
  label: string;
  family: string;
}

export const FONT_PRESETS: FontPreset[] = [
  {
    id: "arial-yahei",
    label: "Arial + 微软雅黑",
    family: '"Arial", "Microsoft YaHei UI", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif',
  },
  {
    id: "system",
    label: "系统默认",
    family: 'system-ui, -apple-system, "Segoe UI", "Microsoft YaHei UI", sans-serif',
  },
  {
    id: "yahei-pingfang",
    label: "微软雅黑 / 苹方",
    family: '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif',
  },
  {
    id: "kaiti",
    label: "楷体 (KaiTi)",
    family: '"KaiTi", "STKaiti", "Kaiti SC", "Microsoft YaHei", serif',
  },
  {
    id: "songti",
    label: "宋体 (SimSun)",
    family: '"SimSun", "STSong", "Songti SC", "Times New Roman", serif',
  },
  {
    id: "times",
    label: "Times New Roman",
    family: '"Times New Roman", "Times", "SimSun", serif',
  },
  {
    id: "georgia",
    label: "Georgia",
    family: '"Georgia", "Times New Roman", "Microsoft YaHei", serif',
  },
  {
    id: "mono",
    label: "等宽编程字体",
    family: '"JetBrains Mono", "Cascadia Code", "Consolas", "Microsoft YaHei UI", monospace',
  },
];

export const DEFAULT_FONT_SIZE = 14;
export const MIN_FONT_SIZE = 12;
export const MAX_FONT_SIZE = 26;

const STORAGE_KEYS = {
  theme: "gmx_studio_theme",
  fontPreset: "gmx_studio_font_preset",
  fontSize: "gmx_studio_font_size",
};

export interface AppearanceSettings {
  theme: ThemeMode;
  fontPreset: string;
  fontSize: number;
}

export function clampFontSize(px: number): number {
  if (!Number.isFinite(px)) return DEFAULT_FONT_SIZE;
  return Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, Math.round(px)));
}

export function sanitizeFontFamilyName(raw: string): string {
  return raw.replace(/['";{}\\/<>]/g, "").trim().slice(0, 64);
}

export function loadAppearanceSettings(): AppearanceSettings {
  try {
    const savedTheme = localStorage.getItem(STORAGE_KEYS.theme) as ThemeMode | null;
    const validTheme = THEME_OPTIONS.some((t) => t.id === savedTheme)
      ? (savedTheme as ThemeMode)
      : "light";
    const savedFont = localStorage.getItem(STORAGE_KEYS.fontPreset) || "arial-yahei";
    const validFont = FONT_PRESETS.some((f) => f.id === savedFont) ? savedFont : "arial-yahei";
    const rawSize = Number(localStorage.getItem(STORAGE_KEYS.fontSize));
    const fontSize = Number.isFinite(rawSize) && rawSize > 0 ? clampFontSize(rawSize) : DEFAULT_FONT_SIZE;
    return { theme: validTheme, fontPreset: validFont, fontSize };
  } catch {
    return { theme: "light", fontPreset: "arial-yahei", fontSize: DEFAULT_FONT_SIZE };
  }
}

export function applyAppearanceSettings(settings: AppearanceSettings): void {
  const root = document.documentElement;
  root.setAttribute("data-theme", settings.theme);
  const preset = FONT_PRESETS.find((f) => f.id === settings.fontPreset) ?? FONT_PRESETS[0];
  root.style.setProperty("--font-sans", preset.family);
  const size = clampFontSize(settings.fontSize);
  const scale = size / DEFAULT_FONT_SIZE;
  root.style.setProperty("--ui-font-size", `${size}px`);
  root.style.setProperty("--ui-font-scale", scale.toFixed(3));
  root.style.fontSize = `${size}px`;
  try {
    localStorage.setItem(STORAGE_KEYS.theme, settings.theme);
    localStorage.setItem(STORAGE_KEYS.fontPreset, preset.id);
    localStorage.setItem(STORAGE_KEYS.fontSize, String(size));
  } catch {
    /* ignore storage quota/privacy errors */
  }
}

/** Auto-pick high-contrast ink/white foreground for a hex background color (luminance rule). */
export function autoContrastTextColor(bgHex: string): "#0b1220" | "#ffffff" {
  const clean = bgHex.replace("#", "").trim();
  if (clean.length !== 6) return "#ffffff";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some((v) => !Number.isFinite(v))) return "#ffffff";
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum > 150 ? "#0b1220" : "#ffffff";
}

export function isLightTheme(theme: ThemeMode): boolean {
  return theme === "light" || theme === "ivory" || theme === "cyan";
}

import React, { useMemo, useState } from "react";
import { Command, Search } from "lucide-react";
import type { Language, TabId } from "../types/gromacs";
import { TAB_META } from "../i18n/translations";

interface CommandPaletteProps {
  open: boolean;
  lang: Language;
  onClose: () => void;
  onSelectTab: (tab: TabId) => void;
  onOpenServerModal: () => void;
  onToggleTheme: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  lang,
  onClose,
  onSelectTab,
  onOpenServerModal,
  onToggleTheme,
}) => {
  const [query, setQuery] = useState("");

  const items = useMemo(() => {
    const tabItems = (Object.keys(TAB_META) as TabId[]).map((id) => ({
      id,
      label: lang === "zh" ? TAB_META[id].zh : TAB_META[id].en,
      action: () => onSelectTab(id),
    }));
    return [
      ...tabItems,
      {
        id: "server",
        label: lang === "zh" ? "配置 Linux SSH / WSL2 计算通道" : "Configure Linux SSH / WSL2 Channel",
        action: onOpenServerModal,
      },
      {
        id: "theme",
        label: lang === "zh" ? "切换下一套配色主题 (9 套)" : "Cycle Theme (9 presets)",
        action: onToggleTheme,
      },
    ].filter((it) => it.label.toLowerCase().includes(query.toLowerCase()));
  }, [lang, query, onSelectTab, onOpenServerModal, onToggleTheme]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-24 bg-black/50 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl overflow-hidden"
        style={{
          backgroundColor: "var(--bg-panel)",
          border: "1px solid var(--border-strong)",
          boxShadow: "var(--shadow-md)",
          color: "var(--text-primary)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center gap-2.5 px-4 py-3"
          style={{ borderBottom: "1px solid var(--border-subtle)" }}
        >
          <Search className="w-4 h-4" style={{ color: "var(--text-muted)" }} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={lang === "zh" ? "输入页面或命令名称..." : "Search tabs or actions..."}
            className="w-full bg-transparent text-sm focus:outline-none"
            style={{ color: "var(--text-primary)" }}
          />
          <kbd
            className="px-1.5 py-0.5 rounded text-[10px] font-mono"
            style={{
              backgroundColor: "var(--bg-subtle)",
              color: "var(--text-muted)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            ESC
          </kbd>
        </div>
        <div className="max-h-72 overflow-y-auto p-2 space-y-1">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                item.action();
                setQuery("");
                onClose();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-xs hover:bg-[var(--bg-hover)] transition"
              style={{ color: "var(--text-primary)" }}
            >
              <Command className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

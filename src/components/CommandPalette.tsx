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
        label: lang === "zh" ? "切换深色 / 浅色主题" : "Toggle Dark / Light Theme",
        action: onToggleTheme,
      },
    ].filter((it) => it.label.toLowerCase().includes(query.toLowerCase()));
  }, [lang, query, onSelectTab, onOpenServerModal, onToggleTheme]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-24 bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-800">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={lang === "zh" ? "输入页面或命令名称..." : "Search tabs or actions..."}
            className="w-full bg-transparent text-sm text-slate-100 focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-400 font-mono">
            ESC
          </kbd>
        </div>
        <div className="max-h-72 overflow-y-auto p-2 space-y-1">
          {items.map((item) => (
            <button
              key={item.id}
              onClick={() => {
                item.action();
                setQuery("");
                onClose();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-xs text-slate-200 hover:bg-sky-500/15 hover:text-sky-300 transition"
            >
              <Command className="w-3.5 h-3.5 text-slate-400" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

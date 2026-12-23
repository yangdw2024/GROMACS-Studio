import React, { useEffect, useRef, useState } from "react";
import { GripHorizontal, RotateCcw, X } from "lucide-react";

interface RectState {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface FloatingPlotCardProps {
  id: string;
  title: string;
  open: boolean;
  onClose: () => void;
  defaultWidth?: number;
  defaultHeight?: number;
  minWidth?: number;
  minHeight?: number;
  children: React.ReactNode;
}

function clampRect(r: RectState, minW: number, minH: number): RectState {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 720;
  const w = Math.max(minW, Math.min(r.w, Math.max(minW, vw - 24)));
  const h = Math.max(minH, Math.min(r.h, Math.max(minH, vh - 48)));
  const x = Math.max(8, Math.min(r.x, Math.max(8, vw - w - 8)));
  const y = Math.max(48, Math.min(r.y, Math.max(48, vh - h - 8)));
  return { x, y, w, h };
}

function defaultRect(w: number, h: number, minW: number, minH: number): RectState {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 720;
  return clampRect(
    {
      x: Math.max(24, vw - w - 36),
      y: Math.max(68, Math.round((vh - h) * 0.25)),
      w,
      h,
    },
    minW,
    minH
  );
}

/**
 * Non-blocking, draggable & resizable floating control card with viewport clamping
 * and localStorage persistence (aligned with WaveCraft FloatingPlotCard spec).
 */
export const FloatingPlotCard: React.FC<FloatingPlotCardProps> = ({
  id,
  title,
  open,
  onClose,
  defaultWidth = 370,
  defaultHeight = 460,
  minWidth = 260,
  minHeight = 220,
  children,
}) => {
  const storageKey = `gmx_studio_floatcard_${id}`;
  const [rect, setRect] = useState<RectState>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as RectState;
        if (
          Number.isFinite(parsed.x) &&
          Number.isFinite(parsed.y) &&
          Number.isFinite(parsed.w) &&
          Number.isFinite(parsed.h)
        ) {
          return clampRect(parsed, minWidth, minHeight);
        }
      }
    } catch {
      /* ignore */
    }
    return defaultRect(defaultWidth, defaultHeight, minWidth, minHeight);
  });

  const dragState = useRef<{
    kind: "move" | "e" | "s" | "se";
    startX: number;
    startY: number;
    origin: RectState;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setRect((prev) => clampRect(prev, minWidth, minHeight));
    const onResize = () => setRect((prev) => clampRect(prev, minWidth, minHeight));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open, minWidth, minHeight]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(rect));
    } catch {
      /* ignore */
    }
  }, [rect, storageKey]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragState.current;
      if (!d) return;
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (d.kind === "move") {
        setRect(clampRect({ ...d.origin, x: d.origin.x + dx, y: d.origin.y + dy }, minWidth, minHeight));
      } else if (d.kind === "e") {
        setRect(clampRect({ ...d.origin, w: d.origin.w + dx }, minWidth, minHeight));
      } else if (d.kind === "s") {
        setRect(clampRect({ ...d.origin, h: d.origin.h + dy }, minWidth, minHeight));
      } else {
        setRect(clampRect({ ...d.origin, w: d.origin.w + dx, h: d.origin.h + dy }, minWidth, minHeight));
      }
    };
    const onUp = () => {
      dragState.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [minWidth, minHeight]);

  if (!open) return null;

  const startDrag = (kind: "move" | "e" | "s" | "se") => (e: React.PointerEvent) => {
    e.preventDefault();
    dragState.current = {
      kind,
      startX: e.clientX,
      startY: e.clientY,
      origin: rect,
    };
  };

  return (
    <div
      className="fixed z-50 flex flex-col rounded-xl overflow-hidden select-none"
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.w,
        height: rect.h,
        backgroundColor: "var(--bg-panel)",
        border: "1px solid var(--border-strong)",
        boxShadow: "var(--shadow-md)",
        color: "var(--text-primary)",
      }}
    >
      {/* Draggable Title Bar */}
      <div
        onPointerDown={startDrag("move")}
        className="h-9 px-3 flex items-center justify-between gap-2 shrink-0 cursor-move"
        style={{
          backgroundColor: "var(--bg-subtle)",
          borderBottom: "1px solid var(--border-subtle)",
        }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <GripHorizontal className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--text-muted)" }} />
          <span className="text-xs font-semibold truncate">{title}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0" onPointerDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            title="复位浮窗位置与尺寸"
            onClick={() => setRect(defaultRect(defaultWidth, defaultHeight, minWidth, minHeight))}
            className="p-1 rounded hover:bg-[var(--bg-hover)] transition"
            style={{ color: "var(--text-secondary)" }}
          >
            <RotateCcw className="w-3 h-3" />
          </button>
          <button
            type="button"
            title="关闭浮窗"
            onClick={onClose}
            className="p-1 rounded hover:bg-[var(--bg-hover)] transition"
            style={{ color: "var(--text-secondary)" }}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable container-responsive body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 pb-6 select-text">
        {children}
      </div>

      {/* Right resize grip */}
      <div
        onPointerDown={startDrag("e")}
        className="absolute top-9 right-0 bottom-3 w-1.5 cursor-ew-resize hover:bg-[var(--accent-soft)]"
      />
      {/* Bottom resize grip */}
      <div
        onPointerDown={startDrag("s")}
        className="absolute left-0 right-3 bottom-0 h-1.5 cursor-ns-resize hover:bg-[var(--accent-soft)]"
      />
      {/* Bottom-right corner resize grip */}
      <div
        onPointerDown={startDrag("se")}
        className="absolute right-0 bottom-0 w-3.5 h-3.5 cursor-nwse-resize"
        style={{
          background:
            "linear-gradient(135deg, transparent 50%, var(--border-strong) 50%, var(--border-strong) 65%, transparent 65%, transparent 80%, var(--accent) 80%)",
        }}
      />
    </div>
  );
};

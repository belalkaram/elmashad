
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface Position {
  top: number;
  left: number;
  width: number;
}

/**
 * Shared open/close logic for filter popovers. The panel is rendered in a portal so it
 * is never clipped by overflow-hidden parents (for example page headers).
 */
export const useFloatingPanel = (panelWidth = 320) => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<Position | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const place = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(panelWidth, window.innerWidth - 16);
    const panelHeight = panelRef.current?.offsetHeight ?? 360;
    const below = rect.bottom + 8;
    const top = below + panelHeight > window.innerHeight - 8 && rect.top - 8 - panelHeight > 8
      ? rect.top - 8 - panelHeight
      : below;
    // Align the panel's right edge with the trigger (the UI is right-to-left by default).
    let left = rect.right - width;
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    setPos({ top, left, width });
  }, [panelWidth]);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const onMove = () => place();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [open, place]);

  return { open, setOpen, pos, triggerRef, panelRef };
};

export const FloatingPanel: React.FC<{
  panelRef: React.RefObject<HTMLDivElement | null>;
  pos: Position | null;
  children: React.ReactNode;
}> = ({ panelRef, pos, children }) => {
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      ref={panelRef}
      style={pos
        ? { top: pos.top, left: pos.left, width: pos.width, maxHeight: `calc(100vh - ${pos.top + 12}px)` }
        : { top: -9999, left: -9999 }}
      className="fixed z-[320] overflow-y-auto rounded-3xl border border-cardAccent bg-[var(--color-surface)] p-4 shadow-2xl animate-fade-in font-cairo"
    >
      {children}
    </div>,
    document.body
  );
};

import React, { useEffect, useRef, useState } from 'react';

/** How long the cashier presses an item to switch it between available and out of stock. */
export const HOLD_MS = 10_000;
/** A press this long is a hold, not a tap: the countdown shows, and letting go early does nothing. */
const HOLD_STARTS_MS = 800;
const MOVE_TOLERANCE_PX = 12;

interface Props {
  className: string;
  available: boolean;
  /** Shown over the tile while it is held, with the seconds left. */
  holdLabel: string;
  onTap: () => void;
  onHold: () => void;
  children: React.ReactNode;
}

/** An item on the sales screen: a tap sells it, a 10-second press switches its availability. */
export const HoldTile: React.FC<Props> = ({ className, available, holdLabel, onTap, onHold, children }) => {
  const [left, setLeft] = useState<number | null>(null);
  const press = useRef<{ x: number; y: number; at: number; timer: number } | null>(null);
  const wasHold = useRef(false);
  const holdRef = useRef(onHold);
  holdRef.current = onHold;

  const stop = () => {
    if (press.current) window.clearInterval(press.current.timer);
    press.current = null;
    setLeft(null);
  };
  useEffect(() => () => { if (press.current) window.clearInterval(press.current.timer); }, []);

  const start = (e: React.PointerEvent) => {
    wasHold.current = false;
    if (e.button !== 0 || !e.isPrimary) return;
    stop();
    const at = Date.now();
    const timer = window.setInterval(() => {
      const held = Date.now() - at;
      if (held < HOLD_STARTS_MS) return;
      wasHold.current = true;
      if (held < HOLD_MS) return setLeft(Math.ceil((HOLD_MS - held) / 1000));
      stop();
      navigator.vibrate?.(200);
      holdRef.current();
    }, 100);
    press.current = { x: e.clientX, y: e.clientY, at, timer };
  };

  return (
    <button
      type="button"
      className={`pos-tile ${className} ${available ? '' : 'is-out'}`}
      aria-disabled={!available}
      onPointerDown={start}
      onPointerMove={e => {
        const p = press.current;
        if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOVE_TOLERANCE_PX) stop();
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={e => e.preventDefault()}
      onClick={() => {
        if (wasHold.current) { wasHold.current = false; return; }
        onTap();
      }}
    >
      {children}
      {left !== null && (
        <span className="pos-hold" style={{ '--hold': 1 - left / (HOLD_MS / 1000) } as React.CSSProperties}>
          <strong>{left}</strong>
          <span>{holdLabel}</span>
        </span>
      )}
    </button>
  );
};

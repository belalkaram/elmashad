import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Users,
  Sun,
  Home,
  Crown,
  Coffee,
  ChefHat,
  DoorOpen,
  Minus,
  Move,
  Maximize2,
  Clock,
  Receipt,
} from 'lucide-react';
import type { CustomerOrder, Floor, FloorZone, FloorZoneKind, Table } from '../../types';
import { hasTab, linesTotal, tabLines } from '../../features/pos/tableTabs';

export interface FloorPlanCanvasProps {
  floor: Floor;
  tables: Table[];
  customerOrders?: CustomerOrder[];
  currency: string;
  ar: boolean;
  editMode?: boolean;
  snapToGrid?: boolean;
  gridSize?: number;
  areaFilter?: 'all' | 'indoor' | 'outdoor';
  selectedTableId?: string | null;
  selectedZoneId?: string | null;
  activeTableId?: string | null;
  onSelectTable?: (table: Table) => void;
  onSelectZone?: (zone: FloorZone | null) => void;
  onTableChange?: (tableId: string, patch: Partial<Table>) => void;
  onZoneChange?: (zoneId: string, patch: Partial<FloorZone>) => void;
  onCanvasClick?: () => void;
}

export const ZONE_META: Record<
  FloorZoneKind,
  {
    labelAr: string;
    labelEn: string;
    bgClass: string;
    borderClass: string;
    badgeClass: string;
    icon: typeof Home;
    isLandmark?: boolean;
  }
> = {
  indoor: {
    labelAr: 'صالة داخلية (Indoor)',
    labelEn: 'Indoor Hall',
    bgClass: 'bg-sky-500/[0.06]',
    borderClass: 'border-sky-400/35 border-dashed',
    badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-400/30',
    icon: Home,
  },
  outdoor: {
    labelAr: 'تراس خارجي (Outdoor)',
    labelEn: 'Outdoor Terrace',
    bgClass: 'bg-emerald-500/[0.07]',
    borderClass: 'border-emerald-400/40 border-dashed',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30',
    icon: Sun,
  },
  vip: {
    labelAr: 'منطقة VIP',
    labelEn: 'VIP Lounge',
    bgClass: 'bg-amber-500/[0.08]',
    borderClass: 'border-amber-400/45 border-dashed',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-400/30',
    icon: Crown,
  },
  bar: {
    labelAr: 'البار / الكاشير',
    labelEn: 'Bar / Counter',
    bgClass: 'bg-amber-900/30',
    borderClass: 'border-amber-500/50 border-solid',
    badgeClass: 'bg-amber-500/25 text-amber-200 border-amber-400/40',
    icon: Coffee,
    isLandmark: true,
  },
  kitchen: {
    labelAr: 'المطبخ',
    labelEn: 'Kitchen',
    bgClass: 'bg-rose-900/25',
    borderClass: 'border-rose-400/45 border-solid',
    badgeClass: 'bg-rose-500/25 text-rose-200 border-rose-400/40',
    icon: ChefHat,
    isLandmark: true,
  },
  entrance: {
    labelAr: 'المدخل',
    labelEn: 'Entrance',
    bgClass: 'bg-indigo-500/15',
    borderClass: 'border-indigo-400/50 border-solid',
    badgeClass: 'bg-indigo-500/25 text-indigo-200 border-indigo-400/40',
    icon: DoorOpen,
    isLandmark: true,
  },
  divider: {
    labelAr: 'حائط / فاصل',
    labelEn: 'Wall / Divider',
    bgClass: 'bg-background/80',
    borderClass: 'border-cardAccent border-solid',
    badgeClass: 'bg-background/80 text-textPrimary border-cardAccent',
    icon: Minus,
    isLandmark: true,
  },
};

export function getAutoPosition(index: number, canvasWidth: number): { x: number; y: number } {
  const cols = Math.max(2, Math.floor((canvasWidth - 60) / 170));
  const col = index % cols;
  const row = Math.floor(index / cols);
  return {
    x: 44 + col * 168,
    y: 72 + row * 148,
  };
}

function getTableQrOrders(tableName: string, customerOrders: CustomerOrder[]): CustomerOrder[] {
  const norm = tableName.trim().toLowerCase();
  return customerOrders.filter(
    o =>
      (o.status === 'pending' || o.status === 'accepted') &&
      (o.tableNumber.trim().toLowerCase() === norm ||
        o.tableNumber.trim() === tableName.replace(/^T-/i, '').trim() ||
        `t-${o.tableNumber.trim().toLowerCase()}` === norm)
  );
}

/** Render Odoo-style chairs around the perimeter of a table based on seat capacity. */
const TableChairs: React.FC<{
  capacity: number;
  shape: 'square' | 'rect' | 'round';
  width: number;
  height: number;
  accentClass: string;
}> = ({ capacity, shape, width, height, accentClass }) => {
  const seats = Math.max(1, Math.min(16, capacity || 4));
  const chairs: React.ReactNode[] = [];

  if (shape === 'round') {
    const rx = width / 2 + 7;
    const ry = height / 2 + 7;
    for (let i = 0; i < seats; i++) {
      const angle = (2 * Math.PI * i) / seats - Math.PI / 2;
      const cx = width / 2 + rx * Math.cos(angle);
      const cy = height / 2 + ry * Math.sin(angle);
      const deg = (angle * 180) / Math.PI + 90;
      chairs.push(
        <span
          key={i}
          className={`pointer-events-none absolute w-5 h-2 rounded-full border ${accentClass}`}
          style={{
            left: cx - 10,
            top: cy - 4,
            transform: `rotate(${deg}deg)`,
          }}
        />
      );
    }
    return <>{chairs}</>;
  }

  // Rect / Square: place chairs on top, bottom, and optionally left/right
  let leftSeats = 0;
  let rightSeats = 0;
  let remaining = seats;
  if (seats >= 4 && width >= height * 0.85) {
    leftSeats = seats >= 6 ? 1 : 0;
    rightSeats = seats >= 6 ? 1 : 0;
    remaining = seats - leftSeats - rightSeats;
  }
  const topSeats = Math.ceil(remaining / 2);
  const bottomSeats = Math.floor(remaining / 2);

  for (let i = 0; i < topSeats; i++) {
    const x = ((i + 1) / (topSeats + 1)) * width;
    chairs.push(
      <span
        key={`t-${i}`}
        className={`pointer-events-none absolute h-2 w-6 rounded-t-full border ${accentClass}`}
        style={{ left: x - 12, top: -9 }}
      />
    );
  }
  for (let i = 0; i < bottomSeats; i++) {
    const x = ((i + 1) / (bottomSeats + 1)) * width;
    chairs.push(
      <span
        key={`b-${i}`}
        className={`pointer-events-none absolute h-2 w-6 rounded-b-full border ${accentClass}`}
        style={{ left: x - 12, bottom: -9 }}
      />
    );
  }
  for (let i = 0; i < leftSeats; i++) {
    const y = ((i + 1) / (leftSeats + 1)) * height;
    chairs.push(
      <span
        key={`l-${i}`}
        className={`pointer-events-none absolute w-2 h-6 rounded-l-full border ${accentClass}`}
        style={{ left: -9, top: y - 12 }}
      />
    );
  }
  for (let i = 0; i < rightSeats; i++) {
    const y = ((i + 1) / (rightSeats + 1)) * height;
    chairs.push(
      <span
        key={`r-${i}`}
        className={`pointer-events-none absolute w-2 h-6 rounded-r-full border ${accentClass}`}
        style={{ right: -9, top: y - 12 }}
      />
    );
  }

  return <>{chairs}</>;
};

export const FloorPlanCanvas: React.FC<FloorPlanCanvasProps> = ({
  floor,
  tables,
  customerOrders = [],
  currency,
  ar,
  editMode = false,
  snapToGrid = true,
  gridSize = 20,
  areaFilter = 'all',
  selectedTableId = null,
  selectedZoneId = null,
  activeTableId = null,
  onSelectTable,
  onSelectZone,
  onTableChange,
  onZoneChange,
  onCanvasClick,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [availW, setAvailW] = useState(0);
  // null = fit the whole floor to the screen; a number = the user's own zoom.
  const [zoom, setZoom] = useState<number | null>(null);

  const canvasW = floor.width || 1000;
  const canvasH = floor.height || 640;

  // Tables placed outside the floor's own size (old data, resized floor) used to be cut off. The visible area grows to include them.
  const extent = useMemo(() => {
    let w = canvasW;
    let h = canvasH;
    tables.forEach((t, idx) => {
      const auto = getAutoPosition(idx, canvasW);
      const shape = t.shape || 'rect';
      const tw = t.width || (shape === 'round' || shape === 'square' ? 110 : 130);
      const th = t.height || (shape === 'round' || shape === 'square' ? 110 : 96);
      w = Math.max(w, (t.x != null ? t.x : auto.x) + tw + 24);
      h = Math.max(h, (t.y != null ? t.y : auto.y) + th + 24);
    });
    return { w, h };
  }, [tables, canvasW, canvasH]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setAvailW(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitScale = availW > 0 ? Math.min(1.15, Math.max(0.2, (availW - 24) / extent.w)) : 1;
  const scale = zoom ?? fitScale;
  const zoomBy = (factor: number) => setZoom(Math.min(2, Math.max(0.2, +(scale * factor).toFixed(3))));

  // Drag the empty floor to move around (mouse/pen); touch screens scroll natively.
  const panRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const [panning, setPanning] = useState(false);
  const onPanDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editMode || e.pointerType === 'touch' || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, [data-table-card]')) return;
    const el = containerRef.current;
    if (!el) return;
    panRef.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
    setPanning(true);
  };
  const onPanMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = panRef.current;
    const el = containerRef.current;
    if (!p || !el) return;
    el.scrollLeft = p.left - (e.clientX - p.x);
    el.scrollTop = p.top - (e.clientY - p.y);
  };
  const onPanEnd = () => { panRef.current = null; setPanning(false); };

  const snap = (v: number) => (snapToGrid ? Math.round(v / gridSize) * gridSize : Math.round(v));

  // Drag / Resize state
  const dragRef = useRef<{
    kind: 'table-move' | 'table-resize' | 'zone-move' | 'zone-resize';
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    moved: boolean;
  } | null>(null);

  const detectZoneArea = (cx: number, cy: number): 'indoor' | 'outdoor' | null => {
    for (const z of floor.zones || []) {
      if (z.kind !== 'indoor' && z.kind !== 'outdoor') continue;
      if (cx >= z.x && cx <= z.x + z.width && cy >= z.y && cy <= z.y + z.height) {
        return z.kind;
      }
    }
    return null;
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = (e.clientX - d.startClientX) / scale;
    const dy = (e.clientY - d.startClientY) / scale;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) d.moved = true;

    if (d.kind === 'table-move' && onTableChange) {
      const nx = Math.max(8, Math.min(canvasW - d.origW - 8, snap(d.origX + dx)));
      const ny = Math.max(8, Math.min(canvasH - d.origH - 8, snap(d.origY + dy)));
      const detected = detectZoneArea(nx + d.origW / 2, ny + d.origH / 2);
      onTableChange(d.id, {
        x: nx,
        y: ny,
        ...(detected ? { areaType: detected } : {}),
      });
    } else if (d.kind === 'table-resize' && onTableChange) {
      const nw = Math.max(72, Math.min(340, snap(d.origW + dx)));
      const nh = Math.max(72, Math.min(300, snap(d.origH + dy)));
      onTableChange(d.id, { width: nw, height: nh });
    } else if (d.kind === 'zone-move' && onZoneChange) {
      const nx = Math.max(4, Math.min(canvasW - d.origW - 4, snap(d.origX + dx)));
      const ny = Math.max(4, Math.min(canvasH - d.origH - 4, snap(d.origY + dy)));
      onZoneChange(d.id, { x: nx, y: ny });
    } else if (d.kind === 'zone-resize' && onZoneChange) {
      const nw = Math.max(40, Math.min(canvasW - d.origX - 4, snap(d.origW + dx)));
      const nh = Math.max(16, Math.min(canvasH - d.origY - 4, snap(d.origH + dy)));
      onZoneChange(d.id, { width: nw, height: nh });
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const positionedTables = useMemo(() => {
    return tables.map((t, idx) => {
      const auto = getAutoPosition(idx, canvasW);
      const shape = t.shape || 'rect';
      const w = t.width || (shape === 'round' || shape === 'square' ? 110 : 130);
      const h = t.height || (shape === 'round' || shape === 'square' ? 110 : 96);
      return {
        table: t,
        x: t.x != null ? t.x : auto.x,
        y: t.y != null ? t.y : auto.y,
        w,
        h,
        shape,
        rotation: t.rotation || 0,
        areaType: t.areaType || 'indoor',
      };
    });
  }, [tables, canvasW]);

  const visibleZones = useMemo(() => {
    const zones = floor.zones || [];
    if (areaFilter === 'all') return zones;
    return zones.filter(z => z.kind === areaFilter || ZONE_META[z.kind]?.isLandmark || z.kind === 'vip');
  }, [floor.zones, areaFilter]);

  return (
    <div className="relative min-w-0">
      <div className="absolute top-3 end-3 z-20 flex items-center gap-1 rounded-2xl border border-cardAccent bg-surface/95 p-1 shadow-lg" dir="ltr">
        <button type="button" onClick={() => zoomBy(1 / 1.2)} aria-label={ar ? 'تصغير' : 'Zoom out'} className="h-9 w-9 rounded-xl text-lg font-black text-textPrimary hover:bg-background">−</button>
        <button type="button" onClick={() => setZoom(null)} aria-label={ar ? 'ملاءمة الشاشة' : 'Fit to screen'} className="h-9 min-w-[56px] rounded-xl px-2 text-xs font-black text-textPrimary hover:bg-background">
          {zoom === null ? (ar ? 'ملاءمة' : 'Fit') : `${Math.round(scale * 100)}%`}
        </button>
        <button type="button" onClick={() => zoomBy(1.2)} aria-label={ar ? 'تكبير' : 'Zoom in'} className="h-9 w-9 rounded-xl text-lg font-black text-textPrimary hover:bg-background">+</button>
      </div>
    <div
      ref={containerRef}
      onPointerDown={onPanDown}
      onPointerMove={onPanMove}
      onPointerUp={onPanEnd}
      onPointerLeave={onPanEnd}
      className={`w-full overflow-auto custom-scrollbar rounded-[28px] border border-cardAccent bg-background/80 p-3 shadow-inner max-h-[75vh] ${!editMode ? (panning ? 'cursor-grabbing' : 'cursor-grab') : ''}`}
      style={{ touchAction: editMode ? 'none' : 'pan-x pan-y pinch-zoom' }}
    >
      <div
        className="relative select-none"
        style={{
          width: extent.w * scale,
          height: extent.h * scale,
          margin: extent.w * scale < availW - 24 ? '0 auto' : undefined,
        }}
      >
        <div
          dir="ltr"
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onClick={() => {
            if (onCanvasClick) onCanvasClick();
          }}
          className="relative origin-top-left rounded-[22px] border border-cardAccent overflow-hidden shadow-2xl"
          style={{
            width: extent.w,
            height: extent.h,
            transform: `scale(${scale})`,
            backgroundColor: floor.bgColor || undefined,
            backgroundImage: editMode
              ? `radial-gradient(circle, rgba(255,255,255,0.14) 1px, transparent 1px)`
              : `radial-gradient(circle, rgba(255,255,255,0.05) 1px, transparent 1px)`,
            backgroundSize: `${gridSize}px ${gridSize}px`,
            touchAction: editMode ? 'none' : 'auto',
          }}
        >
          {/* Zones & Landmarks */}
          {visibleZones.map(zone => {
            const meta = ZONE_META[zone.kind] || ZONE_META.indoor;
            const Icon = meta.icon;
            const isSelected = editMode && selectedZoneId === zone.id;
            return (
              <div
                key={zone.id}
                onClick={e => {
                  if (!editMode) return;
                  e.stopPropagation();
                  onSelectZone?.(zone);
                }}
                onPointerDown={e => {
                  if (!editMode) return;
                  e.stopPropagation();
                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  onSelectZone?.(zone);
                  dragRef.current = {
                    kind: 'zone-move',
                    id: zone.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origX: zone.x,
                    origY: zone.y,
                    origW: zone.width,
                    origH: zone.height,
                    moved: false,
                  };
                }}
                className={`absolute rounded-2xl border-2 transition-colors ${meta.bgClass} ${meta.borderClass} ${
                  editMode ? 'cursor-move hover:border-primary/70' : 'pointer-events-none'
                } ${isSelected ? 'ring-2 ring-primary border-primary z-10' : 'z-0'}`}
                style={{
                  left: zone.x,
                  top: zone.y,
                  width: zone.width,
                  height: zone.height,
                  backgroundColor: zone.color ? `${zone.color}1f` : undefined,
                  borderColor: zone.color || undefined,
                }}
              >
                <div
                  dir={ar ? 'rtl' : 'ltr'}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 m-2 rounded-xl text-[11px] font-black border backdrop-blur-sm ${meta.badgeClass}`}
                >
                  <Icon size={12} />
                  <span>{ar ? zone.labelAr : zone.labelEn}</span>
                </div>

                {editMode && isSelected && (
                  <button
                    type="button"
                    aria-label={ar ? 'تغيير حجم المنطقة' : 'Resize zone'}
                    onPointerDown={e => {
                      e.stopPropagation();
                      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                      dragRef.current = {
                        kind: 'zone-resize',
                        id: zone.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: zone.x,
                        origY: zone.y,
                        origW: zone.width,
                        origH: zone.height,
                        moved: false,
                      };
                    }}
                    className="absolute -bottom-2.5 -right-2.5 w-6 h-6 rounded-full bg-primary text-background flex items-center justify-center shadow-lg cursor-nwse-resize"
                  >
                    <Maximize2 size={11} />
                  </button>
                )}
              </div>
            );
          })}

          {/* Tables */}
          {positionedTables.map(({ table, x, y, w, h, shape, rotation, areaType }) => {
            const dimmed = areaFilter !== 'all' && areaType !== areaFilter;
            const open = hasTab(table);
            const openLines = open ? tabLines(table) : [];
            const openTotal = open ? linesTotal(openLines) : 0;
            const qrOrders = getTableQrOrders(table.name, customerOrders);
            const hasPendingQr = qrOrders.some(o => o.status === 'pending');
            const isSelected = selectedTableId === table.id || activeTableId === table.id;

            let surfaceClass = 'bg-surface/95 border-cardAccent hover:border-primary/60 text-textPrimary';
            let chairClass = 'bg-surface border-cardAccent';
            let statusDot = 'bg-emerald-400';

            if (hasPendingQr) {
              surfaceClass = 'bg-orange-500/20 border-orange-400 text-textPrimary shadow-[0_0_24px_rgba(249,115,22,0.35)]';
              chairClass = 'bg-orange-500/40 border-orange-400/60';
              statusDot = 'bg-orange-400 animate-ping';
            } else if (open) {
              surfaceClass = 'bg-primary/20 border-primary text-textPrimary shadow-[0_0_22px_rgba(245,158,11,0.28)]';
              chairClass = 'bg-primary/40 border-primary/70';
              statusDot = 'bg-primary';
            } else if (table.status === 'reserved') {
              surfaceClass = 'bg-sky-500/20 border-sky-400 text-textPrimary';
              chairClass = 'bg-sky-500/35 border-sky-400/60';
              statusDot = 'bg-sky-400';
            }

            const shapeRadius = shape === 'round' ? 'rounded-full' : 'rounded-2xl';

            return (
              <div
                key={table.id}
                role="button"
                tabIndex={0}
                aria-label={`${table.name} (${table.capacity})`}
                onKeyDown={e => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectTable?.(table);
                  }
                }}
                data-table-card
                onClick={e => {
                  e.stopPropagation();
                  if (dragRef.current?.moved) return;
                  onSelectTable?.(table);
                }}
                onPointerDown={e => {
                  if (!editMode) return;
                  e.stopPropagation();
                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  onSelectTable?.(table);
                  dragRef.current = {
                    kind: 'table-move',
                    id: table.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origX: x,
                    origY: y,
                    origW: w,
                    origH: h,
                    moved: false,
                  };
                }}
                className={`absolute z-20 transition-opacity ${dimmed ? 'opacity-20 pointer-events-none' : 'opacity-100'} ${
                  editMode ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer hover:scale-[1.03] transition-transform'
                }`}
                style={{
                  left: x,
                  top: y,
                  width: w,
                  height: h,
                }}
              >
                <div
                  className="relative w-full h-full"
                  style={{
                    transform: rotation ? `rotate(${rotation}deg)` : undefined,
                  }}
                >
                  <TableChairs
                    capacity={table.capacity}
                    shape={shape}
                    width={w}
                    height={h}
                    accentClass={chairClass}
                  />

                  <div
                    dir={ar ? 'rtl' : 'ltr'}
                    className={`w-full h-full border-2 flex flex-col items-center justify-center px-2 py-1.5 text-center backdrop-blur-md transition-all ${shapeRadius} ${surfaceClass} ${
                      isSelected ? 'ring-4 ring-primary/50 border-primary' : ''
                    }`}
                    style={{
                      borderColor: !open && !hasPendingQr && table.color ? table.color : undefined,
                      backgroundColor: !open && !hasPendingQr && table.color ? `${table.color}24` : undefined,
                    }}
                  >
                    {/* Top micro status + area indicator */}
                    <div className="flex items-center justify-center gap-1.5 mb-0.5">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${statusDot}`} />
                      <span className="text-[10px] font-bold text-secondary flex items-center gap-0.5">
                        {areaType === 'outdoor' ? <Sun size={10} className="text-emerald-400" /> : <Home size={10} className="text-sky-400" />}
                        <Users size={10} />
                        {table.capacity}
                      </span>
                    </div>

                    {/* Table Name */}
                    <div className="text-base font-black leading-tight truncate max-w-full">
                      {table.name}
                    </div>

                    {/* Live Status / Total */}
                    {hasPendingQr ? (
                      <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-500 text-white text-[10px] font-black">
                        <Clock size={10} />
                        <span>QR ({qrOrders.length})</span>
                      </div>
                    ) : open ? (
                      <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary text-background text-[10px] font-black">
                        <Receipt size={10} />
                        <span>{openTotal.toFixed(0)} {currency}</span>
                      </div>
                    ) : (
                      <span className="mt-0.5 text-[10px] font-bold text-emerald-400/90">
                        {ar ? 'متاحة' : 'Free'}
                      </span>
                    )}
                  </div>
                </div>

                {/* Edit Mode Drag & Resize Handles */}
                {editMode && isSelected && (
                  <>
                    <div className="pointer-events-none absolute -top-3 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full bg-primary text-background text-[9px] font-black flex items-center gap-0.5 shadow">
                      <Move size={9} />
                      <span>{x},{y}</span>
                    </div>
                    <button
                      type="button"
                      aria-label={ar ? 'تغيير حجم الطاولة' : 'Resize table'}
                      onPointerDown={e => {
                        e.stopPropagation();
                        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                        dragRef.current = {
                          kind: 'table-resize',
                          id: table.id,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          origX: x,
                          origY: y,
                          origW: w,
                          origH: h,
                          moved: false,
                        };
                      }}
                      className="absolute -bottom-2.5 -right-2.5 w-6 h-6 rounded-full bg-primary text-background flex items-center justify-center shadow-lg cursor-nwse-resize z-30"
                    >
                      <Maximize2 size={11} />
                    </button>
                  </>
                )}
              </div>
            );
          })}

          {/* Empty Floor Hint */}
          {positionedTables.length === 0 && (
            <div
              dir={ar ? 'rtl' : 'ltr'}
              className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-secondary/70"
            >
              <p className="text-base font-black">
                {ar ? 'لا توجد طاولات في هذا الدور بعد' : 'No tables on this floor yet'}
              </p>
              <p className="text-xs font-bold mt-1">
                {ar ? 'اضغط «إضافة طاولة» لإضافتها وترتيبها على المخطط' : 'Click "Add Table" to place tables on this floor'}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
    </div>
  );
};

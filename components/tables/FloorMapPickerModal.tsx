import React, { useMemo, useState } from 'react';
import { Home, Layers, Map as MapIcon, Sun, X } from 'lucide-react';
import type { CustomerOrder, Floor, Table } from '../../types';
import { hasTab } from '../../features/pos/tableTabs';
import { FloorPlanCanvas } from './FloorPlanCanvas';

interface FloorMapPickerModalProps {
  isOpen: boolean;
  ar: boolean;
  currency: string;
  floors: Floor[];
  tables: Table[];
  customerOrders?: CustomerOrder[];
  selectedTableId?: string;
  onSelect: (table: Table) => void;
  onClose: () => void;
}

const FALLBACK_FLOOR: Floor = {
  id: 'floor-ground',
  nameAr: 'الدور الأرضي',
  nameEn: 'Ground Floor',
  sortOrder: 0,
  areaType: 'mixed',
  width: 1000,
  height: 640,
  bgColor: null,
  zones: [],
};

export const FloorMapPickerModal: React.FC<FloorMapPickerModalProps> = ({
  isOpen,
  ar,
  currency,
  floors,
  tables,
  customerOrders = [],
  selectedTableId,
  onSelect,
  onClose,
}) => {
  const effectiveFloors = useMemo(
    () => (floors.length > 0 ? floors : [FALLBACK_FLOOR]),
    [floors]
  );

  const initialFloorId = useMemo(() => {
    const current = tables.find(t => t.id === selectedTableId);
    if (current?.floorId && effectiveFloors.some(f => f.id === current.floorId)) {
      return current.floorId;
    }
    return effectiveFloors[0].id;
  }, [effectiveFloors, tables, selectedTableId]);

  const [activeFloorId, setActiveFloorId] = useState(initialFloorId);
  const [areaFilter, setAreaFilter] = useState<'all' | 'indoor' | 'outdoor'>('all');

  if (!isOpen) return null;

  const activeFloor = effectiveFloors.find(f => f.id === activeFloorId) || effectiveFloors[0];
  const defaultFloorId = effectiveFloors[0].id;
  const floorTables = tables.filter(t => (t.floorId || defaultFloorId) === activeFloor.id);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-md p-3 sm:p-5 font-cairo"
      onClick={onClose}
    >
      <div
        className="bg-surface border border-cardAccent rounded-[28px] w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-cardAccent">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
              <MapIcon size={18} />
            </div>
            <div>
              <h3 className="text-base font-black text-textPrimary">
                {ar ? 'اختر الطاولة من مخطط الصالة' : 'Pick Table from Floor Plan'}
              </h3>
              <p className="text-xs font-bold text-secondary">
                {ar ? 'اضغط على أي طاولة لتحديدها في الفاتورة الحالية' : 'Click any table to attach it to the current order'}
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label={ar ? 'إغلاق' : 'Close'}
            onClick={onClose}
            className="p-2 rounded-xl bg-background border border-cardAccent text-secondary hover:text-textPrimary"
          >
            <X size={18} />
          </button>
        </div>

        {/* Floor Tabs & Area Filter */}
        <div className="px-5 py-3 border-b border-cardAccent flex flex-wrap items-center justify-between gap-2 bg-background/40">
          <div className="flex flex-wrap items-center gap-1.5">
            <Layers size={14} className="text-primary" />
            {effectiveFloors.map(fl => {
              const isActive = fl.id === activeFloor.id;
              const flTables = tables.filter(t => (t.floorId || defaultFloorId) === fl.id);
              const openCount = flTables.filter(hasTab).length;
              return (
                <button
                  key={fl.id}
                  type="button"
                  onClick={() => setActiveFloorId(fl.id)}
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black border transition-all ${
                    isActive
                      ? 'bg-primary text-background border-primary'
                      : 'bg-surface text-textPrimary border-cardAccent hover:border-primary/40'
                  }`}
                >
                  <span>{ar ? fl.nameAr : fl.nameEn}</span>
                  <span className="opacity-75">({flTables.length})</span>
                  {openCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-md bg-amber-500 text-background text-[10px]">
                      {openCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="inline-flex rounded-xl bg-surface border border-cardAccent p-1">
            {(
              [
                { id: 'all', ar: 'الكل', en: 'All', icon: null },
                { id: 'indoor', ar: 'داخلي', en: 'Indoor', icon: Home },
                { id: 'outdoor', ar: 'خارجي', en: 'Outdoor', icon: Sun },
              ] as const
            ).map(opt => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAreaFilter(opt.id)}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-black ${
                    areaFilter === opt.id ? 'bg-primary/20 text-primary' : 'text-secondary hover:text-textPrimary'
                  }`}
                >
                  {Icon && <Icon size={12} />}
                  <span>{ar ? opt.ar : opt.en}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Canvas */}
        <div className="p-4 overflow-y-auto flex-1">
          <FloorPlanCanvas
            floor={activeFloor}
            tables={floorTables}
            customerOrders={customerOrders}
            currency={currency}
            ar={ar}
            areaFilter={areaFilter}
            activeTableId={selectedTableId || null}
            onSelectTable={table => {
              onSelect(table);
              onClose();
            }}
          />
        </div>
      </div>
    </div>
  );
};

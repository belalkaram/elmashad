import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus,
  Users,
  Utensils,
  X,
  Check,
  ArrowRight,
  ShoppingBag,
  Phone,
  Pencil,
  Save,
  LayoutGrid,
  Map as MapIcon,
  Sun,
  Home,
  Layers,
  RotateCw,
  Trash2,
  Copy,
  Grid,
  Sparkles,
  Settings2,
  Square,
  RectangleHorizontal,
  Circle,
} from 'lucide-react';
import { useData } from '../context/DataContext';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { hasTab, linesTotal, tabLines } from '../features/pos/tableTabs';
import { useCartStore } from '../store/cartStore';
import { useToastStore } from '../store/toastStore';
import { api } from '../services/api';
import {
  calculateLineTotal,
  calculateLineUnitPrice,
  convertCustomerOrderToCartItems,
} from '../features/pos/pricing.mjs';
import { Button } from '../components/ui/Atoms';
import { Modal } from '../components/ui/Modal';
import {
  FloorPlanCanvas,
  ZONE_META,
  getAutoPosition,
} from '../components/tables/FloorPlanCanvas';
import type {
  Floor,
  FloorAreaType,
  FloorZone,
  FloorZoneKind,
  Table,
  TableAreaType,
  TableShape,
} from '../types';

const DEFAULT_FALLBACK_FLOOR: Floor = {
  id: 'floor-ground',
  nameAr: 'الدور الأرضي',
  nameEn: 'Ground Floor',
  sortOrder: 0,
  areaType: 'mixed',
  width: 1000,
  height: 640,
  bgColor: null,
  zones: [
    {
      id: 'zone-indoor-main',
      labelAr: 'الصالة الداخلية (Indoor)',
      labelEn: 'Indoor Hall',
      kind: 'indoor',
      x: 24,
      y: 24,
      width: 580,
      height: 590,
    },
    {
      id: 'zone-outdoor-terrace',
      labelAr: 'التراس الخارجي (Outdoor)',
      labelEn: 'Outdoor Terrace',
      kind: 'outdoor',
      x: 628,
      y: 24,
      width: 348,
      height: 590,
    },
  ],
};

const TABLE_COLORS = [
  { id: null, labelAr: 'افتراضي', labelEn: 'Default', hex: '' },
  { id: '#38bdf8', labelAr: 'أزرق', labelEn: 'Sky', hex: '#38bdf8' },
  { id: '#10b981', labelAr: 'أخضر', labelEn: 'Emerald', hex: '#10b981' },
  { id: '#f59e0b', labelAr: 'كهرماني', labelEn: 'Amber', hex: '#f59e0b' },
  { id: '#a855f7', labelAr: 'بنفسجي', labelEn: 'Purple', hex: '#a855f7' },
  { id: '#f43f5e', labelAr: 'وردي', labelEn: 'Rose', hex: '#f43f5e' },
];

const CANVAS_PRESETS = [
  { id: 'compact', labelAr: 'مضغوط (840×540)', labelEn: 'Compact (840×540)', w: 840, h: 540 },
  { id: 'standard', labelAr: 'قياسي (1000×640)', labelEn: 'Standard (1000×640)', w: 1000, h: 640 },
  { id: 'wide', labelAr: 'واسع (1240×720)', labelEn: 'Wide (1240×720)', w: 1240, h: 720 },
];

const Tables: React.FC = () => {
  const {
    tables,
    addTable,
    deleteTable,
    saveTablesLayout,
    floors,
    addFloor,
    updateFloor,
    deleteFloor,
    customerOrders,
    refreshCustomerOrders,
    refreshTables,
    refreshFloors,
    settings,
    menuItems,
  } = useData();
  const { language } = useLanguage();
  const { userRole } = useAuth();
  const ar = language === 'ar';
  const isAdmin = userRole !== 'cashier';
  const currency = ar ? settings.currencyAr : settings.currencyEn;
  const navigate = useNavigate();
  const { addToast } = useToastStore();
  const { clearCart, addToCart } = useCartStore();

  // View & Floor state
  const effectiveFloors = useMemo(
    () => (floors.length > 0 ? floors : [DEFAULT_FALLBACK_FLOOR]),
    [floors]
  );
  const [activeFloorId, setActiveFloorId] = useState<string>('floor-ground');
  const [viewMode, setViewMode] = useState<'plan' | 'grid'>('plan');
  const [areaFilter, setAreaFilter] = useState<'all' | 'indoor' | 'outdoor'>('all');

  // Edit mode state
  const [editMode, setEditMode] = useState(false);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [draftTables, setDraftTables] = useState<Table[]>([]);
  const [draftZones, setDraftZones] = useState<FloorZone[]>([]);
  const [dirty, setDirty] = useState(false);
  const [savingLayout, setSavingLayout] = useState(false);
  const [selectedEditTableId, setSelectedEditTableId] = useState<string | null>(null);
  const [selectedEditZoneId, setSelectedEditZoneId] = useState<string | null>(null);

  // Modals
  const [showAddTable, setShowAddTable] = useState(false);
  const [newTableName, setNewTableName] = useState('');
  const [newTableCap, setNewTableCap] = useState(4);
  const [newTableArea, setNewTableArea] = useState<TableAreaType>('indoor');
  const [newTableShape, setNewTableShape] = useState<TableShape>('rect');

  const [floorModalMode, setFloorModalMode] = useState<'create' | 'edit' | null>(null);
  const [floorForm, setFloorForm] = useState({
    id: '',
    nameAr: '',
    nameEn: '',
    areaType: 'mixed' as FloorAreaType,
    width: 1000,
    height: 640,
    template: 'mixed' as 'mixed' | 'indoor' | 'outdoor' | 'blank',
  });

  const [selectedQrTable, setSelectedQrTable] = useState<Table | null>(null);

  // Keep activeFloorId valid
  useEffect(() => {
    if (!effectiveFloors.some(f => f.id === activeFloorId)) {
      setActiveFloorId(effectiveFloors[0].id);
    }
  }, [effectiveFloors, activeFloorId]);

  const activeFloor = useMemo(
    () => effectiveFloors.find(f => f.id === activeFloorId) || effectiveFloors[0],
    [effectiveFloors, activeFloorId]
  );

  // Live polling (paused during editMode so dragging doesn't get overwritten)
  useEffect(() => {
    if (editMode) return;
    const refresh = () => {
      void refreshCustomerOrders();
      void refreshTables();
    };
    refresh();
    void refreshFloors();
    const interval = setInterval(refresh, 4000);
    return () => clearInterval(interval);
  }, [editMode, refreshCustomerOrders, refreshTables, refreshFloors]);

  const currentTables = editMode ? draftTables : tables;
  const currentFloorObj: Floor = useMemo(
    () => (editMode ? { ...activeFloor, zones: draftZones } : activeFloor),
    [activeFloor, draftZones, editMode]
  );

  const floorTables = useMemo(() => {
    const defaultId = effectiveFloors[0]?.id || 'floor-ground';
    return currentTables.filter(t => (t.floorId || defaultId) === activeFloor.id);
  }, [currentTables, activeFloor.id, effectiveFloors]);

  const filteredGridTables = useMemo(() => {
    if (areaFilter === 'all') return floorTables;
    return floorTables.filter(t => (t.areaType || 'indoor') === areaFilter);
  }, [floorTables, areaFilter]);

  const getTableOrders = (tableName: string) => {
    const norm = tableName.trim().toLowerCase();
    return customerOrders.filter(
      o =>
        (o.status === 'pending' || o.status === 'accepted') &&
        (o.tableNumber.trim().toLowerCase() === norm ||
          o.tableNumber.trim() === tableName.replace(/^T-/i, '').trim() ||
          `t-${o.tableNumber.trim().toLowerCase()}` === norm)
    );
  };

  // Summary stats for active floor
  const floorStats = useMemo(() => {
    let openCount = 0;
    let qrPending = 0;
    let indoorCount = 0;
    let outdoorCount = 0;
    for (const t of floorTables) {
      if (hasTab(t)) openCount++;
      if (getTableOrders(t.name).some(o => o.status === 'pending')) qrPending++;
      if ((t.areaType || 'indoor') === 'outdoor') outdoorCount++;
      else indoorCount++;
    }
    return {
      total: floorTables.length,
      open: openCount,
      available: Math.max(0, floorTables.length - openCount),
      qrPending,
      indoor: indoorCount,
      outdoor: outdoorCount,
    };
  }, [floorTables, customerOrders]);

  // Enter / Exit Edit Mode
  const enterEditMode = () => {
    const normalized = tables.map((t, idx) => {
      const auto = getAutoPosition(idx, activeFloor.width || 1000);
      return {
        ...t,
        floorId: t.floorId || effectiveFloors[0].id,
        areaType: t.areaType || 'indoor',
        shape: t.shape || 'rect',
        x: t.x != null ? t.x : auto.x,
        y: t.y != null ? t.y : auto.y,
        width: t.width || (t.shape === 'round' || t.shape === 'square' ? 110 : 130),
        height: t.height || (t.shape === 'round' || t.shape === 'square' ? 110 : 96),
        rotation: t.rotation || 0,
      };
    });
    setDraftTables(normalized);
    setDraftZones([...(activeFloor.zones || [])]);
    setSelectedEditTableId(null);
    setSelectedEditZoneId(null);
    setDirty(false);
    setViewMode('plan');
    setEditMode(true);
  };

  const cancelEditMode = () => {
    setEditMode(false);
    setDirty(false);
    setSelectedEditTableId(null);
    setSelectedEditZoneId(null);
  };

  const switchFloor = async (floorId: string) => {
    if (floorId === activeFloor.id) return;
    if (editMode && dirty) {
      await handleSaveLayout();
    }
    setActiveFloorId(floorId);
    const nextFloor = effectiveFloors.find(f => f.id === floorId);
    if (editMode && nextFloor) {
      setDraftZones([...(nextFloor.zones || [])]);
      setSelectedEditTableId(null);
      setSelectedEditZoneId(null);
    }
  };

  const handleDraftTableChange = (tableId: string, patch: Partial<Table>) => {
    setDraftTables(prev => prev.map(t => (t.id === tableId ? { ...t, ...patch } : t)));
    setDirty(true);
  };

  const handleDraftZoneChange = (zoneId: string, patch: Partial<FloorZone>) => {
    setDraftZones(prev => prev.map(z => (z.id === zoneId ? { ...z, ...patch } : z)));
    setDirty(true);
  };

  const handleAddZone = (kind: FloorZoneKind) => {
    const meta = ZONE_META[kind];
    const isDivider = kind === 'divider';
    const isLandmark = Boolean(meta.isLandmark);
    const newZone: FloorZone = {
      id: `zone-${Date.now()}`,
      labelAr: meta.labelAr,
      labelEn: meta.labelEn,
      kind,
      x: 40,
      y: 40,
      width: isDivider ? 260 : isLandmark ? 180 : 340,
      height: isDivider ? 24 : isLandmark ? 100 : 280,
    };
    setDraftZones(prev => [...prev, newZone]);
    setSelectedEditZoneId(newZone.id);
    setSelectedEditTableId(null);
    setDirty(true);
  };

  const handleDeleteZone = (zoneId: string) => {
    setDraftZones(prev => prev.filter(z => z.id !== zoneId));
    if (selectedEditZoneId === zoneId) setSelectedEditZoneId(null);
    setDirty(true);
  };

  const handleAutoArrange = () => {
    const idsOnFloor = new Set(floorTables.map(t => t.id));
    let idx = 0;
    setDraftTables(prev =>
      prev.map(t => {
        if (!idsOnFloor.has(t.id)) return t;
        const pos = getAutoPosition(idx++, activeFloor.width || 1000);
        return { ...t, x: pos.x, y: pos.y };
      })
    );
    setDirty(true);
  };

  const handleSaveLayout = async () => {
    setSavingLayout(true);
    try {
      const payload = draftTables.map(t => ({
        id: t.id,
        name: t.name,
        capacity: t.capacity,
        x: t.x ?? 40,
        y: t.y ?? 40,
        floorId: t.floorId || activeFloor.id,
        areaType: t.areaType || 'indoor',
        shape: t.shape || 'rect',
        width: t.width || 120,
        height: t.height || 100,
        rotation: t.rotation || 0,
        color: t.color ?? null,
      }));
      await saveTablesLayout(payload);
      if (floors.some(f => f.id === activeFloor.id)) {
        await updateFloor({ ...activeFloor, zones: draftZones });
      }
      setDirty(false);
      setEditMode(false);
      setSelectedEditTableId(null);
      setSelectedEditZoneId(null);
      addToast(ar ? 'تم حفظ مخطط الصالة بنجاح' : 'Floor plan saved successfully', 'success');
    } catch (err: any) {
      addToast(err?.message || (ar ? 'تعذر حفظ المخطط' : 'Failed to save layout'), 'error');
    } finally {
      setSavingLayout(false);
    }
  };

  // Add Table
  const handleAddTable = () => {
    if (!newTableName.trim()) return;
    const pos = getAutoPosition(floorTables.length, activeFloor.width || 1000);
    const isSquareOrRound = newTableShape === 'round' || newTableShape === 'square';
    const created: Table = {
      id: Date.now().toString(),
      name: newTableName.trim(),
      capacity: Math.max(1, newTableCap || 4),
      status: 'available',
      floorId: activeFloor.id,
      areaType: newTableArea,
      shape: newTableShape,
      x: pos.x,
      y: pos.y,
      width: isSquareOrRound ? 110 : 130,
      height: isSquareOrRound ? 110 : 96,
      rotation: 0,
      color: null,
    };
    addTable(created);
    if (editMode) {
      setDraftTables(prev => [...prev, created]);
      setSelectedEditTableId(created.id);
    }
    setShowAddTable(false);
    setNewTableName('');
    addToast(ar ? `تمت إضافة الطاولة ${created.name}` : `Table ${created.name} added`, 'success');
  };

  const handleDuplicateTable = (src: Table) => {
    const created: Table = {
      ...src,
      id: Date.now().toString(),
      name: `${src.name}-2`,
      status: 'available',
      tab: null,
      x: Math.min((activeFloor.width || 1000) - (src.width || 120) - 10, (src.x || 40) + 40),
      y: Math.min((activeFloor.height || 640) - (src.height || 100) - 10, (src.y || 40) + 40),
    };
    addTable(created);
    if (editMode) {
      setDraftTables(prev => [...prev, created]);
      setSelectedEditTableId(created.id);
    }
    addToast(ar ? `تم نسخ الطاولة إلى ${created.name}` : `Duplicated table as ${created.name}`, 'success');
  };

  const handleDeleteTable = (table: Table) => {
    if (hasTab(table)) {
      addToast(ar ? 'لا يمكن حذف طاولة عليها حساب مفتوح' : 'Cannot delete a table with an open bill', 'error');
      return;
    }
    deleteTable(table.id);
    if (editMode) {
      setDraftTables(prev => prev.filter(t => t.id !== table.id));
      if (selectedEditTableId === table.id) setSelectedEditTableId(null);
    }
    addToast(ar ? `تم حذف الطاولة ${table.name}` : `Deleted table ${table.name}`, 'info');
  };

  // Floor CRUD
  const openCreateFloor = () => {
    setFloorForm({
      id: '',
      nameAr: '',
      nameEn: '',
      areaType: 'mixed',
      width: 1000,
      height: 640,
      template: 'mixed',
    });
    setFloorModalMode('create');
  };

  const openEditFloor = () => {
    setFloorForm({
      id: activeFloor.id,
      nameAr: activeFloor.nameAr,
      nameEn: activeFloor.nameEn,
      areaType: activeFloor.areaType,
      width: activeFloor.width || 1000,
      height: activeFloor.height || 640,
      template: 'blank',
    });
    setFloorModalMode('edit');
  };

  const buildTemplateZones = (tpl: 'mixed' | 'indoor' | 'outdoor' | 'blank', w: number, h: number): FloorZone[] => {
    if (tpl === 'blank') return [];
    if (tpl === 'indoor') {
      return [
        { id: `z-in-${Date.now()}`, labelAr: 'الصالة الداخلية (Indoor)', labelEn: 'Indoor Hall', kind: 'indoor', x: 24, y: 24, width: w - 48, height: h - 48 },
      ];
    }
    if (tpl === 'outdoor') {
      return [
        { id: `z-out-${Date.now()}`, labelAr: 'الحديقة / التراس (Outdoor)', labelEn: 'Outdoor Area', kind: 'outdoor', x: 24, y: 24, width: w - 48, height: h - 48 },
      ];
    }
    const splitX = Math.round(w * 0.58);
    return [
      { id: `z-in-${Date.now()}`, labelAr: 'الصالة الداخلية (Indoor)', labelEn: 'Indoor Hall', kind: 'indoor', x: 24, y: 24, width: splitX - 36, height: h - 48 },
      { id: `z-out-${Date.now() + 1}`, labelAr: 'التراس الخارجي (Outdoor)', labelEn: 'Outdoor Terrace', kind: 'outdoor', x: splitX + 12, y: 24, width: w - splitX - 36, height: h - 48 },
    ];
  };

  const handleSaveFloorModal = async () => {
    if (!floorForm.nameAr.trim()) {
      addToast(ar ? 'اكتب اسم الدور أولاً' : 'Enter floor name first', 'error');
      return;
    }
    try {
      if (floorModalMode === 'create') {
        const created = await addFloor({
          nameAr: floorForm.nameAr.trim(),
          nameEn: floorForm.nameEn.trim() || floorForm.nameAr.trim(),
          areaType: floorForm.areaType,
          sortOrder: effectiveFloors.length,
          width: floorForm.width,
          height: floorForm.height,
          zones: buildTemplateZones(floorForm.template, floorForm.width, floorForm.height),
        });
        setActiveFloorId(created.id);
        addToast(ar ? `تمت إضافة الدور: ${created.nameAr}` : `Floor added: ${created.nameEn}`, 'success');
      } else if (floorModalMode === 'edit') {
        await updateFloor({
          ...activeFloor,
          nameAr: floorForm.nameAr.trim(),
          nameEn: floorForm.nameEn.trim() || floorForm.nameAr.trim(),
          areaType: floorForm.areaType,
          width: floorForm.width,
          height: floorForm.height,
          zones: editMode ? draftZones : activeFloor.zones,
        });
        addToast(ar ? 'تم تحديث بيانات الدور' : 'Floor updated', 'success');
      }
      setFloorModalMode(null);
    } catch (err: any) {
      addToast(err?.message || (ar ? 'تعذر حفظ الدور' : 'Failed to save floor'), 'error');
    }
  };

  const handleDeleteActiveFloor = async () => {
    try {
      await deleteFloor(activeFloor.id);
      setFloorModalMode(null);
      addToast(ar ? 'تم حذف الدور ونقل طاولاته للدور الافتراضي' : 'Floor deleted', 'info');
    } catch (err: any) {
      addToast(err?.message || (ar ? 'تعذر حذف الدور' : 'Failed to delete floor'), 'error');
    }
  };

  // Service Mode table click
  const handleServiceTableClick = (table: Table) => {
    const orders = getTableOrders(table.name);
    if (orders.length > 0) {
      setSelectedQrTable(table);
    } else {
      localStorage.setItem('selectedTableId', table.id);
      navigate('/pos');
    }
  };

  // QR Order handlers (preserved)
  const handleAcceptOrder = async (orderId: string) => {
    try {
      await api.customerOrders.update(orderId, { status: 'accepted' });
      addToast(ar ? 'تم قبول الطلب وجاري إعداده' : 'Order accepted', 'success');
      void refreshCustomerOrders();
    } catch (err: any) {
      addToast(err.message || 'Error accepting order', 'error');
    }
  };

  const handleRejectOrder = async (orderId: string) => {
    try {
      await api.customerOrders.update(orderId, { status: 'rejected' });
      addToast(ar ? 'تم رفض الطلب' : 'Order rejected', 'info');
      void refreshCustomerOrders();
      if (selectedQrTable && getTableOrders(selectedQrTable.name).length <= 1) {
        setSelectedQrTable(null);
      }
    } catch (err: any) {
      addToast(err.message || 'Error rejecting order', 'error');
    }
  };

  const handleConvertOrder = async (order: any, tableId: string) => {
    try {
      clearCart();
      const entries = convertCustomerOrderToCartItems(order, menuItems);
      for (const entry of entries) {
        addToCart(entry.menuItem, entry.variant, entry.addons, entry.note, entry.quantity);
      }
      await api.customerOrders.update(order.id, { status: 'completed' });
      addToast(ar ? 'تم تحويل الطلب إلى شاشة البيع بنجاح' : 'Order converted to cart', 'success');
      void refreshCustomerOrders();
      localStorage.setItem('selectedTableId', tableId);
      localStorage.setItem(
        'convertedCustomerOrder',
        JSON.stringify({
          customerName: order.customerName,
          customerPhone: order.customerPhone || order.phone,
        })
      );
      navigate('/pos');
    } catch (err: any) {
      addToast(err.message || 'Error converting order', 'error');
    }
  };

  const selectedEditTable = editMode
    ? draftTables.find(t => t.id === selectedEditTableId) || null
    : null;
  const selectedEditZone = editMode
    ? draftZones.find(z => z.id === selectedEditZoneId) || null
    : null;

  return (
    <div className="space-y-5 font-cairo pb-12">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl md:text-3xl font-black text-textPrimary flex items-center gap-2.5">
            <MapIcon className="text-primary" size={26} />
            {ar ? 'مخطط الصالة والطاولات' : 'Floor Plan & Tables'}
          </h2>
          <p className="text-secondary text-xs mt-1 font-bold">
            {editMode
              ? ar
                ? 'وضع التعديل: اسحب الطاولات والمناطق لتحريكها، واسحب الزاوية لتغيير الحجم، ثم اضغط حفظ'
                : 'Edit mode: drag tables & zones to reposition, drag corner to resize, then save'
              : ar
              ? 'اختر أي طاولة لفتح حسابها مباشرة في شاشة الكاشير أو متابعة طلبات الـ QR'
              : 'Click any table to open it in POS or manage incoming QR orders'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* View Toggle */}
          {!editMode && (
            <div className="inline-flex rounded-2xl bg-surface border border-cardAccent p-1">
              <button
                type="button"
                onClick={() => setViewMode('plan')}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition-all ${
                  viewMode === 'plan'
                    ? 'bg-primary text-background shadow'
                    : 'text-secondary hover:text-textPrimary'
                }`}
              >
                <MapIcon size={14} />
                {ar ? 'مخطط الصالة' : 'Floor Plan'}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition-all ${
                  viewMode === 'grid'
                    ? 'bg-primary text-background shadow'
                    : 'text-secondary hover:text-textPrimary'
                }`}
              >
                <LayoutGrid size={14} />
                {ar ? 'الشبكة' : 'Grid'}
              </button>
            </div>
          )}

          {editMode ? (
            <>
              <Button variant="outline" onClick={cancelEditMode} disabled={savingLayout}>
                <X size={16} /> {ar ? 'إلغاء' : 'Cancel'}
              </Button>
              <Button onClick={handleSaveLayout} disabled={savingLayout}>
                <Save size={16} />{' '}
                {savingLayout
                  ? ar
                    ? 'جاري الحفظ...'
                    : 'Saving...'
                  : ar
                  ? 'حفظ المخطط'
                  : 'Save Layout'}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={enterEditMode}>
                <Pencil size={15} /> {ar ? 'تعديل المخطط' : 'Edit Plan'}
              </Button>
              <Button onClick={() => setShowAddTable(true)}>
                <Plus size={16} /> {ar ? 'إضافة طاولة' : 'Add Table'}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Floors Tabs + Indoor/Outdoor Filter + Live Stats */}
      <div className="bg-surface border border-cardAccent rounded-[24px] p-3.5 flex flex-wrap items-center justify-between gap-3">
        {/* Floor Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-black text-secondary flex items-center gap-1 px-1">
            <Layers size={14} className="text-primary" />
            {ar ? 'الأدوار:' : 'Floors:'}
          </span>
          {effectiveFloors.map(fl => {
            const isActive = fl.id === activeFloor.id;
            const flTables = currentTables.filter(
              t => (t.floorId || effectiveFloors[0].id) === fl.id
            );
            const flOpen = flTables.filter(hasTab).length;
            return (
              <button
                key={fl.id}
                type="button"
                onClick={() => void switchFloor(fl.id)}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black border transition-all ${
                  isActive
                    ? 'bg-primary text-background border-primary shadow-md'
                    : 'bg-background text-textPrimary border-cardAccent hover:border-primary/40'
                }`}
              >
                <span>{ar ? fl.nameAr : fl.nameEn}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                    isActive ? 'bg-background/20 text-background' : 'bg-surface text-secondary'
                  }`}
                >
                  {flTables.length}
                </span>
                {flOpen > 0 && (
                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-black bg-amber-500 text-background">
                    {flOpen}
                  </span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            onClick={openCreateFloor}
            className="flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-black bg-background border border-dashed border-primary/50 text-primary hover:bg-primary/10 transition-colors"
          >
            <Plus size={14} /> {ar ? 'دور جديد' : 'New Floor'}
          </button>

          <button
            type="button"
            onClick={openEditFloor}
            aria-label={ar ? 'إعدادات الدور' : 'Floor settings'}
            title={ar ? 'إعدادات الدور الحالي' : 'Current floor settings'}
            className="p-2 rounded-xl bg-background border border-cardAccent text-secondary hover:text-primary hover:border-primary/40 transition-colors"
          >
            <Settings2 size={15} />
          </button>
        </div>

        {/* Indoor / Outdoor Filter */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-background border border-cardAccent p-1">
            {(
              [
                { id: 'all', labelAr: `الكل (${floorStats.total})`, labelEn: `All (${floorStats.total})`, icon: null },
                { id: 'indoor', labelAr: `داخلي (${floorStats.indoor})`, labelEn: `Indoor (${floorStats.indoor})`, icon: Home },
                { id: 'outdoor', labelAr: `خارجي (${floorStats.outdoor})`, labelEn: `Outdoor (${floorStats.outdoor})`, icon: Sun },
              ] as const
            ).map(opt => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAreaFilter(opt.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition-all ${
                    areaFilter === opt.id
                      ? 'bg-primary/20 text-primary border border-primary/40'
                      : 'text-secondary hover:text-textPrimary'
                  }`}
                >
                  {Icon && <Icon size={12} />}
                  <span>{ar ? opt.labelAr : opt.labelEn}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Edit Mode Toolbar */}
      {editMode && (
        <div className="bg-primary/10 border border-primary/30 rounded-[22px] p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAddTable(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary text-background text-xs font-black hover:opacity-90"
            >
              <Plus size={14} /> {ar ? 'طاولة جديدة' : 'Add Table'}
            </button>

            <button
              type="button"
              onClick={() => setSnapToGrid(v => !v)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black border transition-colors ${
                snapToGrid
                  ? 'bg-surface border-primary text-primary'
                  : 'bg-background border-cardAccent text-secondary'
              }`}
            >
              <Grid size={14} /> {ar ? 'محاذاة للشبكة' : 'Snap Grid'}
            </button>

            <button
              type="button"
              onClick={handleAutoArrange}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black bg-background border border-cardAccent text-textPrimary hover:border-primary/40"
            >
              <Sparkles size={14} className="text-primary" /> {ar ? 'ترتيب تلقائي' : 'Auto-Arrange'}
            </button>
          </div>

          {/* Add Zone / Landmark Quick Buttons */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-black text-secondary px-1">
              {ar ? 'إضافة منطقة/عنصر:' : 'Add Zone:'}
            </span>
            {(['indoor', 'outdoor', 'vip', 'bar', 'kitchen', 'entrance', 'divider'] as FloorZoneKind[]).map(
              kind => {
                const meta = ZONE_META[kind];
                const Icon = meta.icon;
                return (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => handleAddZone(kind)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-surface border border-cardAccent text-[11px] font-black text-textPrimary hover:border-primary/50"
                  >
                    <Icon size={12} className="text-primary" />
                    <span>{ar ? meta.labelAr.split(' (')[0] : meta.labelEn}</span>
                  </button>
                );
              }
            )}
          </div>
        </div>
      )}

      {/* Live Status Legend (Service Mode) */}
      {!editMode && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-surface border border-cardAccent rounded-2xl px-4 py-3 flex items-center justify-between">
            <span className="text-xs font-bold text-secondary">{ar ? 'إجمالي الطاولات' : 'Total Tables'}</span>
            <span className="text-lg font-black text-textPrimary">{floorStats.total}</span>
          </div>
          <div className="bg-surface border border-cardAccent rounded-2xl px-4 py-3 flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
              {ar ? 'متاحة' : 'Available'}
            </span>
            <span className="text-lg font-black text-emerald-400">{floorStats.available}</span>
          </div>
          <div className="bg-surface border border-cardAccent rounded-2xl px-4 py-3 flex items-center justify-between">
            <span className="text-xs font-bold text-primary flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-primary" />
              {ar ? 'حساب مفتوح' : 'Open Bills'}
            </span>
            <span className="text-lg font-black text-primary">{floorStats.open}</span>
          </div>
          <div className="bg-surface border border-cardAccent rounded-2xl px-4 py-3 flex items-center justify-between">
            <span className="text-xs font-bold text-orange-400 flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-orange-400" />
              {ar ? 'طلبات QR معلقة' : 'Pending QR'}
            </span>
            <span className="text-lg font-black text-orange-400">{floorStats.qrPending}</span>
          </div>
        </div>
      )}

      {/* Main Content: Floor Plan Canvas + Optional Inspector OR Grid View */}
      {viewMode === 'plan' || editMode ? (
        <div className={`grid gap-4 ${editMode ? 'lg:grid-cols-[1fr_300px]' : 'grid-cols-1'}`}>
          <FloorPlanCanvas
            floor={currentFloorObj}
            tables={floorTables}
            customerOrders={customerOrders}
            currency={currency}
            ar={ar}
            editMode={editMode}
            snapToGrid={snapToGrid}
            areaFilter={areaFilter}
            selectedTableId={selectedEditTableId}
            selectedZoneId={selectedEditZoneId}
            onSelectTable={table => {
              if (editMode) {
                setSelectedEditTableId(table.id);
                setSelectedEditZoneId(null);
              } else {
                handleServiceTableClick(table);
              }
            }}
            onSelectZone={zone => {
              if (!editMode) return;
              setSelectedEditZoneId(zone?.id || null);
              setSelectedEditTableId(null);
            }}
            onTableChange={handleDraftTableChange}
            onZoneChange={handleDraftZoneChange}
            onCanvasClick={() => {
              if (editMode) {
                setSelectedEditTableId(null);
                setSelectedEditZoneId(null);
              }
            }}
          />

          {/* Edit Mode Inspector Sidebar */}
          {editMode && (
            <div className="bg-surface border border-cardAccent rounded-[26px] p-4 space-y-4 h-fit">
              {selectedEditTable ? (
                <>
                  <div className="flex items-center justify-between border-b border-cardAccent pb-3">
                    <h3 className="text-base font-black text-textPrimary">
                      {ar ? `تعديل الطاولة: ${selectedEditTable.name}` : `Edit Table: ${selectedEditTable.name}`}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setSelectedEditTableId(null)}
                      className="p-1.5 rounded-lg text-secondary hover:text-textPrimary"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  {/* Name */}
                  <div>
                    <label className="text-xs font-bold text-secondary block mb-1">
                      {ar ? 'اسم / رقم الطاولة' : 'Table Name'}
                    </label>
                    <input
                      className="w-full px-3 py-2.5 bg-background border border-cardAccent rounded-xl text-textPrimary text-sm font-bold outline-none focus:border-primary"
                      value={selectedEditTable.name}
                      onChange={e =>
                        handleDraftTableChange(selectedEditTable.id, { name: e.target.value })
                      }
                    />
                  </div>

                  {/* Capacity & Area */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-xs font-bold text-secondary block mb-1">
                        {ar ? 'المقاعد' : 'Seats'}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={24}
                        className="w-full px-3 py-2 bg-background border border-cardAccent rounded-xl text-textPrimary text-sm font-bold outline-none focus:border-primary"
                        value={selectedEditTable.capacity}
                        onChange={e =>
                          handleDraftTableChange(selectedEditTable.id, {
                            capacity: Math.max(1, Math.min(24, Number(e.target.value) || 1)),
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-secondary block mb-1">
                        {ar ? 'المنطقة' : 'Area'}
                      </label>
                      <select
                        className="w-full px-2.5 py-2 bg-background border border-cardAccent rounded-xl text-textPrimary text-xs font-black outline-none focus:border-primary"
                        value={selectedEditTable.areaType || 'indoor'}
                        onChange={e =>
                          handleDraftTableChange(selectedEditTable.id, {
                            areaType: e.target.value as TableAreaType,
                          })
                        }
                      >
                        <option value="indoor">{ar ? 'داخلي (Indoor)' : 'Indoor'}</option>
                        <option value="outdoor">{ar ? 'خارجي (Outdoor)' : 'Outdoor'}</option>
                      </select>
                    </div>
                  </div>

                  {/* Floor Transfer */}
                  <div>
                    <label className="text-xs font-bold text-secondary block mb-1">
                      {ar ? 'الدور' : 'Floor'}
                    </label>
                    <select
                      className="w-full px-3 py-2 bg-background border border-cardAccent rounded-xl text-textPrimary text-xs font-black outline-none focus:border-primary"
                      value={selectedEditTable.floorId || activeFloor.id}
                      onChange={e =>
                        handleDraftTableChange(selectedEditTable.id, { floorId: e.target.value })
                      }
                    >
                      {effectiveFloors.map(f => (
                        <option key={f.id} value={f.id}>
                          {ar ? f.nameAr : f.nameEn}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Shape */}
                  <div>
                    <label className="text-xs font-bold text-secondary block mb-1.5">
                      {ar ? 'الشكل' : 'Shape'}
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'rect', labelAr: 'مستطيل', labelEn: 'Rect', icon: RectangleHorizontal, w: 140, h: 96 },
                          { id: 'square', labelAr: 'مربع', labelEn: 'Square', icon: Square, w: 110, h: 110 },
                          { id: 'round', labelAr: 'دائري', labelEn: 'Round', icon: Circle, w: 110, h: 110 },
                        ] as const
                      ).map(sh => {
                        const Icon = sh.icon;
                        const active = (selectedEditTable.shape || 'rect') === sh.id;
                        return (
                          <button
                            key={sh.id}
                            type="button"
                            onClick={() =>
                              handleDraftTableChange(selectedEditTable.id, {
                                shape: sh.id,
                                width: sh.w,
                                height: sh.h,
                              })
                            }
                            className={`flex flex-col items-center gap-1 py-2 rounded-xl border text-[11px] font-black transition-all ${
                              active
                                ? 'bg-primary/20 border-primary text-primary'
                                : 'bg-background border-cardAccent text-secondary hover:text-textPrimary'
                            }`}
                          >
                            <Icon size={16} />
                            <span>{ar ? sh.labelAr : sh.labelEn}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Size (Width / Height) */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-xs font-bold text-secondary block mb-1">
                        {ar ? 'العرض' : 'Width'}
                      </label>
                      <input
                        type="number"
                        min={72}
                        max={340}
                        step={10}
                        className="w-full px-3 py-2 bg-background border border-cardAccent rounded-xl text-textPrimary text-xs font-bold outline-none focus:border-primary"
                        value={selectedEditTable.width || 120}
                        onChange={e =>
                          handleDraftTableChange(selectedEditTable.id, {
                            width: Math.max(72, Math.min(340, Number(e.target.value) || 120)),
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-secondary block mb-1">
                        {ar ? 'الارتفاع' : 'Height'}
                      </label>
                      <input
                        type="number"
                        min={72}
                        max={300}
                        step={10}
                        className="w-full px-3 py-2 bg-background border border-cardAccent rounded-xl text-textPrimary text-xs font-bold outline-none focus:border-primary"
                        value={selectedEditTable.height || 100}
                        onChange={e =>
                          handleDraftTableChange(selectedEditTable.id, {
                            height: Math.max(72, Math.min(300, Number(e.target.value) || 100)),
                          })
                        }
                      />
                    </div>
                  </div>

                  {/* Rotation */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold text-secondary">
                        {ar ? 'الدوران' : 'Rotation'}
                      </label>
                      <span className="text-xs font-black text-primary">
                        {selectedEditTable.rotation || 0}°
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {[0, 45, 90, 135].map(deg => (
                        <button
                          key={deg}
                          type="button"
                          onClick={() =>
                            handleDraftTableChange(selectedEditTable.id, { rotation: deg })
                          }
                          className={`flex-1 py-1.5 rounded-lg text-xs font-black border ${
                            (selectedEditTable.rotation || 0) === deg
                              ? 'bg-primary text-background border-primary'
                              : 'bg-background border-cardAccent text-secondary'
                          }`}
                        >
                          {deg}°
                        </button>
                      ))}
                      <button
                        type="button"
                        aria-label={ar ? 'تدوير 15 درجة' : 'Rotate +15'}
                        onClick={() =>
                          handleDraftTableChange(selectedEditTable.id, {
                            rotation: ((selectedEditTable.rotation || 0) + 15) % 360,
                          })
                        }
                        className="p-2 rounded-lg bg-background border border-cardAccent text-textPrimary hover:border-primary"
                      >
                        <RotateCw size={14} />
                      </button>
                    </div>
                  </div>

                  {/* Color */}
                  <div>
                    <label className="text-xs font-bold text-secondary block mb-1.5">
                      {ar ? 'لون مميز' : 'Accent Color'}
                    </label>
                    <div className="flex items-center gap-2">
                      {TABLE_COLORS.map(c => (
                        <button
                          key={c.id || 'default'}
                          type="button"
                          title={ar ? c.labelAr : c.labelEn}
                          onClick={() =>
                            handleDraftTableChange(selectedEditTable.id, { color: c.id })
                          }
                          className={`w-7 h-7 rounded-full border-2 flex items-center justify-center ${
                            (selectedEditTable.color || null) === c.id
                              ? 'border-primary scale-110'
                              : 'border-cardAccent'
                          }`}
                          style={{ backgroundColor: c.hex || '#334155' }}
                        >
                          {(selectedEditTable.color || null) === c.id && (
                            <Check size={12} className="text-white" />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="pt-2 border-t border-cardAccent flex items-center gap-2">
                    <Button
                      variant="outline"
                      fullWidth
                      onClick={() => handleDuplicateTable(selectedEditTable)}
                    >
                      <Copy size={14} /> {ar ? 'نسخ' : 'Duplicate'}
                    </Button>
                    {isAdmin && (
                      <Button
                        variant="danger"
                        disabled={hasTab(selectedEditTable)}
                        onClick={() => handleDeleteTable(selectedEditTable)}
                      >
                        <Trash2 size={14} />
                      </Button>
                    )}
                  </div>
                </>
              ) : selectedEditZone ? (
                <>
                  <div className="flex items-center justify-between border-b border-cardAccent pb-3">
                    <h3 className="text-base font-black text-textPrimary">
                      {ar ? 'تعديل المنطقة / العنصر' : 'Edit Zone / Landmark'}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setSelectedEditZoneId(null)}
                      className="p-1.5 rounded-lg text-secondary hover:text-textPrimary"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-secondary block mb-1">
                      {ar ? 'الاسم بالعربي' : 'Arabic Label'}
                    </label>
                    <input
                      className="w-full px-3 py-2 bg-background border border-cardAccent rounded-xl text-textPrimary text-sm font-bold outline-none focus:border-primary"
                      value={selectedEditZone.labelAr}
                      onChange={e =>
                        handleDraftZoneChange(selectedEditZone.id, { labelAr: e.target.value })
                      }
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-secondary block mb-1">
                      {ar ? 'الاسم بالإنجليزي' : 'English Label'}
                    </label>
                    <input
                      className="w-full px-3 py-2 bg-background border border-cardAccent rounded-xl text-textPrimary text-sm font-bold outline-none focus:border-primary"
                      value={selectedEditZone.labelEn}
                      onChange={e =>
                        handleDraftZoneChange(selectedEditZone.id, { labelEn: e.target.value })
                      }
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-secondary block mb-1">
                      {ar ? 'النوع' : 'Kind'}
                    </label>
                    <select
                      className="w-full px-3 py-2 bg-background border border-cardAccent rounded-xl text-textPrimary text-xs font-black outline-none focus:border-primary"
                      value={selectedEditZone.kind}
                      onChange={e =>
                        handleDraftZoneChange(selectedEditZone.id, {
                          kind: e.target.value as FloorZoneKind,
                        })
                      }
                    >
                      {(Object.keys(ZONE_META) as FloorZoneKind[]).map(k => (
                        <option key={k} value={k}>
                          {ar ? ZONE_META[k].labelAr : ZONE_META[k].labelEn}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-xs font-bold text-secondary block mb-1">
                        {ar ? 'العرض' : 'Width'}
                      </label>
                      <input
                        type="number"
                        min={40}
                        max={2000}
                        step={20}
                        className="w-full px-3 py-2 bg-background border border-cardAccent rounded-xl text-textPrimary text-xs font-bold"
                        value={selectedEditZone.width}
                        onChange={e =>
                          handleDraftZoneChange(selectedEditZone.id, {
                            width: Math.max(40, Number(e.target.value) || 100),
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-secondary block mb-1">
                        {ar ? 'الارتفاع' : 'Height'}
                      </label>
                      <input
                        type="number"
                        min={16}
                        max={2000}
                        step={20}
                        className="w-full px-3 py-2 bg-background border border-cardAccent rounded-xl text-textPrimary text-xs font-bold"
                        value={selectedEditZone.height}
                        onChange={e =>
                          handleDraftZoneChange(selectedEditZone.id, {
                            height: Math.max(16, Number(e.target.value) || 40),
                          })
                        }
                      />
                    </div>
                  </div>

                  <Button
                    variant="danger"
                    fullWidth
                    onClick={() => handleDeleteZone(selectedEditZone.id)}
                  >
                    <Trash2 size={14} /> {ar ? 'حذف المنطقة' : 'Remove Zone'}
                  </Button>
                </>
              ) : (
                <div className="py-10 text-center space-y-2 text-secondary">
                  <Pencil size={28} className="mx-auto text-primary/60" />
                  <p className="text-sm font-black text-textPrimary">
                    {ar ? 'اختر طاولة أو منطقة لتعديلها' : 'Select a table or zone to edit'}
                  </p>
                  <p className="text-xs font-bold leading-relaxed">
                    {ar
                      ? 'اسحب أي طاولة لتغيير مكانها على المخطط. سحبها داخل منطقة Indoor أو Outdoor يحدّث نوعها تلقائيًا.'
                      : 'Drag any table to move it. Dropping it inside an Indoor or Outdoor zone updates its area automatically.'}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* Grid View */
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
          {filteredGridTables.map(table => {
            const activeOrders = getTableOrders(table.name);
            const hasPending = activeOrders.some(o => o.status === 'pending');

            return (
              <div
                key={table.id}
                onClick={() => handleServiceTableClick(table)}
                className={`relative p-6 rounded-[28px] border transition-all cursor-pointer group hover:-translate-y-1 shadow-xl flex flex-col justify-between min-h-[190px]
                  ${
                    activeOrders.length > 0
                      ? hasPending
                        ? 'bg-orange-500/10 border-orange-500/40'
                        : 'bg-primary/10 border-primary/40'
                      : hasTab(table)
                      ? 'bg-primary/10 border-primary/40'
                      : 'bg-surface border-cardAccent hover:border-primary/40'
                  }
                `}
              >
                <div className="flex items-start justify-between w-full">
                  <div
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-colors
                      ${
                        activeOrders.length > 0
                          ? hasPending
                            ? 'bg-orange-500 text-white animate-pulse'
                            : 'bg-primary text-background'
                          : hasTab(table)
                          ? 'bg-primary text-background'
                          : 'bg-background text-secondary group-hover:bg-primary group-hover:text-background'
                      }
                    `}
                  >
                    <Utensils size={22} />
                  </div>

                  <div className="text-left">
                    <h3 className="text-xl font-black text-textPrimary leading-none">{table.name}</h3>
                    <div className="flex items-center gap-2 text-[11px] font-bold text-secondary mt-1.5">
                      <span className="flex items-center gap-1">
                        <Users size={12} /> {table.capacity}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                          table.areaType === 'outdoor'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-sky-500/15 text-sky-400'
                        }`}
                      >
                        {table.areaType === 'outdoor'
                          ? ar
                            ? 'خارجي'
                            : 'Outdoor'
                          : ar
                          ? 'داخلي'
                          : 'Indoor'}
                      </span>
                    </div>
                  </div>
                </div>

                {hasTab(table) && (
                  <div className="mt-4 flex items-center justify-between">
                    <span className="px-2.5 py-1 rounded-lg text-[10px] font-black bg-primary/20 text-primary border border-primary/30">
                      {ar ? 'حساب مفتوح' : 'Open bill'}
                    </span>
                    <span className="text-sm font-black text-textPrimary">
                      {linesTotal(tabLines(table)).toFixed(2)}{' '}
                      <span className="text-[10px] opacity-60">{currency}</span>
                    </span>
                  </div>
                )}

                {activeOrders.length > 0 ? (
                  <div className="mt-4 pt-3 border-t border-cardAccent space-y-2">
                    <div className="flex items-center justify-between">
                      <span
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase ${
                          hasPending
                            ? 'bg-orange-500/20 text-orange-400 border border-orange-500/30'
                            : 'bg-primary/20 text-primary border border-primary/30'
                        }`}
                      >
                        {hasPending
                          ? ar
                            ? 'طلب جديد بالانتظار'
                            : 'Pending Order'
                          : ar
                          ? 'جاري التحضير'
                          : 'Preparing'}
                      </span>
                      <span className="text-sm font-black text-textPrimary">
                        {activeOrders.reduce((sum, o) => sum + (o.total ?? 0), 0).toFixed(2)}{' '}
                        <span className="text-[10px] opacity-60">{currency}</span>
                      </span>
                    </div>
                    <div className="text-[11px] font-black text-primary flex items-center justify-end gap-1">
                      <span>{ar ? 'عرض الطلبات' : 'View Orders'}</span>
                      <ArrowRight size={12} />
                    </div>
                  </div>
                ) : (
                  !hasTab(table) && (
                    <div className="mt-4 pt-3 border-t border-cardAccent flex items-center justify-between text-secondary group-hover:text-primary transition-colors">
                      <span className="text-xs font-bold">{ar ? 'الطاولة متاحة' : 'Available'}</span>
                      <ArrowRight size={16} className="opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                  )
                )}

                {isAdmin && !hasTab(table) && (
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      handleDeleteTable(table);
                    }}
                    className="absolute top-3 left-3 p-2 bg-background rounded-xl text-red-500 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-500/20"
                    title={ar ? 'حذف الطاولة' : 'Delete Table'}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Add Table Modal */}
      {showAddTable && (
        <Modal isOpen onClose={() => setShowAddTable(false)}>
          <Modal.Header
            title={ar ? 'إضافة طاولة جديدة' : 'Add New Table'}
            subtitle={
              ar
                ? `ستُضاف في: ${activeFloor.nameAr}`
                : `Will be placed on: ${activeFloor.nameEn}`
            }
          />
          <Modal.Body>
            <div className="space-y-4">
              <div>
                <label className="text-xs font-bold text-secondary mb-1 block">
                  {ar ? 'اسم / رقم الطاولة' : 'Table Name / Number'}
                </label>
                <input
                  className="w-full p-3.5 bg-background border border-cardAccent rounded-2xl text-textPrimary font-bold outline-none focus:border-primary"
                  placeholder={ar ? 'مثلاً: T-10 أو VIP-1' : 'e.g. T-10 or VIP-1'}
                  value={newTableName}
                  onChange={e => setNewTableName(e.target.value)}
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-secondary mb-1 block">
                    {ar ? 'عدد المقاعد' : 'Seats'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    className="w-full p-3 bg-background border border-cardAccent rounded-2xl text-textPrimary font-bold outline-none focus:border-primary"
                    value={newTableCap}
                    onChange={e => setNewTableCap(Number(e.target.value) || 4)}
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-secondary mb-1 block">
                    {ar ? 'المنطقة' : 'Area'}
                  </label>
                  <select
                    className="w-full p-3 bg-background border border-cardAccent rounded-2xl text-textPrimary text-sm font-black outline-none focus:border-primary"
                    value={newTableArea}
                    onChange={e => setNewTableArea(e.target.value as TableAreaType)}
                  >
                    <option value="indoor">{ar ? 'داخلي (Indoor)' : 'Indoor'}</option>
                    <option value="outdoor">{ar ? 'خارجي (Outdoor)' : 'Outdoor'}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-secondary mb-1.5 block">
                  {ar ? 'شكل الطاولة' : 'Table Shape'}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'rect', labelAr: 'مستطيل', labelEn: 'Rectangle', icon: RectangleHorizontal },
                      { id: 'square', labelAr: 'مربع', labelEn: 'Square', icon: Square },
                      { id: 'round', labelAr: 'دائري', labelEn: 'Round', icon: Circle },
                    ] as const
                  ).map(sh => {
                    const Icon = sh.icon;
                    return (
                      <button
                        key={sh.id}
                        type="button"
                        onClick={() => setNewTableShape(sh.id)}
                        className={`flex flex-col items-center gap-1 py-2.5 rounded-xl border text-xs font-black ${
                          newTableShape === sh.id
                            ? 'bg-primary/20 border-primary text-primary'
                            : 'bg-background border-cardAccent text-secondary'
                        }`}
                      >
                        <Icon size={18} />
                        <span>{ar ? sh.labelAr : sh.labelEn}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </Modal.Body>
          <Modal.Footer>
            <div className="grid grid-cols-2 gap-3 w-full">
              <Button variant="outline" onClick={() => setShowAddTable(false)}>
                {ar ? 'إلغاء' : 'Cancel'}
              </Button>
              <Button fullWidth onClick={handleAddTable}>
                {ar ? 'حفظ' : 'Save'}
              </Button>
            </div>
          </Modal.Footer>
        </Modal>
      )}

      {/* Create / Edit Floor Modal */}
      {floorModalMode && (
        <Modal isOpen onClose={() => setFloorModalMode(null)}>
          <Modal.Header
            title={
              floorModalMode === 'create'
                ? ar
                  ? 'إضافة دور / صالة جديدة'
                  : 'Add New Floor / Hall'
                : ar
                ? 'إعدادات الدور'
                : 'Floor Settings'
            }
            subtitle={
              ar
                ? 'حدّد اسم الدور ونوعه (داخلي / خارجي / مشترك) وأبعاد المخطط'
                : 'Configure floor name, area type (Indoor / Outdoor / Mixed), and canvas size'
            }
          />
          <Modal.Body>
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-secondary mb-1 block">
                    {ar ? 'الاسم بالعربي' : 'Arabic Name'}
                  </label>
                  <input
                    className="w-full p-3 bg-background border border-cardAccent rounded-2xl text-textPrimary font-bold outline-none focus:border-primary"
                    placeholder={ar ? 'مثلاً: الدور الأول، الروف...' : 'e.g. الدور الأول'}
                    value={floorForm.nameAr}
                    onChange={e => setFloorForm(f => ({ ...f, nameAr: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-secondary mb-1 block">
                    {ar ? 'الاسم بالإنجليزي' : 'English Name'}
                  </label>
                  <input
                    className="w-full p-3 bg-background border border-cardAccent rounded-2xl text-textPrimary font-bold outline-none focus:border-primary"
                    placeholder="e.g. First Floor, Rooftop"
                    value={floorForm.nameEn}
                    onChange={e => setFloorForm(f => ({ ...f, nameEn: e.target.value }))}
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-secondary mb-1.5 block">
                  {ar ? 'نوع الدور' : 'Floor Type'}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'mixed', labelAr: 'داخلي + خارجي', labelEn: 'Indoor + Outdoor' },
                      { id: 'indoor', labelAr: 'داخلي فقط', labelEn: 'Indoor Only' },
                      { id: 'outdoor', labelAr: 'خارجي فقط', labelEn: 'Outdoor Only' },
                    ] as const
                  ).map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setFloorForm(f => ({
                          ...f,
                          areaType: opt.id,
                          template: floorModalMode === 'create' ? opt.id : f.template,
                        }))
                      }
                      className={`py-2.5 px-2 rounded-xl border text-xs font-black ${
                        floorForm.areaType === opt.id
                          ? 'bg-primary/20 border-primary text-primary'
                          : 'bg-background border-cardAccent text-secondary'
                      }`}
                    >
                      {ar ? opt.labelAr : opt.labelEn}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-secondary mb-1.5 block">
                  {ar ? 'مساحة المخطط' : 'Canvas Size'}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {CANVAS_PRESETS.map(p => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setFloorForm(f => ({ ...f, width: p.w, height: p.h }))}
                      className={`py-2 px-2 rounded-xl border text-[11px] font-black ${
                        floorForm.width === p.w && floorForm.height === p.h
                          ? 'bg-primary/20 border-primary text-primary'
                          : 'bg-background border-cardAccent text-secondary'
                      }`}
                    >
                      {ar ? p.labelAr : p.labelEn}
                    </button>
                  ))}
                </div>
              </div>

              {floorModalMode === 'edit' && isAdmin && effectiveFloors.length > 1 && (
                <div className="pt-2 border-t border-cardAccent">
                  <Button variant="danger" fullWidth onClick={handleDeleteActiveFloor}>
                    <Trash2 size={15} /> {ar ? 'حذف هذا الدور' : 'Delete This Floor'}
                  </Button>
                </div>
              )}
            </div>
          </Modal.Body>
          <Modal.Footer>
            <div className="grid grid-cols-2 gap-3 w-full">
              <Button variant="outline" onClick={() => setFloorModalMode(null)}>
                {ar ? 'إلغاء' : 'Cancel'}
              </Button>
              <Button fullWidth onClick={handleSaveFloorModal}>
                {ar ? 'حفظ الدور' : 'Save Floor'}
              </Button>
            </div>
          </Modal.Footer>
        </Modal>
      )}

      {/* Selected Table QR Orders Modal (preserved) */}
      {selectedQrTable && (
        <Modal isOpen onClose={() => setSelectedQrTable(null)}>
          <Modal.Header
            title={
              ar
                ? `طلبات الطاولة: ${selectedQrTable.name}`
                : `Orders for Table: ${selectedQrTable.name}`
            }
            subtitle={ar ? 'مراجعة طلبات العميل من مسح QR' : 'Review customer QR orders'}
          />
          <Modal.Body>
            <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1">
              {getTableOrders(selectedQrTable.name).map(order => (
                <div
                  key={order.id}
                  className="bg-background border border-cardAccent rounded-2xl p-4 space-y-4 shadow-lg"
                >
                  <div className="flex items-start justify-between border-b border-cardAccent/50 pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-black text-lg text-textPrimary">
                          {order.customerName || (ar ? 'عميل كافيتيريا' : 'Guest')}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                            order.status === 'pending'
                              ? 'bg-orange-500/20 text-orange-400'
                              : 'bg-primary/20 text-primary'
                          }`}
                        >
                          {order.status === 'pending'
                            ? ar
                              ? 'معلق'
                              : 'Pending'
                            : ar
                            ? 'مقبول'
                            : 'Accepted'}
                        </span>
                      </div>
                      {order.customerPhone && (
                        <div className="flex items-center gap-1 text-xs text-secondary mt-1 font-bold">
                          <Phone size={12} className="text-primary" />
                          <span dir="ltr">{order.customerPhone}</span>
                        </div>
                      )}
                    </div>
                    <div className="text-left">
                      <span className="text-xl font-black text-primary">
                        {(order.total ?? 0).toFixed(2)}{' '}
                        <span className="text-xs opacity-60">{currency}</span>
                      </span>
                      <p className="text-[10px] text-secondary font-bold mt-0.5">
                        {new Date(order.createdAt).toLocaleTimeString()}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {order.items?.map((item: any, idx: number) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between text-sm bg-surface/50 p-2.5 rounded-xl border border-cardAccent"
                      >
                        <div className="flex items-center gap-2">
                          <span className="w-6 h-6 rounded-lg bg-background flex items-center justify-center font-black text-primary text-xs">
                            {item.quantity}x
                          </span>
                          <div>
                            <p className="font-black text-textPrimary">
                              {ar ? item.nameAr : item.nameEn}
                            </p>
                            {(item.selectedVariant || item.selectedAddons?.length > 0) && (
                              <p className="text-[11px] text-secondary font-bold mt-0.5">
                                {[
                                  item.selectedVariant?.nameAr,
                                  ...(item.selectedAddons || []).map((a: any) => a.nameAr),
                                ]
                                  .filter(Boolean)
                                  .join(' + ')}
                              </p>
                            )}
                          </div>
                        </div>
                        <span className="font-bold text-textPrimary text-xs">
                          {calculateLineTotal(
                            calculateLineUnitPrice(
                              item,
                              item.selectedVariant || null,
                              item.selectedAddons || []
                            ),
                            item.quantity
                          ).toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2 flex items-center gap-2 w-full">
                    {order.status === 'pending' && (
                      <>
                        <Button
                          variant="danger"
                          fullWidth
                          onClick={() => handleRejectOrder(order.id)}
                        >
                          <X size={16} className="mr-1" /> {ar ? 'رفض' : 'Reject'}
                        </Button>
                        <Button fullWidth onClick={() => handleAcceptOrder(order.id)}>
                          <Check size={16} className="mr-1" /> {ar ? 'قبول وإعداد' : 'Accept'}
                        </Button>
                      </>
                    )}
                    <Button
                      fullWidth
                      onClick={() => handleConvertOrder(order, selectedQrTable.id)}
                    >
                      <ShoppingBag size={16} className="mr-1" />{' '}
                      {ar ? 'تحويل للفاتورة' : 'Convert to POS'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Modal.Body>
          <Modal.Footer>
            <div className="w-full flex justify-between items-center">
              <Button variant="outline" onClick={() => setSelectedQrTable(null)}>
                {ar ? 'إغلاق' : 'Close'}
              </Button>
              <Button
                onClick={() => {
                  localStorage.setItem('selectedTableId', selectedQrTable.id);
                  navigate('/pos');
                }}
              >
                {ar ? 'فتح شاشة البيع للطاولة' : 'Open POS for Table'}
              </Button>
            </div>
          </Modal.Footer>
        </Modal>
      )}
    </div>
  );
};

export default Tables;

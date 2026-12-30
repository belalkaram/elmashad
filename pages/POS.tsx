import { SelectField } from '../components/ui/filters/SelectField';
import { confirmAsync } from '../store/confirmStore';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useData } from '../context/DataContext';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useFeatures } from '../context/FeaturesContext';
import { useTheme } from '../context/ThemeContext';
import { moduleIcon } from '../components/moduleIcons';
import { useCartStore } from '../store/cartStore';
import { useToastStore } from '../store/toastStore';
import { useCartCalculation } from '../features/pos/hooks/useCartCalculation';
import { Button, Input } from '../components/ui/Atoms';
import { Modal } from '../components/ui/Modal';
import { NotificationBell } from '../components/NotificationBell';
import { SyncQueueControl } from '../components/SyncQueueControl';
import { CartItem, MenuItem, Order, ProductVariant, ProductAddon, Table } from '../types';
import { ReceiptTemplate } from '../components/ReceiptTemplate';
import {
  Plus, Minus, ShoppingBag, LayoutGrid, CheckCircle2, Settings2, Trash2, PauseCircle, MessageSquare,
  Coins, DoorOpen, DoorClosed, Clock, User, FileText, Search, UserPlus, X, Smartphone, Banknote, Play, Pencil,
  ArrowLeftRight, Combine, Send, SplitSquareHorizontal, Menu as MenuIcon, Sun, Moon, LogOut, Globe, Delete, Utensils,
  Coffee, CupSoda, Pizza, Sandwich, CakeSlice, Salad, Beef, Map as MapIcon, Gift
} from 'lucide-react';
import { autoPrintKitchen, autoPrintSale, orderSlip, printKitchenTicket, printTaxInvoiceA4, printThermalReceipt, type KitchenSlip } from '../utils/printService';
import { api } from '../services/api';
import { allocateOrderIdentity, getOrderDisplayNumber } from '../services/deviceIdentity';
import { calculateLineTotal, calculateLineUnitPrice, convertCustomerOrderToCartItems } from '../features/pos/pricing.mjs';
import { cashTender, isQuickKey, KEYPAD, pressCashKey, sanitizeCash } from '../features/pos/cashTender';
import { HoldTile } from '../features/pos/HoldTile';
import '../features/pos/pos.css';
import {
  findTableByNumber, hasTab, linesTotal, mergeLines, mergeTabs, removeFromTab, freeTable, sendToTable, TAB_ERRORS, tabLines, tabSignature, transferTab,
} from '../features/pos/tableTabs';
import { SplitBillModal, TablePickModal } from '../features/pos/TableBillModals';
import { FloorMapPickerModal } from '../components/tables/FloorMapPickerModal';
import { ORDER_TYPES } from '../utils/orderType';
import { requiresShiftToSell, canPayTable } from '../core/salePayload.mjs';
import { createBarcodeScannerHandler, findMenuItemByBarcode } from '../core/barcode.mjs';

const NEW_ORDER_BEEP_KEY = 'elmashad-last-qr-order-beep';

// Tile icon picked from the category name, for items without a picture.
const CATEGORY_ICONS: [RegExp, typeof Utensils][] = [
  [/ساخن|قهوة|coffee|hot/i, Coffee], [/مشروب|عصير|بارد|drink|juice/i, CupSoda], [/بيتزا|pizza/i, Pizza],
  [/ساندو|سندو|برجر|sandwich|burger/i, Sandwich], [/حلو|حلا|dessert|sweet/i, CakeSlice], [/سلط|مقبل|salad|starter|appeti/i, Salad],
  [/رئيسي|مشاوي|لحم|grill|main/i, Beef],
];

const CATEGORY_COLORS = [
  '#2F6B3F', '#38844A', '#B86327', '#4A614D',
  '#2D6A4F', '#7F5539', '#40916C', '#52796F', '#9C6644', '#1B4332'
];

const POS: React.FC = () => {
  const { menuItems, setItemAvailability, refreshAvailability, addOrder, categories, settings, nextOrderPreview, customers, addCustomer, activeShift, openShift, closeShift, customerOrders, refreshCustomerOrders, tables, floors, pendingSyncTableIds, updateTable, saveTableNow, applyTableLocally, refreshTables, refreshData } = useData();
  const { t, language, setLanguage } = useLanguage();
  const ar = language === 'ar';
  const { user, userRole, logout } = useAuth();
  const { isOn, canOpen, nav } = useFeatures();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const role = userRole === 'cashier' ? 'cashier' : 'admin';
  const { addToast } = useToastStore();

  const {
    cart, addToCart, removeFromCart, updateQuantity,
    clearCart, holdOrder, heldOrders, resumeOrder, updateItemNote, deleteHeldOrder, updateHeldOrder
  } = useCartStore();

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const checkoutLockRef = useRef(false);
  const [requestedType, setOrderType] = useState<Order['type']>('customer');
  // The super admin can switch order types off; bills already open on tables can still be settled.
  const canTakeaway = isOn('cap:pos.takeaway');
  const canCustomer = isOn('cap:pos.customer');
  const tabsOn = isOn('cap:tables.tab');
  const openTables = useMemo(() => tables.filter(hasTab), [tables]);
  const canDineIn = tabsOn || openTables.length > 0;
  const orderTypes: Order['type'][] = [
    ...(canDineIn ? ['dine-in' as const] : []), ...(canTakeaway ? ['takeaway' as const] : []), ...(canCustomer ? ['customer' as const] : []),
  ];
  const orderType = orderTypes.includes(requestedType) ? requestedType : canCustomer ? 'customer' : 'takeaway';
  const showTypeSwitch = orderTypes.length > 1;

  // Table bills
  const [selectedTableId, setSelectedTableId] = useState('');
  const [showFloorPicker, setShowFloorPicker] = useState(false);
  const [tableModal, setTableModal] = useState<'split' | 'merge' | 'transfer' | null>(null);
  const selectedTable = orderType === 'dine-in' ? tables.find(tb => tb.id === selectedTableId) : undefined;
  const isTablePendingSync = Boolean(selectedTable && !canPayTable(selectedTable.id, pendingSyncTableIds));
  const onTable = useMemo(() => tabLines(selectedTable), [selectedTable]);
  // The bill being paid: what is already on the table plus what is still in the cart.
  const billLines = useMemo(() => (onTable.length ? mergeLines([...onTable, ...cart]) : cart), [onTable, cart]);
  const tableBusy = useRef(false);
  const qrOn = isOn('cap:qr.ordering');
  const kitchenOn = isOn('page:kitchen');
  const holdOn = isOn('cap:pos.hold');
  const canCash = isOn('cap:pos.cash');
  const canInstapay = isOn('cap:pos.instapay');
  const canCredit = isOn('cap:pos.credit');
  const [cashReceived, setCashReceived] = useState<string>('');
  const [isCompactView, setIsCompactView] = useState(settings.defaultCompactView || false);
  const [cashIsPreset, setCashIsPreset] = useState(false); // a banknote key filled the amount: the next digit replaces it
  const [mobileView, setMobileView] = useState<'items' | 'cart'>('items');
  const [itemSearch, setItemSearch] = useState('');
  const [showMenu, setShowMenu] = useState(false);
  const [closingShift, setClosingShift] = useState<{ thenLogout: boolean } | null>(null);
  const [closeSummary, setCloseSummary] = useState<{
    summary: NonNullable<Awaited<ReturnType<typeof closeShift>>>;
    thenLogout: boolean;
  } | null>(null);
  const [closeBalance, setCloseBalance] = useState('');

  const [showCustomerOrdersModal, setShowCustomerOrdersModal] = useState(false);
  const seenCustomerOrderIdsRef = useRef<Set<string>>(new Set());
  const initializedCustomerOrdersRef = useRef(false);

  const playNewOrderBeep = () => {
    try {
      const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextCtor) return;
      const context = new AudioContextCtor();
      const beepPattern = [0, 0.42, 0.84];

      beepPattern.forEach(offset => {
        const oscillator = context.createOscillator();
        const gainNode = context.createGain();

        oscillator.type = 'sine';
        oscillator.frequency.value = 880;
        gainNode.gain.value = 0.0001;

        oscillator.connect(gainNode);
        gainNode.connect(context.destination);
        oscillator.start(context.currentTime + offset);

        gainNode.gain.setValueAtTime(0.0001, context.currentTime + offset);
        gainNode.gain.exponentialRampToValueAtTime(0.18, context.currentTime + offset + 0.02);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + offset + 0.18);
        oscillator.stop(context.currentTime + offset + 0.22);
      });

      window.setTimeout(() => context.close().catch(() => {}), 1200);
      localStorage.setItem(NEW_ORDER_BEEP_KEY, Date.now().toString());
    } catch {
      // Ignore audio failures on browsers that block playback until user gesture.
    }
  };

  useEffect(() => {
    if (!qrOn) return;
    const interval = setInterval(() => {
      refreshCustomerOrders();
    }, 4000);
    return () => clearInterval(interval);
  }, [refreshCustomerOrders, qrOn]);

  // Another cashier may have switched an item off.
  useEffect(() => {
    const refresh = () => { if (!document.hidden) void refreshAvailability(); };
    const interval = setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(interval); document.removeEventListener('visibilitychange', refresh); };
  }, [refreshAvailability]);

  useEffect(() => {
    const currentIds = new Set(customerOrders.map(order => order.id));

    if (!initializedCustomerOrdersRef.current) {
      seenCustomerOrderIdsRef.current = currentIds;
      initializedCustomerOrdersRef.current = true;
      return;
    }

    const hasNewPendingOrder = customerOrders.some(order =>
      order.status === 'pending' && !seenCustomerOrderIdsRef.current.has(order.id)
    );

    if (hasNewPendingOrder) {
      playNewOrderBeep();
    }

    seenCustomerOrderIdsRef.current = currentIds;
  }, [customerOrders]);

  // Customer
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [selectedCustomerName, setSelectedCustomerName] = useState<string>('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [showNewCustomerModal, setShowNewCustomerModal] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');

  // Loyalty (Batch L §2.3)
  const loyaltyOn = isOn('page:loyalty');
  const canRedeemLoyalty = isOn('cap:loyalty.redeem');
  const [redeemPoints, setRedeemPoints] = useState<number>(0);
  const [loyaltyQuote, setLoyaltyQuote] = useState<any>(null);

  // Shift
  const [showShiftModal, setShowShiftModal] = useState(!activeShift && userRole === 'cashier');
  const [shiftStartBalance, setShiftStartBalance] = useState(0);

  // Modals
  const [noteModal, setNoteModal] = useState<{ show: boolean; index?: number; value: string }>({ show: false, value: '' });
  const [selectionModal, setSelectionModal] = useState<{ show: boolean; product?: MenuItem }>({ show: false });
  const [selectedVar, setSelectedVar] = useState<ProductVariant | null>(null);
  const [selectedAds, setSelectedAds] = useState<ProductAddon[]>([]);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [showHeldPanel, setShowHeldPanel] = useState(false);
  const [editHeldId, setEditHeldId] = useState<string | null>(null);
  const [editHeldLabel, setEditHeldLabel] = useState('');
  const [lastOrder, setLastOrder] = useState<Order | null>(null);

  const { subtotal, serviceCharge, tax, total } = useCartCalculation(billLines, settings, orderType);
  const currency = language === 'ar' ? settings.currencyAr : settings.currencyEn;

  useEffect(() => {
    setRedeemPoints(0);
  }, [selectedCustomerId]);

  useEffect(() => {
    if (!loyaltyOn || !selectedCustomerId) {
      setLoyaltyQuote(null);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      api.loyalty.quote({
        customerId: selectedCustomerId,
        subtotal,
        source: selectedTable ? 'table' : 'pos',
        redeemPoints,
      })
        .then(res => { if (active) setLoyaltyQuote(res); })
        .catch(() => { if (active) setLoyaltyQuote(null); });
    }, 120);
    return () => { active = false; clearTimeout(timer); };
  }, [loyaltyOn, selectedCustomerId, subtotal, selectedTable, redeemPoints]);

  const loyaltyDiscount = loyaltyOn && selectedCustomerId ? Number(loyaltyQuote?.evaluation?.loyaltyDiscount || 0) : 0;
  const loyaltyRedeemValue = loyaltyOn && selectedCustomerId ? Number(loyaltyQuote?.evaluation?.redeemValue || 0) : 0;
  const payableTotal = Math.max(0, Math.round((total - loyaltyDiscount - loyaltyRedeemValue) * 100) / 100);
  const tender = cashTender(cashReceived, payableTotal);

  const getCategoryColor = (catId: string) => {
    if (catId === 'all') return '#2F6B3F';
    const index = categories.findIndex(c => c.id === catId);
    return CATEGORY_COLORS[index % CATEGORY_COLORS.length];
  };

  const getCustomerOrderItemNote = (item: any) =>
    item?.notes ?? item?.note ?? item?.specialRequest ?? item?.specialInstructions ?? '';

  const getCustomerOrderItemTotal = (item: any) => {
    const quantity = Number(item?.quantity || 1);
    const explicitLineTotal = Number(item?.lineTotal ?? item?.total ?? 0);
    if (explicitLineTotal > 0) {
      return explicitLineTotal;
    }
    const unitOrStored = Number(item?.totalItemPrice ?? 0);
    if (unitOrStored > 0) {
      const unitPrice = Number(item?.unitPrice ?? 0);
      if (unitPrice > 0 && Math.abs(unitOrStored - unitPrice) < 0.01) {
        return unitOrStored * quantity;
      }
      return unitOrStored > unitPrice && quantity > 1 && unitPrice > 0 ? unitOrStored : unitOrStored * quantity;
    }

    const matchedMenuItem = menuItems.find(menuItem =>
      menuItem.id === item?.id ||
      menuItem.nameAr === item?.nameAr ||
      menuItem.nameEn === item?.nameEn
    );

    const resolvedVariant = item?.selectedVariant
      ? (matchedMenuItem?.variants || []).find(v => v.id === item.selectedVariant.id) || item.selectedVariant
      : null;
    const resolvedAddons = Array.isArray(item?.selectedAddons)
      ? item.selectedAddons.map((a: any) => (matchedMenuItem?.addons || []).find(ma => ma.id === a.id) || a)
      : [];
    const unitPrice = calculateLineUnitPrice(matchedMenuItem || item, resolvedVariant, resolvedAddons);

    return calculateLineTotal(unitPrice, quantity);
  };

  const getCustomerOrderTotal = (order: any) => {
    const storedTotal = Number(order?.total ?? 0);
    if (storedTotal > 0) return storedTotal;
    return (order?.items || []).reduce((sum: number, item: any) => sum + getCustomerOrderItemTotal(item), 0);
  };

  const filteredCustomers = useMemo(() => {
    if (!customerSearch) return customers.slice(0, 50);
    const q = customerSearch.toLowerCase().trim();
    return customers.filter(c =>
      c.name.toLowerCase().includes(q) || (c.phone || '').toLowerCase().includes(q)
    ).slice(0, 50);
  }, [customers, customerSearch]);

  useEffect(() => {
    if (orderType === 'takeaway') {
      setSelectedCustomerId(''); setSelectedCustomerName(''); setCustomerSearch('');
      setShowCustomerDropdown(false);
    }
  }, [orderType]);

  useEffect(() => {
    const convertedStr = localStorage.getItem('convertedCustomerOrder');
    if (convertedStr) {
      try {
        const orderInfo = JSON.parse(convertedStr);
        if (orderInfo) {
          setOrderType(tabsOn && localStorage.getItem('selectedTableId') ? 'dine-in' : 'customer');
          const custPhone = orderInfo.customerPhone || '';
          const custName = orderInfo.customerName || 'عميل طاولة';
          let existingCust = customers.find(c => (custPhone && c.phone === custPhone) || c.name.toLowerCase() === custName.toLowerCase());
          
          if (!existingCust) {
            existingCust = {
              id: `c_${Date.now()}`,
              name: custName,
              phone: custPhone,
              balance: 0
            };
            addCustomer(existingCust);
          }
          
          setSelectedCustomerId(existingCust.id);
          setSelectedCustomerName(existingCust.name);
          setCustomerSearch(existingCust.name);
        }
      } catch(e) {}
      localStorage.removeItem('convertedCustomerOrder');
    }
  }, [customers, addCustomer]);

  // Opened from the tables page. Runs after the effect above, which also looks at this key.
  useEffect(() => {
    const id = localStorage.getItem('selectedTableId');
    if (!id) return;
    localStorage.removeItem('selectedTableId');
    if (!tabsOn) return;
    setSelectedTableId(id);
    setOrderType('dine-in');
  }, [tabsOn]);

  // Other devices can add to the same tables.
  useEffect(() => {
    if (!canDineIn) return;
    void refreshTables();
    const interval = setInterval(() => void refreshTables(), 5000);
    return () => clearInterval(interval);
  }, [canDineIn, refreshTables]);

  const handleOpenShift = async () => {
    if (shiftStartBalance < 0) { addToast('رصيد البداية لا يمكن أن يكون بالسالب', 'error'); return; }
    try {
      await openShift(user || 'guest', user || 'المستخدم', shiftStartBalance);
      setShowShiftModal(false);
    } catch (err: any) {
      addToast(err?.message || 'تعذر فتح الوردية', 'error');
    }
  };

  const askCloseShift = (thenLogout: boolean) => {
    setShowMenu(false);
    setCloseBalance('');
    setClosingShift({ thenLogout });
  };

  const handleCloseShift = async () => {
    if (closeBalance.trim() === '') { addToast(ar ? 'أدخل الرصيد الفعلي في الدرج أولاً' : 'Enter the actual drawer balance first', 'error'); return; }
    try {
      const summary = await closeShift(Number(closeBalance));
      const thenLogout = Boolean(closingShift?.thenLogout);
      setClosingShift(null);
      if (summary) {
        setCloseSummary({ summary, thenLogout });
      } else if (thenLogout) {
        logout();
      }
    } catch (err: any) {
      addToast(err?.message || 'تعذر إغلاق الوردية', 'error');
    }
  };

  const toggleAvailability = async (item: MenuItem) => {
    const available = !item.available;
    if (!await setItemAvailability(item.id, available)) return;
    addToast(available
      ? (ar ? `${item.nameAr}: رجع متاح` : `${item.nameEn} is available again`)
      : (ar ? `${item.nameAr}: بقى غير متاح في المنيو` : `${item.nameEn} is now out of stock`), 'success');
  };

  const handleProductClick = (item: MenuItem) => {
    if (!item.available) return;
    if (item.variants.length > 0 || item.addons.length > 0) {
      setSelectedVar(item.variants.length > 0 ? item.variants[0] : null);
      setSelectedAds([]);
      setSelectionModal({ show: true, product: item });
    } else {
      addToCart(item, null, []);
    }
  };

  const handleConfirmSelection = () => {
    if (selectionModal.product) {
      addToCart(selectionModal.product, selectedVar, selectedAds);
      setSelectionModal({ show: false });
    }
  };

  const handleHold = () => {
    if (cart.length === 0) return;
    holdOrder({ orderType, tableId: selectedTable?.id, customerName: selectedCustomerName, customerId: selectedCustomerId });
    addToast('تم تعليق الطلب', 'info');
    setCashReceived(''); setCashIsPreset(false);
    // reset customer
    setSelectedCustomerId(''); setSelectedCustomerName(''); setCustomerSearch('');
  };

  const handleResumeHeld = (id: string) => {
    const held = resumeOrder(id);
    if (held) {
      setOrderType(held.orderType || 'takeaway');
      setSelectedTableId(held.tableId || '');
      setSelectedCustomerName(held.customerName || '');
      setSelectedCustomerId(held.customerId || '');
      setCustomerSearch(held.customerName || '');
      setShowHeldPanel(false);
      setMobileView('cart');
      setCashReceived(''); setCashIsPreset(false);
      addToast('تم استئناف الطلب', 'success');
    }
  };

  const handleSelectCustomer = (id: string, name: string) => {
    setSelectedCustomerId(id);
    setSelectedCustomerName(name);
    setCustomerSearch(name);
    setShowCustomerDropdown(false);
  };

  const handleCreateCustomer = () => {
    if (!newCustomerName.trim()) { addToast('يرجى إدخال اسم العميل', 'error'); return; }
    const newC = { id: `c_${Date.now()}`, name: newCustomerName.trim(), phone: newCustomerPhone.trim(), balance: 0 };
    addCustomer(newC);
    handleSelectCustomer(newC.id, newC.name);
    setShowNewCustomerModal(false);
    setNewCustomerName(''); setNewCustomerPhone('');
    addToast('تم إضافة العميل', 'success');
  };

  const pressKey = (key: string) => {
    if (isQuickKey(key)) {
      setCashReceived(key === 'exact' ? total.toFixed(2) : key);
      setCashIsPreset(true);
      return;
    }
    setCashReceived(prev => pressCashKey(cashIsPreset && key !== 'back' ? '' : prev, key));
    setCashIsPreset(false);
  };

  const tabError = (code: string) => addToast((TAB_ERRORS[code] ?? { ar: 'تعذر تنفيذ العملية', en: 'Operation failed' })[ar ? 'ar' : 'en'], 'error');
  const newBatchId = () => `b${Date.now()}`;

  /**
   * Runs one change on the selected table, using the latest copy from the server. When `sameBill` is set
   * and another device changed the bill meanwhile, nothing happens: the cashier sees the new bill first.
   */
  const withTable = async (sameBill: boolean, run: (table: Table, all: Table[]) => void | Promise<void>) => {
    if (!selectedTable || tableBusy.current) return;
    tableBusy.current = true;
    try {
      const shown = tabSignature(selectedTable);
      const all = await refreshTables();
      const table = all.find(tb => tb.id === selectedTable.id);
      if (!table) { addToast(ar ? 'الطاولة اتحذفت' : 'This table was deleted', 'error'); return; }
      if (sameBill && tabSignature(table) !== shown) {
        setTableModal(null);
        addToast(ar ? `حساب ${table.name} اتغيّر من جهاز تاني، راجعه وجرّب تاني` : `${table.name}'s bill was changed on another device. Review it and try again`, 'error');
        return;
      }
      await run(table, all);
    } finally {
      tableBusy.current = false;
    }
  };

  /** Put the cart on the table's open bill without payment. */
  const sendCartToTable = () => withTable(false, table => {
    const r = sendToTable(table, cart, new Date().toISOString(), newBatchId());
    if (r.ok === false) { tabError(r.error); return; }
    updateTable(r.value);
    printSent(r.value);
    clearCart();
    setMobileView('items');
    addToast(ar ? `اتضافت الأصناف على ${table.name}` : `Added to ${table.name}`, 'success');
  });

  /** The kitchen's paper for the items that have just gone onto a table. */
  const printSent = (table: Table) => {
    const slip = sentSlip(table);
    if (slip) autoPrintKitchen({ slip, settings, currency, language });
  };

  const sentSlip = (table: Table): KitchenSlip | null => {
    const batch = table.tab?.batches.at(-1);
    return batch ? { tableName: table.name, cashier: user || undefined, createdAt: batch.sentAt, items: batch.lines } : null;
  };

  /** The table with the unsent cart on it, so nothing is lost when the bill moves or is split. */
  const withCart = (table: Table): Table | null => {
    if (cart.length === 0) return table;
    const r = sendToTable(table, cart, new Date().toISOString(), newBatchId());
    if (r.ok === false) { tabError(r.error); return null; }
    return r.value;
  };

  const handlePickTable = (otherId: string) => withTable(false, (current, all) => {
    const table = withCart(current);
    const other = all.find(tb => tb.id === otherId);
    if (!table || !other) return;
    const r = tableModal === 'merge' ? mergeTabs(table, other) : transferTab(table, other);
    if (r.ok === false) { tabError(r.error); return; }
    r.value.forEach(updateTable);
    if (cart.length > 0) printSent(table);
    clearCart();
    setTableModal(null);
    if (tableModal === 'merge') {
      addToast(ar ? `اتدمجت ${other.name} في ${table.name}` : `Merged ${other.name} into ${table.name}`, 'success');
    } else {
      setSelectedTableId(other.id);
      addToast(ar ? `اتنقل الحساب إلى ${other.name}` : `Bill moved to ${other.name}`, 'success');
    }
  });

  const tableFields = (table: Table) => ({ tableId: table.id, tableName: table.name });

  /** Pay the picked part of the table's bill as its own invoice; the rest stays on the table. */
  const paySplit = async (method: Order['paymentMethod'], taken: CartItem[]) => {
    if (checkoutLockRef.current) return;
    if (isTablePendingSync) {
      addToast(ar ? 'هذه الطاولة مستنية مزامنة بيعة سابقة، لا يمكن دفعها الآن' : 'This table has a sale pending sync and cannot be paid yet', 'error');
      return;
    }
    if (requiresShiftToSell(activeShift)) { setTableModal(null); setShowShiftModal(true); return; }
    checkoutLockRef.current = true;
    setIsSubmittingOrder(true);
    try {
      // Items put on the table on the way: printed with the receipt, or alone if the payment stops half way.
      let unsent: Table | null = null;
      await withTable(true, async current => {
        const hadNewCart = cart.length > 0;
        let table = withCart(current);
        if (!table) return;
        if (hadNewCart) {
          table = await saveTableNow(table);
          unsent = table;
          clearCart();
        }
        const after = removeFromTab(table, taken);
        if (after.ok === false) { tabError(after.error); return; }
        let identity: { id: string; orderNumber: string };
        try {
          identity = allocateOrderIdentity();
        } catch {
          addToast(ar ? 'الجهاز غير مسجل. يلزم الاتصال بالسيرفر أول مرة قبل البيع.' : 'Device not registered. Connect to server first.', 'error');
          return;
        }
        const part = linesTotal(taken);
        const now = new Date().toISOString();
        const order: Order & { tableSignature?: string; tableSplit?: boolean } = {
          id: identity.id, orderNumber: identity.orderNumber, items: taken,
          subtotal: part, discount: 0, serviceCharge: 0, tax: 0, total: part,
          paymentMethod: method, amountReceived: part, changeAmount: 0,
          source: 'split',
          type: 'dine-in', ...tableFields(table),
          tableSignature: tabSignature(table),
          tableSplit: true,
          customerId: selectedCustomerId || undefined, customerName: selectedCustomerName || undefined,
          status: 'completed', createdAt: now, completedAt: now,
          performedBy: { name: user || 'Anonymous', role: userRole || 'Unknown' }
        };
        const { order: saved, syncState } = await addOrder(order);
        void syncState;
        applyTableLocally(after.value);
        clearCart();
        setTableModal(null);
        setLastOrder(saved);
        setShowSuccessModal(true);
        autoPrintSale({ order: saved, settings, currency, language }, unsent && sentSlip(unsent));
        unsent = null;
      }).finally(() => { if (unsent) printSent(unsent); });
    } catch (err: any) {
      if (err?.code === 'PRICE_CHANGED') void refreshData();
      if (err?.code === 'TABLE_CHANGED') void refreshTables();
      addToast(err?.message || (ar ? 'تعذر حفظ الفاتورة' : 'Failed to save order'), 'error');
    } finally {
      checkoutLockRef.current = false;
      setIsSubmittingOrder(false);
    }
  };

  const finalizeOrder = async (method: 'cash' | 'instapay' | 'credit') => {
    if (checkoutLockRef.current) return;
    if (requiresShiftToSell(activeShift)) { setShowShiftModal(true); return; }
    if (billLines.length === 0) return;
    if (orderType === 'dine-in' && !selectedTable) { addToast(ar ? 'اختر الطاولة أولاً' : 'Select a table first', 'error'); return; }
    if (isTablePendingSync) { addToast(ar ? 'هذه الطاولة مستنية مزامنة بيعة سابقة، لا يمكن دفعها الآن' : 'This table has a sale pending sync and cannot be paid yet', 'error'); return; }
    if (orderType === 'customer' && !selectedCustomerName) { addToast('يرجى اختيار أو إدخال اسم العميل', 'error'); return; }
    if (method === 'credit' && !selectedCustomerId) { addToast(ar ? 'اختر العميل أولاً للبيع الآجل' : 'Select a customer first for credit sale', 'error'); return; }
    if (method === 'cash' && tender.shortfall > 0) { addToast(ar ? `المبلغ المستلم ناقص ${tender.shortfall.toFixed(2)}` : `Received amount is short by ${tender.shortfall.toFixed(2)}`, 'error'); return; }

    checkoutLockRef.current = true;
    setIsSubmittingOrder(true);
    try {
      const buildAndSaveOrder = async (tableCtx?: Table) => {
        let identity: { id: string; orderNumber: string };
        try {
          identity = allocateOrderIdentity();
        } catch {
          addToast(ar ? 'الجهاز غير مسجل. يلزم الاتصال بالسيرفر أول مرة قبل البيع.' : 'Device not registered. Connect to server first.', 'error');
          return null;
        }
        const itemsToBill = tableCtx && hasTab(tableCtx) ? tabLines(tableCtx) : [...billLines];
        const billSubtotal = tableCtx && hasTab(tableCtx) ? linesTotal(itemsToBill) : subtotal;
        const billTotal = tableCtx && hasTab(tableCtx)
          ? Math.max(0, Math.round((billSubtotal - loyaltyDiscount - loyaltyRedeemValue) * 100) / 100)
          : payableTotal;
        const order: Order & { tableSignature?: string; loyalty?: { redeemPoints?: number; rulesVersion?: number; clientLoyaltyDiscount?: number } } = {
          id: identity.id,
          orderNumber: identity.orderNumber,
          items: itemsToBill,
          subtotal: billSubtotal, discount: 0, serviceCharge, tax, total: billTotal,
          paymentMethod: method,
          amountReceived: method === 'cash' ? (tender.received || billTotal) : billTotal,
          changeAmount: method === 'cash' ? tender.change : 0,
          source: tableCtx ? 'table' : 'pos',
          type: orderType,
          ...(tableCtx ? { ...tableFields(tableCtx), tableSignature: hasTab(tableCtx) ? tabSignature(tableCtx) : '' } : {}),
          ...(loyaltyOn && selectedCustomerId ? {
            loyalty: {
              redeemPoints: Number(redeemPoints || 0),
              rulesVersion: 1,
              clientLoyaltyDiscount: loyaltyDiscount,
            },
          } : {}),
          customerId: selectedCustomerId || undefined,
          customerName: selectedCustomerName || undefined,
          status: 'completed',
          createdAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          performedBy: { name: user || 'Anonymous', role: userRole || 'Unknown' }
        };
        return await addOrder(order);
      };

      if (!selectedTable) {
        const res = await buildAndSaveOrder();
        if (res?.order) {
          clearCart();
          setLastOrder(res.order);
          setShowSuccessModal(true);
          autoPrintSale({ order: res.order, settings, currency, language }, orderSlip(res.order));
        }
        return;
      }

      let unsent: Table | null = null;
      await withTable(true, async current => {
        let table = current;
        if (cart.length > 0 && hasTab(current)) {
          const merged = withCart(current);
          if (!merged) return;
          table = await saveTableNow(merged);
          unsent = table;
        }
        const cooking = kitchenOn && table.tab?.batches.some(b => b.status === 'pending' || b.status === 'preparing');
        if (cooking && !await confirmAsync(ar ? 'فيه أصناف لسه ما خلصتش في المطبخ وهتختفي من شاشته. تقفل الحساب؟' : 'Some items are not ready yet and will leave the kitchen screen. Close the bill?')) return;
        const res = await buildAndSaveOrder(table);
        if (!res?.order) return;
        if (hasTab(table)) applyTableLocally(freeTable(table));
        clearCart();
        setLastOrder(res.order);
        setShowSuccessModal(true);
        // A table with a bill of its own was cooked round by round: only what was just added is new.
        const slip = !hasTab(table) ? orderSlip(res.order) : unsent && sentSlip(unsent);
        autoPrintSale({ order: res.order, settings, currency, language }, slip);
        unsent = null;
      }).finally(() => { if (unsent) printSent(unsent); });
    } catch (err: any) {
      if (err?.code === 'PRICE_CHANGED') void refreshData();
      if (err?.code === 'TABLE_CHANGED') void refreshTables();
      addToast(err?.message || (ar ? 'تعذر حفظ الفاتورة محليًا' : 'Failed to save order locally'), 'error');
    } finally {
      checkoutLockRef.current = false;
      setIsSubmittingOrder(false);
    }
  };

  const resetPOS = () => {
    clearCart(); setCashReceived('');
    setSelectedCustomerId(''); setSelectedCustomerName(''); setCustomerSearch('');
    setRedeemPoints(0); setLoyaltyQuote(null);
    setShowSuccessModal(false);
    setCashIsPreset(false);
    // after a split payment the rest of the bill is still on the table: stay on it
    setSelectedTableId(id => (hasTab(tables.find(tb => tb.id === id)) ? id : ''));
    setMobileView('items');
  };

  const handlePrintOrder = (order: Order, type: 'a4' | 'thermal') => {
    if (type === 'a4') printTaxInvoiceA4({ order, settings, currency, language });
    else printThermalReceipt({ order, settings, currency, language });
    resetPOS();
  };

  const handleAcceptCustomerOrder = async (id: string) => {
    try {
      await api.customerOrders.update(id, { status: 'accepted' });
      addToast(language === 'ar' ? 'تم قبول الطلب وجاري إعداده' : 'Order accepted', 'success');
      refreshCustomerOrders();
    } catch (err: any) {
      addToast(err.message || 'Error accepting order', 'error');
    }
  };

  const handleRejectCustomerOrder = async (id: string) => {
    try {
      await api.customerOrders.update(id, { status: 'rejected' });
      addToast(language === 'ar' ? 'تم رفض الطلب' : 'Order rejected', 'info');
      refreshCustomerOrders();
    } catch (err: any) {
      addToast(err.message || 'Error rejecting order', 'error');
    }
  };

  const handleConvertCustomerOrder = async (order: any) => {
    try {
      clearCart();
      const entries = convertCustomerOrderToCartItems(order, menuItems);
      for (const entry of entries) {
        addToCart(entry.menuItem, entry.variant, entry.addons, entry.note, entry.quantity);
      }
      const table = tabsOn ? findTableByNumber(tables, order.tableNumber) : undefined;
      setOrderType(table ? 'dine-in' : 'customer');
      setSelectedTableId(table?.id || '');

      const custPhone = order.customerPhone || order.phone || '';
      const custName = order.customerName || 'عميل طاولة';
      let existingCust = customers.find(c => (custPhone && c.phone === custPhone) || c.name.toLowerCase() === custName.toLowerCase());
      
      if (!existingCust) {
        existingCust = {
          id: `c_${Date.now()}`,
          name: custName,
          phone: custPhone,
          balance: 0
        };
        addCustomer(existingCust);
      }
      
      setSelectedCustomerId(existingCust.id);
      setSelectedCustomerName(existingCust.name);
      setCustomerSearch(existingCust.name);
      
      // Update status to completed
      await api.customerOrders.update(order.id, { status: 'completed' });
      setShowCustomerOrdersModal(false);
      setMobileView('cart');
      addToast(language === 'ar' ? 'تم تحويل الطلب للفاتورة الحالية' : 'Order converted to cart', 'success');
      refreshCustomerOrders();
    } catch (err: any) {
      addToast(err.message || 'Error converting order', 'error');
    }
  };

  const pendingOrders = useMemo(() => customerOrders.filter(o => o.status === 'pending'), [customerOrders]);
  const acceptedOrders = useMemo(() => customerOrders.filter(o => o.status === 'accepted'), [customerOrders]);

  const qrCount = pendingOrders.length + acceptedOrders.length;

  const filteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return menuItems.filter(item =>
      (selectedCategoryId === 'all' || item.categoryId === selectedCategoryId) &&
      (!q || item.nameAr.toLowerCase().includes(q) || item.nameEn.toLowerCase().includes(q)));
  }, [menuItems, selectedCategoryId, itemSearch]);

  // Enter in the search box adds the item once the search narrows down to one.
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const sellable = filteredItems.filter(i => i.available);
    if (!itemSearch.trim() || sellable.length !== 1) return;
    handleProductClick(sellable[0]);
    setItemSearch('');
  };

  // The ref always holds the latest handler, so the shortcuts never act on stale state.
  const shortcuts = useRef<(e: KeyboardEvent) => void>(() => {});
  shortcuts.current = e => {
    if (e.repeat) return;
    if (showSuccessModal) {
      if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); resetPOS(); }
      return;
    }
    if (!['F1', 'F2', 'F3', 'F4'].includes(e.key)) return;
    e.preventDefault();
    if (showMenu || showHeldPanel || showShiftModal || closingShift || tableModal || showCustomerOrdersModal || showNewCustomerModal || noteModal.show || selectionModal.show || checkoutLockRef.current) return;
    if (e.key === 'F1' && canCash) void finalizeOrder('cash');
    else if (e.key === 'F2' && canInstapay) void finalizeOrder('instapay');
    else if (e.key === 'F3' && canCredit) void finalizeOrder('credit');
    else if (e.key === 'F4' && holdOn) handleHold();
  };
  const barcodeOn = isOn('cap:pos.barcode');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => shortcuts.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!barcodeOn) return;
    const onScan = createBarcodeScannerHandler({
      onScan: code => {
        const found = findMenuItemByBarcode(menuItems, code);
        if (found && found.available) {
          handleProductClick(found);
          addToast(ar ? `تمت إضافة: ${found.nameAr}` : `Added: ${found.nameEn}`, 'success');
        }
      },
    });
    window.addEventListener('keydown', onScan);
    return () => window.removeEventListener('keydown', onScan);
  }, [barcodeOn, menuItems, ar]);

  const itemsCount = billLines.reduce((n, i) => n + i.quantity, 0);
  const narrowHidden = (view: 'items' | 'cart') => (mobileView === view ? '' : 'pos-hide-narrow');

  return (
    <div className="pos-screen font-cairo">

      {/* Shift closed overlay */}
      {!activeShift && userRole === 'cashier' && (
        <div className="pos-overlay">
          <div className="bg-surface p-6 rounded-3xl border border-primary/20 shadow-2xl text-center w-full max-w-sm">
            <DoorOpen size={36} className="text-primary mx-auto mb-3" />
            <h3 className="text-xl font-black text-textPrimary mb-2">{ar ? 'الوردية مغلقة' : 'Shift closed'}</h3>
            <p className="text-secondary font-bold mb-4 text-sm">{ar ? 'يجب فتح وردية جديدة للبدء' : 'Open a new shift to begin'}</p>
            <div className="space-y-2">
              <Button fullWidth onClick={() => setShowShiftModal(true)}>{ar ? 'بدء الوردية' : 'Start shift'}</Button>
              <button onClick={() => setShowMenu(true)} className="w-full py-2 text-sm font-black text-secondary">{ar ? 'القائمة' : 'Menu'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Category rail */}
      <nav aria-label={ar ? 'الأقسام' : 'Categories'} className={`pos-rail pos-panel no-print ${narrowHidden('items')}`}>
        {[{ id: 'all', nameAr: 'الكل', nameEn: 'All' }, ...categories].map(cat => (
          <button key={cat.id} className={`pos-cat ${(ar ? cat.nameAr : cat.nameEn).split(' ').some(w => w.length > 9) ? 'is-long' : ''}`} aria-pressed={selectedCategoryId === cat.id}
            style={cat.id !== 'all' && selectedCategoryId !== cat.id ? { borderColor: getCategoryColor(cat.id) } : undefined}
            onClick={() => setSelectedCategoryId(cat.id)}>
            {ar ? cat.nameAr : cat.nameEn}
          </button>
        ))}
      </nav>

      <main className={`pos-main no-print ${narrowHidden('items')}`}>
        <header className="pos-bar pos-panel">
          <button className="pos-pill" onClick={() => setShowMenu(true)}><MenuIcon size={18} /> {ar ? 'القائمة' : 'Menu'}</button>
          <div className="pos-title">
            <h1 className="font-black text-base truncate">{ar ? settings.restaurantNameAr : settings.restaurantNameEn}</h1>
            <p className="text-xs font-bold truncate text-secondary">{user}</p>
          </div>
          <form role="search" className="pos-scan" onSubmit={handleSearchSubmit}>
            <Search size={16} aria-hidden />
            <input aria-label={ar ? 'بحث عن صنف' : 'Search items'} placeholder={ar ? 'بحث عن صنف' : 'Search items'} autoComplete="off" dir="auto"
              value={itemSearch} onChange={e => setItemSearch(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setItemSearch(''); }} />
          </form>
          <button className={`pos-pill ${isCompactView ? 'is-on' : ''}`} aria-label={ar ? 'عرض مصغر' : 'Compact view'} aria-pressed={isCompactView} onClick={() => setIsCompactView(!isCompactView)}><LayoutGrid size={18} /></button>
          <button className="pos-pill" aria-label={ar ? 'التبديل للإنجليزية' : 'Switch to Arabic'} onClick={() => setLanguage(ar ? 'en' : 'ar')}><Globe size={16} /> {ar ? 'EN' : 'AR'}</button>
          <button className="pos-pill" aria-label={ar ? 'تغيير المظهر' : 'Toggle theme'} onClick={toggleTheme}>{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
          <SyncQueueControl />
          <NotificationBell className="pos-pill" />
          {(qrOn || qrCount > 0) && (
            <button className={`pos-pill ${pendingOrders.length > 0 ? 'is-on' : ''}`} aria-label={ar ? 'طلبات QR' : 'QR orders'} title={ar ? 'طلبات QR' : 'QR orders'} onClick={() => setShowCustomerOrdersModal(true)}>
              <Smartphone size={18} /> <span className="pos-label">{ar ? 'طلبات QR' : 'QR orders'}</span>
              {qrCount > 0 && <span className="pos-badge">{qrCount}</span>}
            </button>
          )}
          {(holdOn || canDineIn || heldOrders.length > 0) && (
            <button className="pos-pill" aria-label={ar ? 'الطلبات المعلقة' : 'Held orders'} title={ar ? 'الطلبات المعلقة' : 'Held orders'} onClick={() => setShowHeldPanel(true)}>
              <PauseCircle size={18} /> <span className="pos-label">{ar ? 'المعلقة' : 'Held'}</span>
              {heldOrders.length + openTables.length > 0 && <span className="pos-badge">{heldOrders.length + openTables.length}</span>}
            </button>
          )}
          {!activeShift ? (
            <button className="pos-pill is-on" onClick={() => setShowShiftModal(true)}><DoorOpen size={18} /> {ar ? 'فتح وردية' : 'Open shift'}</button>
          ) : (
            <button className="pos-pill" onClick={() => askCloseShift(false)}><DoorClosed size={18} /> {ar ? 'الوردية' : 'Shift'}</button>
          )}
          {canOpen('dashboard', role) && <button className="pos-pill" aria-label={ar ? 'خروج' : 'Exit'} title={ar ? 'خروج' : 'Exit'} onClick={() => navigate('/')}><X size={18} /> <span className="pos-label-exit">{ar ? 'خروج' : 'Exit'}</span></button>}
        </header>

        <div className="pos-scroll custom-scrollbar">
          {filteredItems.length === 0 ? (
            <div className="pos-empty"><ShoppingBag size={40} /><p>{ar ? 'لا توجد أصناف' : 'No items found'}</p></div>
          ) : (
            <div className={`pos-grid ${isCompactView ? 'is-compact' : ''}`}>
              {filteredItems.map(item => {
                const count = cart.filter(i => i.id === item.id).reduce((sum, i) => sum + i.quantity, 0);
                const category = categories.find(c => c.id === item.categoryId);
                const Icon = CATEGORY_ICONS.find(([re]) => re.test(`${category?.nameAr} ${category?.nameEn}`))?.[1] || Utensils;
                return (
                  <HoldTile key={item.id} className={count > 0 ? 'is-picked' : ''} available={item.available}
                    holdLabel={item.available ? (ar ? 'هيبقى غير متاح' : 'Marking out of stock') : (ar ? 'هيرجع متاح' : 'Making available')}
                    onTap={() => handleProductClick(item)} onHold={() => void toggleAvailability(item)}>
                    {item.image
                      ? <img src={item.image} alt="" className="pos-dot" />
                      : <span className="pos-dot" style={{ backgroundColor: getCategoryColor(item.categoryId) }}><Icon size={30} /></span>}
                    <span className="pos-name">{ar ? item.nameAr : item.nameEn}</span>
                    <span className="pos-price">{item.basePrice} {currency}</span>
                    {count > 0 && <span className="pos-count">{count}</span>}
                    {!item.available && <span className="pos-out">{ar ? 'غير متاح' : 'Out of stock'}</span>}
                  </HoldTile>
                );
              })}
            </div>
          )}
        </div>

        <button onClick={() => setMobileView('cart')} className="pos-pay credit pos-only-narrow">
          <ShoppingBag size={20} /> {ar ? 'السلة' : 'Cart'} ({itemsCount}) · {total.toFixed(2)} {currency}
        </button>
      </main>

      {/* Order panel */}
      <aside className={`pos-order pos-panel custom-scrollbar no-print ${narrowHidden('cart')}`}>
        <button onClick={() => setMobileView('items')} className="pos-pill pos-only-narrow">{ar ? '→ الرجوع للأصناف' : '← Back to items'}</button>

        <div className="pos-between">
          <h2 className="font-black text-base">{ar ? 'فاتورة' : 'Invoice'} <span className="text-primary">#{nextOrderPreview || '--'}</span></h2>
          {holdOn && <button className="pos-pill is-small" disabled={cart.length === 0} onClick={handleHold}><PauseCircle size={15} /> {ar ? 'تعليق F4' : 'Hold F4'}</button>}
        </div>

        {showTypeSwitch && (
          <div className="pos-row">
            <div className="pos-seg">
              {orderTypes.map(type => (
                <button key={type} aria-pressed={orderType === type} onClick={() => setOrderType(type)}>{ORDER_TYPES[type][ar ? 'ar' : 'en']}</button>
              ))}
            </div>
          </div>
        )}

        {orderType === 'dine-in' && (
          <div className="pos-row flex items-center gap-2">
            <SelectField value={selectedTable?.id ?? ''} onChange={(v: string) => setSelectedTableId(v)}>
              <option value="">{tables.length === 0 ? (ar ? 'مفيش طاولات، ضيفها من إدارة الطاولات' : 'No tables yet. Add them in Tables Management') : (ar ? 'اختر الطاولة' : 'Select a table')}</option>
              {tables.filter(tb => tabsOn || hasTab(tb)).map(tb => {
                const fl = floors.find(f => f.id === tb.floorId);
                const areaLbl = tb.areaType === 'outdoor' ? (ar ? 'خارجي' : 'Outdoor') : (ar ? 'داخلي' : 'Indoor');
                const floorPrefix = fl && floors.length > 1 ? `${ar ? fl.nameAr : fl.nameEn} · ` : '';
                return (
                  <option key={tb.id} value={tb.id}>
                    {floorPrefix}{tb.name} ({areaLbl}){hasTab(tb) ? ` · ${ar ? 'مفتوحة' : 'Open'} · ${linesTotal(tabLines(tb)).toFixed(2)}` : ''}
                  </option>
                );
              })}
            </SelectField>
            <button
              type="button"
              className="pos-pill shrink-0"
              aria-label={ar ? 'اختيار من خريطة الصالة' : 'Pick from floor map'}
              title={ar ? 'اختيار من خريطة الصالة' : 'Pick from floor map'}
              onClick={() => setShowFloorPicker(true)}
            >
              <MapIcon size={15} /> {ar ? 'الخريطة' : 'Map'}
            </button>
          </div>
        )}

        {selectedTable && (
          <div className="pos-row pos-table-actions">
            {tabsOn && <button className="pos-pill" disabled={cart.length === 0} onClick={sendCartToTable}><Send size={15} /> {kitchenOn ? (ar ? 'للمطبخ' : 'To kitchen') : (ar ? 'للطاولة' : 'To table')}</button>}
            {isOn('cap:tables.split') && <button className="pos-pill" disabled={billLines.length === 0} onClick={() => setTableModal('split')}><SplitSquareHorizontal size={15} /> {ar ? 'تقسيم' : 'Split'}</button>}
            {isOn('cap:tables.move') && (
              <>
                <button className="pos-pill" disabled={billLines.length === 0} onClick={() => setTableModal('merge')}><Combine size={15} /> {ar ? 'دمج' : 'Merge'}</button>
                <button className="pos-pill" disabled={onTable.length === 0} onClick={() => setTableModal('transfer')}><ArrowLeftRight size={15} /> {ar ? 'نقل' : 'Transfer'}</button>
              </>
            )}
          </div>
        )}

        <div className="pos-row">
          {orderType !== 'takeaway' ? (
            <>
              <div className={`pos-customer ${selectedCustomerId ? 'is-set' : ''}`}>
                <input role="combobox" aria-expanded={showCustomerDropdown} aria-controls="pos-customers" aria-label={ar ? 'العميل' : 'Customer'} className="pos-field" autoComplete="off"
                  placeholder={orderType === 'dine-in' ? (ar ? 'العميل (اختياري)' : 'Customer (optional)') : (ar ? 'اختر العميل بالاسم أو الهاتف' : 'Find a customer by name or phone')}
                  value={customerSearch}
                  onChange={e => { setCustomerSearch(e.target.value); setSelectedCustomerId(''); setSelectedCustomerName(''); setShowCustomerDropdown(true); }}
                  onFocus={() => setShowCustomerDropdown(true)}
                  onBlur={() => setShowCustomerDropdown(false)}
                  onKeyDown={e => {
                    if (e.key === 'Escape') setShowCustomerDropdown(false);
                    if (e.key === 'Enter' && showCustomerDropdown && filteredCustomers[0]) handleSelectCustomer(filteredCustomers[0].id, filteredCustomers[0].name);
                  }} />
                {customerSearch && (
                  <button className="pos-customer-clear" aria-label={ar ? 'مسح العميل' : 'Clear customer'}
                    onClick={() => { setSelectedCustomerId(''); setSelectedCustomerName(''); setCustomerSearch(''); }}><X size={15} /></button>
                )}
                {showCustomerDropdown && (
                  /* mousedown would blur the input and close the list before the click lands */
                  <div id="pos-customers" role="listbox" className="pos-options custom-scrollbar" onMouseDown={e => e.preventDefault()}>
                    {(selectedCustomerId ? customers.slice(0, 50) : filteredCustomers).map(c => (
                      <button key={c.id} role="option" aria-selected={c.id === selectedCustomerId} onClick={() => handleSelectCustomer(c.id, c.name)}>
                        <span className="truncate">{c.name}</span><small dir="ltr">{c.phone}</small>
                      </button>
                    ))}
                    {!selectedCustomerId && filteredCustomers.length === 0 && <p className="p-4 text-center text-xs font-bold text-secondary">{ar ? 'لا يوجد عميل بهذا الاسم' : 'No matching customer'}</p>}
                  </div>
                )}
              </div>
              <button className="pos-pill is-small" onClick={() => { setShowNewCustomerModal(true); setNewCustomerName(selectedCustomerId ? '' : customerSearch); setNewCustomerPhone(''); }}><UserPlus size={15} /> {ar ? 'جديد' : 'New'}</button>
            </>
          ) : (
            <input className="pos-field" aria-label={ar ? 'العميل' : 'Customer'} disabled value={ar ? 'عميل نقدي' : 'Walk-in customer'} />
          )}
        </div>

        {loyaltyOn && selectedCustomerId && loyaltyQuote?.customer && (
          <div className="rounded-xl bg-primary/10 border border-primary/30 px-3 py-2 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-black text-primary flex items-center gap-1">
                <Gift size={14} />
                {ar ? `نقاط: ${loyaltyQuote.customer.pointsBalance}` : `Points: ${loyaltyQuote.customer.pointsBalance}`}
                <span className="text-secondary font-bold">
                  ({(Number(loyaltyQuote.customer.pointsBalance || 0) * Number(loyaltyQuote.settings?.pointValue || 0.5)).toFixed(2)} {currency})
                </span>
              </span>
              <span className="text-secondary font-bold">
                {ar ? `طلبات: ${loyaltyQuote.customer.ordersCount}` : `Orders: ${loyaltyQuote.customer.ordersCount}`}
              </span>
            </div>
            {loyaltyDiscount > 0 && (
              <div className="flex items-center justify-between text-emerald-500 font-black">
                <span>{ar ? `خصم ولاء (${loyaltyQuote.evaluation?.applied?.[0]?.name || 'تلقائي'})` : 'Loyalty discount'}</span>
                <span>-{loyaltyDiscount.toFixed(2)} {currency}</span>
              </div>
            )}
            {loyaltyQuote.evaluation?.nextReward && (
              <p className="text-secondary font-bold">
                {ar
                  ? `فاضل ${loyaltyQuote.evaluation.nextReward.ordersLeft} طلب على «${loyaltyQuote.evaluation.nextReward.ruleName}»`
                  : `${loyaltyQuote.evaluation.nextReward.ordersLeft} orders left for "${loyaltyQuote.evaluation.nextReward.ruleName}"`}
              </p>
            )}
            {canRedeemLoyalty && Number(loyaltyQuote.evaluation?.maxRedeemablePoints || 0) > 0 && (
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-primary/20">
                {redeemPoints > 0 ? (
                  <>
                    <div className="flex items-center gap-1.5">
                      <span className="font-black text-textPrimary">{ar ? 'استبدال:' : 'Redeem:'}</span>
                      <input
                        type="number"
                        min={loyaltyQuote.settings?.minRedeem || 20}
                        max={loyaltyQuote.evaluation.maxRedeemablePoints}
                        value={redeemPoints}
                        onChange={e => {
                          const v = Math.max(0, Math.min(Number(loyaltyQuote.evaluation.maxRedeemablePoints), Math.floor(Number(e.target.value) || 0)));
                          setRedeemPoints(v);
                        }}
                        className="w-16 px-2 py-1 text-center font-black text-xs rounded-lg"
                      />
                      <span className="text-emerald-500 font-black">(-{loyaltyRedeemValue.toFixed(2)})</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRedeemPoints(0)}
                      className="text-red-500 font-black px-2 py-1 rounded-lg bg-background border border-cardAccent"
                    >
                      {ar ? 'إلغاء' : 'Clear'}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setRedeemPoints(Number(loyaltyQuote.evaluation.maxRedeemablePoints))}
                    className="w-full py-1.5 rounded-lg bg-primary text-white font-black text-xs"
                  >
                    {ar
                      ? `استخدم النقاط (${loyaltyQuote.evaluation.maxRedeemablePoints} نقطة = ${(loyaltyQuote.evaluation.maxRedeemablePoints * Number(loyaltyQuote.settings?.pointValue || 0.5)).toFixed(2)} ${currency})`
                      : `Use Points (${loyaltyQuote.evaluation.maxRedeemablePoints} pts)`}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div className="pos-lines custom-scrollbar">
          {selectedTable && onTable.length > 0 && (
            <div className="pos-on-table">
              <p>{ar ? `على ${selectedTable.name}` : `On ${selectedTable.name}`}</p>
              {onTable.map((l, i) => (
                <div key={i}>
                  <span>{l.quantity}×</span>
                  <span className="flex-1 truncate">{[ar ? l.nameAr : l.nameEn, l.selectedVariant && (ar ? l.selectedVariant.nameAr : l.selectedVariant.nameEn), l.notes].filter(Boolean).join(' · ')}</span>
                  <span>{(l.totalItemPrice * l.quantity).toFixed(2)}</span>
                </div>
              ))}
            </div>
          )}
          {cart.length === 0 ? onTable.length === 0 && <div className="pos-empty"><ShoppingBag size={28} /><p>{ar ? 'السلة فارغة' : 'Cart is empty'}</p></div> : cart.map((item, idx) => {
            const details = [
              item.selectedVariant && (ar ? item.selectedVariant.nameAr : item.selectedVariant.nameEn),
              ...(item.selectedAddons ?? []).map(a => (ar ? a.nameAr : a.nameEn)),
              item.notes,
            ].filter(Boolean).join(' · ');
            return (
              <div key={idx} className="pos-line">
                <button className="pos-round" aria-label={ar ? 'زيادة' : 'Increase'} onClick={() => updateQuantity(idx, 1)}><Plus size={16} /></button>
                <span className="w-6 text-center text-sm font-black">{item.quantity}</span>
                <button className="pos-round" aria-label={ar ? 'إنقاص' : 'Decrease'} onClick={() => updateQuantity(idx, -1)}><Minus size={16} /></button>
                <div className="pos-line-name">{ar ? item.nameAr : item.nameEn}{details && <small>{details}</small>}</div>
                <span className="text-sm font-black">{(item.totalItemPrice * item.quantity).toFixed(2)}</span>
                <button className="pos-round" aria-label={ar ? 'ملاحظة' : 'Note'} onClick={() => setNoteModal({ show: true, index: idx, value: item.notes || '' })}><MessageSquare size={14} /></button>
                <button className="pos-round" aria-label={ar ? 'حذف' : 'Remove'} onClick={() => removeFromCart(idx)}><Trash2 size={14} /></button>
              </div>
            );
          })}
        </div>

        <div className="pos-total">
          <div>
            <span className="font-black text-sm">{ar ? `الإجمالي (${currency})` : `Total (${currency})`}</span>
            {(tax > 0 || serviceCharge > 0 || loyaltyDiscount > 0 || loyaltyRedeemValue > 0) && (
              <small>
                {[
                  loyaltyDiscount > 0 && `${ar ? 'ولاء' : 'Loyalty'} -${loyaltyDiscount.toFixed(2)}`,
                  loyaltyRedeemValue > 0 && `${ar ? 'نقاط' : 'Points'} -${loyaltyRedeemValue.toFixed(2)}`,
                  tax > 0 && `${ar ? 'ضريبة' : 'Tax'} ${tax.toFixed(2)}`,
                  serviceCharge > 0 && `${ar ? 'خدمة' : 'Service'} ${serviceCharge.toFixed(2)}`,
                ].filter(Boolean).join(' · ')}
              </small>
            )}
          </div>
          <strong>{payableTotal.toFixed(2)}</strong>
        </div>

        {canCash && (
          <>
            <div className="pos-row">
              <input aria-label={ar ? 'المبلغ المستلم' : 'Cash received'} inputMode="decimal" placeholder={ar ? 'المبلغ المستلم' : 'Cash received'} className="pos-field text-center"
                value={cashReceived} onChange={e => { setCashReceived(sanitizeCash(e.target.value)); setCashIsPreset(false); }} />
              <span className={`pos-change ${tender.shortfall > 0 ? 'is-short' : ''}`}>
                {tender.shortfall > 0 ? `${ar ? 'ناقص' : 'Short'} ${tender.shortfall.toFixed(2)}` : `${ar ? 'الباقي' : 'Change'} ${tender.change.toFixed(2)}`}
              </span>
            </div>
            <div className="pos-keys" dir="ltr">
              {KEYPAD.map(key => (
                <button key={key} className={isQuickKey(key) ? 'is-quick' : key === 'C' ? 'is-clear' : ''} onClick={() => pressKey(key)}
                  aria-label={key === 'back' ? (ar ? 'مسح رقم' : 'Backspace') : key === 'C' ? (ar ? 'مسح المبلغ' : 'Clear amount') : undefined}>
                  {key === 'back' ? <Delete size={18} /> : key === 'exact' ? (ar ? 'بالضبط' : 'Exact') : key}
                </button>
              ))}
            </div>
          </>
        )}

        {isTablePendingSync && (
          <div className="mb-2 px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-400 text-xs font-black text-center">
            {ar ? 'مستنية مزامنة — الدفع مقفول لحين وصول البيعة السابقة' : 'Pending sync — payment locked until previous sale syncs'}
          </div>
        )}

        <div className="pos-row">
          {canCash && <button className="pos-pay cash" disabled={isSubmittingOrder || isTablePendingSync || billLines.length === 0 || tender.shortfall > 0} onClick={() => void finalizeOrder('cash')}><Coins size={20} /> {ar ? 'نقدي F1' : 'Cash F1'}</button>}
          {canInstapay && <button className="pos-pay instapay" disabled={isSubmittingOrder || isTablePendingSync || billLines.length === 0} onClick={() => void finalizeOrder('instapay')}><Smartphone size={18} /> InstaPay</button>}
          {canCredit && <button className="pos-pay credit" disabled={isSubmittingOrder || isTablePendingSync || billLines.length === 0 || !selectedCustomerId} onClick={() => void finalizeOrder('credit')}><Banknote size={18} /> {ar ? 'آجل' : 'Credit'}</button>}
        </div>
      </aside>

      {tableModal === 'split' && selectedTable && (
        <SplitBillModal key={tabSignature(selectedTable)} ar={ar} currency={currency} table={selectedTable} lines={billLines} onPay={paySplit} onClose={() => setTableModal(null)}
          methods={[
            ...(canCash ? [{ id: 'cash' as const, disabled: isSubmittingOrder }] : []),
            ...(canInstapay ? [{ id: 'instapay' as const, disabled: isSubmittingOrder }] : []),
            ...(canCredit ? [{ id: 'credit' as const, disabled: isSubmittingOrder || !selectedCustomerId }] : []),
          ]} />
      )}
      {(tableModal === 'merge' || tableModal === 'transfer') && selectedTable && (
        <TablePickModal ar={ar} currency={currency} mode={tableModal} table={selectedTable} tables={tables} onPick={handlePickTable} onClose={() => setTableModal(null)} />
      )}

      {showFloorPicker && (
        <FloorMapPickerModal
          isOpen
          ar={ar}
          currency={currency}
          floors={floors}
          tables={tables.filter(tb => tabsOn || hasTab(tb))}
          customerOrders={customerOrders}
          selectedTableId={selectedTable?.id}
          onSelect={tb => setSelectedTableId(tb.id)}
          onClose={() => setShowFloorPicker(false)}
        />
      )}

      {/* Navigation menu (this screen has no sidebar) */}
      {showMenu && (
        <Modal isOpen onClose={() => setShowMenu(false)}>
          <Modal.Header title={ar ? 'القائمة' : 'Menu'} />
          <Modal.Body>
            <div className="grid grid-cols-2 gap-2">
              {nav(role).flatMap(g => g.items).filter(p => p.id !== 'pos').map(p => {
                const Icon = moduleIcon(p.icon);
                return (
                  <button key={p.id} onClick={() => navigate(p.path)} className="flex items-center gap-2 bg-background border border-cardAccent rounded-xl px-4 py-3 text-sm font-black text-start">
                    <Icon size={18} className="text-primary shrink-0" /> {ar ? p.labelAr : p.labelEn}
                  </button>
                );
              })}
              <button onClick={() => (activeShift && userRole === 'cashier' ? askCloseShift(true) : logout())} className="col-span-2 flex items-center justify-center gap-2 bg-background border border-cardAccent rounded-xl px-4 py-3 text-sm font-black text-red-500">
                <LogOut size={18} /> {ar ? 'تسجيل الخروج' : 'Sign out'}
              </button>
            </div>
          </Modal.Body>
        </Modal>
      )}

      {/* Close shift */}
      {closingShift && activeShift && (
        <Modal isOpen onClose={() => setClosingShift(null)}>
          <Modal.Header title={ar ? 'إغلاق الوردية' : 'Close shift'} subtitle={activeShift.userName} />
          <Modal.Body>
            <div className="space-y-4">
              <label className="block space-y-2">
                <span className="text-xs font-black text-secondary">{ar ? 'الرصيد الفعلي بالدرج' : 'Actual drawer balance'}</span>
                <input autoFocus inputMode="decimal" placeholder="0.00" className="w-full px-3 py-2 bg-background border border-cardAccent rounded-xl text-textPrimary font-black text-xl text-center outline-none"
                  value={closeBalance} onChange={e => setCloseBalance(sanitizeCash(e.target.value))} />
              </label>
            </div>
          </Modal.Body>
          <Modal.Footer>
            <div className="grid grid-cols-2 gap-2 w-full">
              <Button variant="outline" onClick={() => setClosingShift(null)}>{ar ? 'إلغاء' : 'Cancel'}</Button>
              <Button variant="danger" onClick={handleCloseShift}>{closingShift.thenLogout ? (ar ? 'إغلاق وخروج' : 'Close and sign out') : (ar ? 'إغلاق الوردية' : 'Close shift')}</Button>
            </div>
          </Modal.Footer>
        </Modal>
      )}

      {/* Persistent Shift Close Summary */}
      {closeSummary && (
        <Modal isOpen onClose={() => { const doLogout = closeSummary.thenLogout; setCloseSummary(null); if (doLogout) logout(); }}>
          <Modal.Header title={ar ? 'تقرير إغلاق الوردية' : 'Shift Close Report'} subtitle={closeSummary.summary.userName} />
          <Modal.Body>
            <div className="space-y-2 text-sm">
              {[
                [ar ? 'رصيد البداية' : 'Start balance', closeSummary.summary.startBalance],
                [ar ? 'مبيعات نقدي' : 'Cash sales', closeSummary.summary.cashSales],
                [ar ? 'مبيعات InstaPay' : 'InstaPay sales', closeSummary.summary.instapaySales],
                [ar ? 'مبيعات آجل' : 'Credit sales', closeSummary.summary.creditSales],
                [ar ? 'التحصيلات' : 'Collections', closeSummary.summary.collections],
                [ar ? 'المصروفات' : 'Expenses', closeSummary.summary.expenses],
                [ar ? 'المرتجعات / الملغي' : 'Voids', closeSummary.summary.voids],
                [ar ? 'الرصيد المتوقع' : 'Expected balance', closeSummary.summary.expectedBalance ?? 0],
                [ar ? 'الرصيد الفعلي' : 'Actual balance', closeSummary.summary.endBalance ?? 0],
              ].map(([label, val]) => (
                <div key={String(label)} className="flex justify-between items-center bg-background px-3 py-2 rounded-xl border border-cardAccent font-bold">
                  <span className="text-secondary">{label}</span>
                  <span className="text-textPrimary">{Number(val || 0).toFixed(2)} {currency}</span>
                </div>
              ))}
              {(() => {
                const variance = Number((closeSummary.summary as any).variance ?? ((closeSummary.summary.endBalance ?? 0) - (closeSummary.summary.expectedBalance ?? 0)));
                return (
                  <div className={`flex justify-between items-center px-3 py-2.5 rounded-xl border font-black ${variance < 0 ? 'bg-red-500/10 border-red-500/30 text-red-500' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500'}`}>
                    <span>{ar ? 'العجز / الزيادة' : 'Variance'}</span>
                    <span>{variance.toFixed(2)} {currency}</span>
                  </div>
                );
              })()}
            </div>
          </Modal.Body>
          <Modal.Footer>
            <Button className="w-full" onClick={() => { const doLogout = closeSummary.thenLogout; setCloseSummary(null); if (doLogout) logout(); }}>
              {closeSummary.thenLogout ? (ar ? 'تسجيل الخروج' : 'Sign out') : (ar ? 'إغلاق' : 'Close')}
            </Button>
          </Modal.Footer>
        </Modal>
      )}

      {/* ═══════════════════════════════════ MODALS ═══════════════════════════════════ */}

      {/* Product Selection Modal */}
      {selectionModal.show && selectionModal.product && (
        <Modal isOpen onClose={() => setSelectionModal({ show: false })}>
          <Modal.Header title="تخصيص الصنف" subtitle={language === 'ar' ? selectionModal.product.nameAr : selectionModal.product.nameEn} />
          <Modal.Body>
            <div className="space-y-5">
              {selectionModal.product.variants.length > 0 && (
                <div>
                  <h4 className="text-[10px] font-black text-secondary uppercase mb-2 flex items-center gap-1"><Settings2 size={11} /> الحجم / النوع</h4>
                  <div className="grid grid-cols-2 gap-2">
                    {selectionModal.product.variants.map(v => (
                      <button key={v.id} onClick={() => setSelectedVar(v)}
                        className={`p-3 rounded-xl border-2 text-right transition-all ${selectedVar?.id === v.id ? 'border-primary bg-primary/5 text-textPrimary font-black' : 'border-cardAccent text-secondary'}`}>
                        <p className="text-sm">{v.nameAr}</p>
                        <p className="text-[10px] opacity-60">{v.price} {currency}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {selectionModal.product.addons.length > 0 && (
                <div>
                  <h4 className="text-[10px] font-black text-secondary uppercase mb-2 flex items-center gap-1"><Plus size={11} /> الإضافات</h4>
                  <div className="grid grid-cols-2 gap-2">
                    {selectionModal.product.addons.map(a => {
                      const isSel = selectedAds.some(i => i.id === a.id);
                      return (
                        <button key={a.id}
                          onClick={() => isSel ? setSelectedAds(selectedAds.filter(i => i.id !== a.id)) : setSelectedAds([...selectedAds, a])}
                          className={`p-3 rounded-xl border-2 text-right transition-all ${isSel ? 'border-accentGreen bg-accentGreen/5 text-textPrimary font-black' : 'border-cardAccent text-secondary'}`}>
                          <p className="text-sm">{a.nameAr}</p>
                          <p className="text-[10px] opacity-60">+{a.price}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </Modal.Body>
          <Modal.Footer>
            <Button fullWidth size="lg" onClick={handleConfirmSelection}>تأكيد الإضافة</Button>
          </Modal.Footer>
        </Modal>
      )}

      {/* Note Modal */}
      {noteModal.show && (
        <Modal isOpen onClose={() => setNoteModal({ show: false, value: '' })}>
          <Modal.Header title="إضافة ملاحظة" />
          <Modal.Body>
            <Input autoFocus placeholder="مثلاً: بدون سكر..." className="h-11 text-sm font-bold"
              value={noteModal.value} onChange={e => setNoteModal({ ...noteModal, value: e.target.value })} />
          </Modal.Body>
          <Modal.Footer>
            <Button fullWidth onClick={() => {
              if (noteModal.index !== undefined) updateItemNote(noteModal.index, noteModal.value);
              setNoteModal({ show: false, value: '' });
            }}>حفظ</Button>
          </Modal.Footer>
        </Modal>
      )}

      {/* Held Orders Panel */}
      {showHeldPanel && (
        <div className="fixed inset-0 z-[100] flex">
          <div className="flex-1 bg-black/40 backdrop-blur-sm" onClick={() => setShowHeldPanel(false)} />
          <div className="w-[360px] bg-surface border-l border-cardAccent flex flex-col shadow-2xl">
            <div className="p-5 border-b border-cardAccent flex items-center justify-between">
              <div>
                <h3 className="font-black text-textPrimary text-lg">الطلبات المعلقة</h3>
                <p className="text-secondary text-xs font-bold">{heldOrders.length} طلب معلق</p>
              </div>
              <button onClick={() => setShowHeldPanel(false)} className="p-2 text-secondary hover:text-textPrimary rounded-xl bg-background border border-cardAccent">
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {openTables.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-black text-secondary">{ar ? 'طاولات حسابها مفتوح' : 'Tables with an open bill'}</h4>
                  {openTables.map(tb => (
                    <button key={tb.id} onClick={() => { setOrderType('dine-in'); setSelectedTableId(tb.id); setShowHeldPanel(false); setMobileView('cart'); }}
                      className="w-full flex items-center justify-between gap-2 bg-background rounded-2xl border border-cardAccent hover:border-primary p-4 text-start">
                      <span>
                        <b className="block text-sm font-black text-textPrimary">{tb.name}</b>
                        <small className="text-secondary font-bold">{ar ? 'من' : 'Since'} {new Date(tb.tab!.openedAt).toLocaleTimeString(ar ? 'ar-EG' : 'en-US', { hour: '2-digit', minute: '2-digit' })}</small>
                      </span>
                      <span className="text-sm font-black text-primary">{linesTotal(tabLines(tb)).toFixed(2)} {currency}</span>
                    </button>
                  ))}
                </div>
              )}
              {heldOrders.length === 0 ? openTables.length === 0 && (
                <div className="flex flex-col items-center justify-center h-full opacity-20 py-20">
                  <ShoppingBag size={48} />
                  <p className="font-black text-sm mt-3">لا توجد طلبات معلقة</p>
                </div>
              ) : heldOrders.map(held => (
                <div key={held.id} className="bg-background rounded-2xl border border-cardAccent p-4">
                  {/* Header */}
                  <div className="flex items-start justify-between mb-3">
                    <div>
                      {editHeldId === held.id ? (
                        <input
                          autoFocus
                          className="bg-cardAccent border border-primary/30 rounded-lg px-2 py-1 text-xs font-black text-textPrimary outline-none focus:border-primary w-36"
                          value={editHeldLabel}
                          onChange={e => setEditHeldLabel(e.target.value)}
                          onBlur={() => { updateHeldOrder(held.id, { label: editHeldLabel }); setEditHeldId(null); }}
                          onKeyDown={e => { if (e.key === 'Enter') { updateHeldOrder(held.id, { label: editHeldLabel }); setEditHeldId(null); } }}
                        />
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <p className="font-black text-textPrimary text-sm">{held.label || `طلب #${held.id.slice(-4)}`}</p>
                          <button onClick={() => { setEditHeldId(held.id); setEditHeldLabel(held.label || ''); }}
                            className="p-0.5 text-secondary hover:text-primary">
                            <Pencil size={11} />
                          </button>
                        </div>
                      )}
                      <p className="text-[9px] text-secondary font-bold flex items-center gap-1 mt-0.5">
                        <Clock size={8} /> {new Date(held.timestamp).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
                      </p>
                      {held.customerName && (
                        <p className="text-[9px] text-accentBlue font-bold flex items-center gap-1 mt-0.5">
                          <User size={8} /> {held.customerName}
                        </p>
                      )}
                    </div>
                    <button onClick={() => deleteHeldOrder(held.id)} className="p-1.5 text-secondary hover:text-red-400 rounded-lg bg-cardAccent">
                      <Trash2 size={13} />
                    </button>
                  </div>
                  {/* Items summary */}
                  <div className="space-y-1 mb-3">
                    {held.cart.slice(0, 3).map((item, idx) => (
                      <div key={idx} className="flex items-center justify-between text-[10px]">
                        <span className="font-bold text-textPrimary truncate">{item.nameAr || item.nameEn}</span>
                        <span className="font-black text-secondary shrink-0 mr-2">×{item.quantity}</span>
                      </div>
                    ))}
                    {held.cart.length > 3 && <p className="text-[9px] text-secondary">+{held.cart.length - 3} أصناف أخرى</p>}
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-secondary">
                      {held.cart.reduce((s, i) => s + i.totalItemPrice * i.quantity, 0).toFixed(2)} {currency}
                    </span>
                    <button
                      onClick={() => handleResumeHeld(held.id)}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-primary text-background rounded-xl font-black text-[10px] hover:opacity-90"
                    >
                      <Play size={11} /> استئناف وتعديل
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* New Customer Modal */}
      {showNewCustomerModal && (
        <Modal isOpen onClose={() => setShowNewCustomerModal(false)}>
          <Modal.Header title="إضافة عميل جديد" />
          <Modal.Body>
            <div className="space-y-4">
              <div>
                <label className="text-xs font-black text-secondary uppercase block mb-1.5">اسم العميل *</label>
                <input autoFocus className="w-full h-11 px-3 bg-background border-2 border-cardAccent rounded-xl text-sm text-textPrimary font-bold outline-none focus:border-primary"
                  placeholder="اسم العميل..." value={newCustomerName} onChange={e => setNewCustomerName(e.target.value)} />
              </div>
              <div>
                <label className="text-xs font-black text-secondary uppercase block mb-1.5">رقم الهاتف</label>
                <input className="w-full h-11 px-3 bg-background border-2 border-cardAccent rounded-xl text-sm text-textPrimary font-bold outline-none focus:border-primary"
                  placeholder="05xxxxxxxx" value={newCustomerPhone} onChange={e => setNewCustomerPhone(e.target.value)} />
              </div>
            </div>
          </Modal.Body>
          <Modal.Footer>
            <Button fullWidth onClick={handleCreateCustomer}><UserPlus size={15} /> إضافة وتحديد</Button>
          </Modal.Footer>
        </Modal>
      )}

      {/* Success Modal */}
      {showSuccessModal && lastOrder && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-background/95 backdrop-blur-md p-4 no-print text-center">
          <div className="bg-surface rounded-[36px] border border-cardAccent w-full max-w-sm shadow-2xl p-6">
            <div className="w-14 h-14 bg-accentGreen/10 rounded-full flex items-center justify-center mx-auto mb-4 border border-accentGreen/20">
              <CheckCircle2 size={32} className="text-accentGreen" />
            </div>
            <h3 className="text-xl font-black text-textPrimary mb-1">تم بنجاح!</h3>
            <p className="text-secondary font-bold text-xs mb-1">فاتورة: <span className="text-primary font-black">#{getOrderDisplayNumber(lastOrder)}</span></p>
            {lastOrder.customerName && (
              <p className="text-accentBlue font-bold text-xs mb-1 flex items-center justify-center gap-1">
                <User size={10} /> {lastOrder.customerName}
              </p>
            )}
            <p className="text-primary font-black text-2xl mb-6">{lastOrder.total.toFixed(2)} {currency}</p>
            <div className="grid grid-cols-3 gap-2">
              <button onClick={() => handlePrintOrder(lastOrder, 'thermal')}
                className="flex flex-col items-center justify-center py-3 bg-primary text-background rounded-2xl font-black text-[10px] gap-1">
                <FileText size={16} /> إيصال PDF
              </button>
              <button onClick={() => handlePrintOrder(lastOrder, 'a4')}
                className="flex flex-col items-center justify-center py-3 bg-accentBlue text-background rounded-2xl font-black text-[10px] gap-1">
                <FileText size={16} /> فاتورة PDF
              </button>
              <button onClick={() => printKitchenTicket({ slip: orderSlip(lastOrder), settings, currency, language })}
                className="col-span-3 order-last flex items-center justify-center py-3 bg-cardAccent text-textPrimary rounded-2xl font-black text-[11px] gap-2">
                <FileText size={16} /> ورقة المطبخ
              </button>
              <button onClick={resetPOS}
                className="flex flex-col items-center justify-center py-3 bg-cardAccent text-textPrimary rounded-2xl font-black text-[10px] gap-1 border border-cardAccent">
                <Plus size={16} /> جديد
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shift Modal */}
      {showShiftModal && (
        <Modal isOpen onClose={() => { if (activeShift || userRole !== 'cashier') setShowShiftModal(false); }}>
          <Modal.Header title="بدء الوردية" />
          <Modal.Body>
            <div className="space-y-3">
              <label className="text-[10px] font-black text-secondary uppercase block">عهدة البداية</label>
              <input type="number" autoFocus className="w-full h-12 px-3 bg-background border-2 border-cardAccent rounded-xl text-textPrimary font-black text-2xl text-center outline-none"
                value={shiftStartBalance || ''} onChange={e => setShiftStartBalance(Number(e.target.value))} />
            </div>
          </Modal.Body>
          <Modal.Footer>
            <Button fullWidth onClick={handleOpenShift}>تأكيد البدء</Button>
          </Modal.Footer>
        </Modal>
      )}

      {/* Customer Orders Modal */}
      {showCustomerOrdersModal && (
        <Modal isOpen onClose={() => setShowCustomerOrdersModal(false)}>
          <Modal.Header title={language === 'ar' ? 'طلبات الطاولات (QR Code)' : 'Table Orders (QR)'} />
          <Modal.Body>
            <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1">
              {pendingOrders.length === 0 && acceptedOrders.length === 0 ? (
                <div className="text-center py-12 text-secondary">
                  <Smartphone size={40} className="mx-auto mb-3 opacity-30 animate-bounce" />
                  <p className="font-bold text-sm">{language === 'ar' ? 'لا توجد طلبات طاولات حالياً' : 'No incoming table orders'}</p>
                </div>
              ) : (
                <>
                  {pendingOrders.length > 0 && (
                    <div className="space-y-3">
                      <h4 className="text-xs font-black text-amber-500 border-b border-amber-500/20 pb-1 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
                        {language === 'ar' ? 'طلبات جديدة (تحتاج موافقة)' : 'New Orders (Pending)'}
                      </h4>
                      {pendingOrders.map(order => (
                        <div key={order.id} className="bg-background rounded-2xl border-2 border-amber-500/40 p-4 space-y-3 shadow-md">
                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <div className="flex items-center gap-2">
                              <span className="px-3 py-1 bg-amber-500 text-white rounded-xl font-black text-xs shadow-sm">
                                طاولة {order.tableNumber}
                              </span>
                              <div>
                                <p className="text-xs font-black text-textPrimary">{order.customerName}</p>
                                <p className="text-[10px] text-secondary">{order.customerPhone}</p>
                              </div>
                            </div>
                            <span className="text-[10px] text-secondary font-bold bg-surface px-2 py-1 rounded-lg border border-cardAccent">
                              {new Date(order.createdAt).toLocaleTimeString()}
                            </span>
                          </div>

                          <div className="bg-surface rounded-xl p-3 divide-y divide-cardAccent/40 space-y-2">
                            {order.items.map((item: any, idx: number) => (
                              <div key={idx} className="pt-2 first:pt-0 flex items-center justify-between text-xs">
                                <div>
                                  <p className="font-bold text-textPrimary">{item.quantity}x {language === 'ar' ? item.nameAr : item.nameEn}</p>
                                  {item.selectedVariant && (
                                    <p className="text-[10px] text-accentBlue font-bold">{language === 'ar' ? item.selectedVariant.nameAr : item.selectedVariant.nameEn}</p>
                                  )}
                                  {item.selectedAddons && item.selectedAddons.map((ad: any, aIdx: number) => (
                                    <p key={aIdx} className="text-[10px] text-secondary">+ {language === 'ar' ? ad.nameAr : ad.nameEn}</p>
                                  ))}
                                    {getCustomerOrderItemNote(item) && <p className="text-[10px] text-amber-500 font-bold">ملاحظة: {getCustomerOrderItemNote(item)}</p>}
                                </div>
                                <span className="font-black text-primary">
                                    {getCustomerOrderItemTotal(item).toFixed(2)} {currency}
                                </span>
                              </div>
                            ))}
                          </div>

                          <div className="flex items-center justify-between pt-1">
                            <span className="text-sm font-black text-textPrimary">
                                {language === 'ar' ? 'الإجمالي:' : 'Total:'} <span className="text-primary">{getCustomerOrderTotal(order).toFixed(2)} {currency}</span>
                            </span>
                          </div>

                          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-cardAccent">
                            <button
                              onClick={() => handleAcceptCustomerOrder(order.id)}
                              className="py-2.5 bg-accentGreen hover:bg-accentGreen/90 text-background rounded-xl font-black text-xs flex items-center justify-center gap-1 shadow-sm transition-all"
                            >
                              <CheckCircle2 size={14} /> {language === 'ar' ? 'قبول وإعداد' : 'Accept'}
                            </button>
                            <button
                              onClick={() => handleConvertCustomerOrder(order)}
                              className="py-2.5 bg-primary hover:bg-primary/90 text-background rounded-xl font-black text-xs flex items-center justify-center gap-1 shadow-sm transition-all"
                            >
                              <ShoppingBag size={14} /> {language === 'ar' ? 'تحويل للفاتورة' : 'Invoice'}
                            </button>
                            <button
                              onClick={() => handleRejectCustomerOrder(order.id)}
                              className="py-2.5 bg-cardAccent hover:bg-red-500/20 hover:text-red-400 text-secondary rounded-xl font-black text-xs flex items-center justify-center gap-1 transition-all"
                            >
                              <X size={14} /> {language === 'ar' ? 'رفض' : 'Reject'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {acceptedOrders.length > 0 && (
                    <div className="space-y-3 pt-3">
                      <h4 className="text-xs font-black text-accentGreen border-b border-accentGreen/20 pb-1 flex items-center gap-1.5">
                        <CheckCircle2 size={12} className="text-accentGreen" />
                        {language === 'ar' ? 'طلبات قيد التحضير (مقبولة)' : 'Accepted Orders (Preparing)'}
                      </h4>
                      {acceptedOrders.map(order => (
                        <div key={order.id} className="bg-background rounded-2xl border border-accentGreen/30 p-4 space-y-3 shadow-sm opacity-90">
                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <div className="flex items-center gap-2">
                              <span className="px-3 py-1 bg-accentGreen text-background rounded-xl font-black text-xs shadow-sm">
                                طاولة {order.tableNumber}
                              </span>
                              <div>
                                <p className="text-xs font-black text-textPrimary">{order.customerName}</p>
                                <p className="text-[10px] text-secondary">{order.customerPhone}</p>
                              </div>
                            </div>
                            <span className="text-[10px] text-accentGreen font-bold bg-accentGreen/10 px-2 py-0.5 rounded-md">
                              {language === 'ar' ? 'قيد التحضير' : 'Preparing'}
                            </span>
                          </div>

                          <div className="bg-surface rounded-xl p-3 divide-y divide-cardAccent/40 space-y-2">
                            {order.items.map((item: any, idx: number) => (
                              <div key={idx} className="pt-2 first:pt-0 flex items-center justify-between text-xs">
                                <div>
                                  <p className="font-bold text-textPrimary">{item.quantity}x {language === 'ar' ? item.nameAr : item.nameEn}</p>
                                  {item.selectedVariant && (
                                    <p className="text-[10px] text-accentBlue font-bold">{language === 'ar' ? item.selectedVariant.nameAr : item.selectedVariant.nameEn}</p>
                                  )}
                                  {item.selectedAddons && item.selectedAddons.map((ad: any, aIdx: number) => (
                                    <p key={aIdx} className="text-[10px] text-secondary">+ {language === 'ar' ? ad.nameAr : ad.nameEn}</p>
                                  ))}
                                    {getCustomerOrderItemNote(item) && <p className="text-[10px] text-amber-500 font-bold">ملاحظة: {getCustomerOrderItemNote(item)}</p>}
                                </div>
                                <span className="font-black text-primary">
                                    {getCustomerOrderItemTotal(item).toFixed(2)} {currency}
                                </span>
                              </div>
                            ))}
                          </div>

                          <div className="flex items-center justify-between pt-1">
                            <span className="text-sm font-black text-textPrimary">
                                {language === 'ar' ? 'الإجمالي:' : 'Total:'} <span className="text-primary">{getCustomerOrderTotal(order).toFixed(2)} {currency}</span>
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-cardAccent">
                            <button
                              onClick={() => handleConvertCustomerOrder(order)}
                              className="py-2.5 bg-primary hover:bg-primary/90 text-background rounded-xl font-black text-xs flex items-center justify-center gap-1 shadow-sm transition-all"
                            >
                              <ShoppingBag size={14} /> {language === 'ar' ? 'تحويل للفاتورة والدفع' : 'Convert to Invoice'}
                            </button>
                            <button
                              onClick={() => handleRejectCustomerOrder(order.id)}
                              className="py-2.5 bg-cardAccent hover:bg-red-500/20 hover:text-red-400 text-secondary rounded-xl font-black text-xs flex items-center justify-center gap-1 transition-all"
                            >
                              <X size={14} /> {language === 'ar' ? 'إلغاء الطلب' : 'Cancel'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </Modal.Body>
          <Modal.Footer>
            <Button fullWidth variant="secondary" onClick={() => setShowCustomerOrdersModal(false)}>
              {language === 'ar' ? 'إغلاق' : 'Close'}
            </Button>
          </Modal.Footer>
        </Modal>
      )}

      {/* Receipt Template (hidden for print) */}
      <div className="hidden print:block fixed inset-0 z-[9999] bg-white text-black">
        {lastOrder && <ReceiptTemplate order={lastOrder} settings={settings} currency={currency} language={language} t={t} />}
      </div>
    </div>
  );
};

export default POS;

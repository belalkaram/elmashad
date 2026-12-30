
export type Language = 'en' | 'ar';

export type UserRole =
  | 'admin'
  | 'manager'
  | 'accountant'
  | 'cashier'
  | 'chef'
  | 'waiter'
  | 'barista'
  | 'inventory_manager'
  | 'purchasing_officer'
  | (string & {});

export interface User {
  id: string;
  name: string;
  role: UserRole;
  pin: string;
}

export interface Category {
  id: string;
  nameAr: string;
  nameEn: string;
  icon?: string;
}

export interface ProductVariant {
  id: string;
  nameAr: string;
  nameEn: string;
  price: number;
  recipeMultiplier?: number;
}

export interface ProductAddon {
  id: string;
  nameAr: string;
  nameEn: string;
  price: number;
}

export interface RecipeItem {
  inventoryItemId: string;
  quantity: number;
}

export interface MenuItem {
  id: string;
  nameEn: string;
  nameAr: string;
  basePrice: number;
  cost: number;
  categoryId: string;
  image: string;
  barcode?: string;
  available: boolean;
  variants: ProductVariant[];
  addons: ProductAddon[];
  recipe?: RecipeItem[];
}

export interface CartItem extends MenuItem {
  lineId?: string;
  lineIds?: Array<{ lineId: string; quantity: number }>;
  quantity: number;
  notes?: string;
  selectedVariant?: ProductVariant;
  selectedAddons: ProductAddon[];
  totalItemPrice: number;
}

export interface Order {
  id: string;
  orderNumber?: string;
  previousOrderNumber?: string;
  items: CartItem[];
  subtotal: number;
  discount: number;
  loyaltyDiscount?: number;
  pointsRedeemed?: number;
  pointsRedeemValue?: number;
  pointsEarned?: number;
  loyaltyApplied?: Array<{ id: string; version: number; name: string; amount: number }>;
  loyaltyMismatch?: boolean;
  tax: number;
  serviceCharge: number;
  total: number;
  paymentMethod: 'cash' | 'instapay' | 'credit';
  amountReceived?: number;
  changeAmount?: number;
  customerId?: string;
  customerName?: string;
  type: 'dine-in' | 'takeaway' | 'customer';
  tableId?: string;
  tableName?: string;
  status: 'pending' | 'preparing' | 'ready' | 'completed' | 'cancelled' | 'voided';
  kitchenStatus?: 'pending' | 'preparing' | 'ready' | 'served';
  callNumber?: number;
  discountReason?: string;
  voidReason?: string;
  voidedAt?: string;
  voidedBy?: string;
  costTotal?: number;
  businessDate?: string;
  source?: string;
  createdAt: string;
  completedAt?: string;
  shiftId?: string;
  performedBy?: { name: string; role: string };
}

export interface Shift {
  id: string;
  userId: string;
  userName: string;
  startTime: string;
  endTime?: string;
  startBalance: number;
  endBalance?: number;
  expectedBalance?: number;
  variance?: number;
  totalSales: number;
  netSales?: number;
  modifiedAfterClose?: boolean;
  status: 'open' | 'closed';
}

export interface AppSettings {
  restaurantNameEn: string;
  restaurantNameAr: string;
  branchNameAr: string;
  taxId: string;
  addressAr: string;
  phone: string;
  taxRate: number;
  serviceRate: number;
  currencyEn: string;
  currencyAr: string;
  printerName: string;
  printFormat: 'a4' | 'thermal';
  autoBackup: boolean;
  defaultAutoPrint?: boolean;
  defaultCompactView?: boolean;
  adminUsername?: string;
  adminPassword?: string;
  /** Paper, copies and layout of the receipt and kitchen ticket (core/printing.mjs). */
  printing?: import('./core/printing.mjs').PrintSettings;
}

export interface Notification {
  id: string;
  /** A type id from core/notifications.mjs. */
  kind: string;
  /** Page it opens. */
  url: string;
  /** Caused by this user, so it is not announced to them. */
  isOwn: boolean;
  titleAr: string;
  titleEn: string;
  messageAr: string;
  messageEn: string;
  type: 'info' | 'success' | 'warning' | 'error';
  createdAt: string;
  isRead: boolean;
}

export interface Warehouse {
  id: string;
  name: string;
  location?: string;
}

export interface InventoryItem {
  id: string;
  nameEn: string;
  nameAr: string;
  unit: string;
  minLevel: number;
  costPerUnit: number;
  warehouseQuantities: { [warehouseId: string]: number };
}

export interface StockMovement {
  id: string;
  itemId: string;
  warehouseId: string;
  type: 'opening' | 'purchase' | 'purchase_void' | 'sale' | 'void' | 'transfer' | 'transfer_in' | 'transfer_out' | 'adjustment' | 'production';
  quantity: number;
  delta?: number;
  unitCost?: number;
  referenceId?: string;
  date: string;
  notes?: string;
  createdAt?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address?: string;
  balance: number;
  pointsBalance?: number;
  ordersCount?: number;
  totalSpent?: number;
  lastOrderAt?: string | null;
  createdAt?: string;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  address?: string;
  companyName?: string;
  balance: number;
}

export interface PurchaseItem {
  inventoryItemId: string;
  itemName: string;
  quantity: number;
  cost: number;
  total: number;
}

export interface Purchase {
  id: string;
  supplierId?: string;
  supplierName?: string;
  warehouseId: string;
  invoiceNumber: string;
  date: string;
  items: PurchaseItem[];
  totalAmount: number;
  paymentMethod: 'cash' | 'instapay' | 'credit';
  status?: 'completed' | 'voided';
  voidReason?: string;
  voidedAt?: string;
  notes?: string;
  performedBy?: { name: string; role: string };
}

export interface TreasuryTransaction {
  id: string;
  type: 'income' | 'expense';
  category:
    | 'purchases'
    | 'salaries'
    | 'sales'
    | 'general'
    | 'debt_payment'
    | 'rent'
    | 'maintenance'
    | 'utilities'
    | 'other'
    | 'drawer_expense'
    | 'customer_collection'
    | 'supplier_payment'
    | 'sale_void'
    | 'purchase_void'
    | 'payment_change'
    | (string & {});
  amount: number;
  date: string;
  description: string;
  referenceId?: string;
  account?: 'cash' | 'instapay';
  shiftId?: string | null;
  orderId?: string | null;
  reversalOf?: string | null;
  isLegacy?: boolean;
  createdAt?: string;
  performedBy?: {
    name: string;
    role: string;
  };
}

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  date: string;
  checkIn: string;
  checkOut?: string;
  hoursWorked: number;
  status: 'present' | 'absent' | 'late';
}

export interface Loan {
  id: string;
  employeeId: string;
  amount: number;
  date: string;
  note?: string;
}

export interface Employee {
  id: string;
  nameEn: string;
  nameAr: string;
  role: string;
  baseSalary: number;
  penaltyDays: number;
  absenceDays: number;
  bonuses: number;
  insurance: number;
  status: 'active' | 'inactive';
  joinDate: string;
  leftDate?: string;
  shiftStart: string;
  shiftEnd: string;
  phone: string;
  username?: string;
  password?: string;
}

// =============================================
// Gaming Session Types (PlayStation & Billiard)
// =============================================

export type TableShape = 'square' | 'rect' | 'round';
export type FloorAreaType = 'indoor' | 'outdoor' | 'mixed';
export type TableAreaType = 'indoor' | 'outdoor';
export type FloorZoneKind = 'indoor' | 'outdoor' | 'vip' | 'bar' | 'kitchen' | 'entrance' | 'divider';

export interface FloorZone {
  id: string;
  labelAr: string;
  labelEn: string;
  kind: FloorZoneKind;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
}

export interface Floor {
  id: string;
  nameAr: string;
  nameEn: string;
  sortOrder: number;
  areaType: FloorAreaType;
  width: number;
  height: number;
  bgColor?: string | null;
  zones: FloorZone[];
}

export interface Table {
  id: string;
  name: string;
  capacity: number;
  status: 'available' | 'occupied' | 'reserved';
  x?: number | null;
  y?: number | null;
  floorId?: string;
  areaType?: TableAreaType;
  shape?: TableShape;
  width?: number;
  height?: number;
  rotation?: number;
  color?: string | null;
  /** Open, unpaid bill. null clears it on the server; a missing key leaves it as it is. */
  tab?: TableTab | null;
}

/** One round of items sent to a table. */
export interface TableTabBatch {
  id: string;
  sentAt: string;
  lines: CartItem[];
  status: 'pending' | 'preparing' | 'ready' | 'completed';
}

export interface TableTab {
  openedAt: string;
  batches: TableTabBatch[];
}

export interface GamingDevice {
  id: string;
  name: string;
  type: 'playstation' | 'billiard';
  hourlyRate: number;
  status: 'available' | 'in_session';
}

export interface GamingSession {
  id: string;
  deviceId: string;
  deviceName: string;
  deviceType: 'playstation' | 'billiard';
  hourlyRate: number;
  startTime: string;
  endTime?: string;
  durationMinutes?: number;
  totalAmount?: number;
  status: 'active' | 'completed' | 'paid';
  customerId?: string;
  customerName?: string;
  paymentMethod?: 'cash' | 'instapay' | 'credit' | 'card';
  timeLimitMinutes?: number;
  targetEndTime?: string;
  notes?: string;
}

export interface CustomerOrder {
  id: string;
  customerName: string;
  customerPhone: string;
  tableNumber: string;
  items: CartItem[];
  subtotal: number;
  tax: number;
  total: number;
  status: 'pending' | 'accepted' | 'completed' | 'rejected';
  sessionToken: string;
  createdAt: string;
  updatedAt: string;
}

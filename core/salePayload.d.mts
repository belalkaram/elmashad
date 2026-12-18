import type { Order } from '../types';
import type { SaleRequestPayload } from '../services/api';

export function round2(n: number): number;
export function buildSalePayloadFromOrder(order: Order & {
  tableSignature?: string;
  tableSplit?: boolean;
}, activeShiftId?: string): SaleRequestPayload;
export function salePayloadToDisplayOrder(payload: any, menuItems?: any[]): Order;
export function mergeServerAndQueuedOrders(
  serverOrders: Order[],
  queuedItems: any[],
  idbOrders?: Order[],
  menuItems?: any[]
): Order[];
export function requiresShiftToSell(activeShift: { id?: string } | null | undefined): boolean;
export function filterOrdersForRole(orders: Order[], role: string | null | undefined, activeShiftId: string | null | undefined): Order[];
export function isCountedSale(order: { status?: string } | null | undefined): boolean;
export function calcGamingSessionCharge(
  startTime: string | Date,
  endTime: string | Date | undefined,
  hourlyRate: number
): { durationMinutes: number; totalAmount: number };
export function getPendingSyncTableIds(queuedItems?: any[]): Set<string>;
export function canPayTable(tableId: string | undefined | null, pendingSyncTableIds?: Set<string> | null): boolean;
export function shouldShowLoadingScreen(hasLoadedOnce: boolean): boolean;

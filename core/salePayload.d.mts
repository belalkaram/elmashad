import type { Order } from '../types';
import type { SaleRequestPayload } from '../services/api';

export function round2(n: number): number;
export function buildSalePayloadFromOrder(order: Order & {
  tableSignature?: string;
  tableSplit?: boolean;
  tablePaidItems?: any[];
}, activeShiftId?: string): SaleRequestPayload;

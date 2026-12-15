import type { CustomerOrder, MenuItem, ProductAddon, ProductVariant } from '../../types';

export function roundMoney(value: number): number;
export function calculateLineUnitPrice(
  item: { basePrice?: number; price?: number },
  variant?: ProductVariant | null,
  addons?: ProductAddon[]
): number;
export function calculateLineTotal(unitPrice: number, quantity?: number): number;

export interface ConvertedQrCartEntry {
  menuItem: MenuItem;
  variant: ProductVariant | null;
  addons: ProductAddon[];
  note: string;
  quantity: number;
  unitPrice: number;
}

export function convertCustomerOrderToCartItems(
  customerOrder: Pick<CustomerOrder, 'items'>,
  menuItems?: MenuItem[]
): ConvertedQrCartEntry[];

export function validateVariantPrices(
  variants: ProductVariant[]
): { ok: true } | { ok: false; error: string };

export interface SuspiciousVariant {
  itemId: string;
  nameAr: string;
  nameEn: string;
  basePrice: number;
  variantId: string;
  variantName: string;
  variantPrice: number;
}

export function findSuspiciousVariants(menuItems: MenuItem[]): SuspiciousVariant[];

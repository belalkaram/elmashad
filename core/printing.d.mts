export type TextSize = 'small' | 'normal' | 'large';

export interface PaperSettings {
  width: number;
  margin: number;
  textSize: TextSize;
  copies: number;
  /** Open the print window by itself. */
  auto: boolean;
}

export interface ReceiptSettings extends PaperSettings {
  logo: boolean; shopName: boolean; branch: boolean; address: boolean; phone: boolean; taxId: boolean;
  dateTime: boolean; orderType: boolean; cashier: boolean; customer: boolean;
  unitPrice: boolean; addons: boolean; payment: boolean;
  header: string; footer: string;
}

export interface KitchenSettings extends PaperSettings {
  orderType: boolean; table: boolean; cashier: boolean; dateTime: boolean; customer: boolean;
  addons: boolean; notes: boolean; prices: boolean;
  header: string; footer: string;
}

export interface PrintSettings {
  receipt: ReceiptSettings;
  kitchen: KitchenSettings;
  a4: { copies: number };
}

export const ROLL_WIDTHS: number[];
export const TEXT_SIZES: Record<TextSize, number>;
export const MAX_COPIES: number;
export const PRINT_DEFAULTS: PrintSettings;
export function clampCopies(value: unknown): number;
export function normalizePrinting(saved: unknown): PrintSettings;
export function rollPage(roll: { widthMm: number; marginMm: number; textScale: number }): { width: number; padding: number };

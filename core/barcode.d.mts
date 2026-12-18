export function normalizeBarcode(raw: unknown): string;
export function findMenuItemByBarcode<T extends { barcode?: string | null }>(menuItems: readonly T[], rawCode: unknown): T | null;
export function createBarcodeScannerHandler(options: {
  onScan: (code: string) => void;
  maxGapMs?: number;
  minLength?: number;
}): (e: KeyboardEvent) => void;

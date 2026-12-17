/**
 * Shared pure barcode normalization, matching, and keyboard-wedge scanner helper (Batch 2.2-6).
 */

export function normalizeBarcode(raw) {
  if (raw == null) return '';
  return String(raw).trim().replace(/[\r\n\t]+/g, '');
}

export function findMenuItemByBarcode(menuItems, rawCode) {
  const code = normalizeBarcode(rawCode);
  if (!code) return null;
  for (const item of menuItems || []) {
    if (item && normalizeBarcode(item.barcode) === code) {
      return item;
    }
  }
  return null;
}

/**
 * Creates a keyboard-wedge barcode scanner listener that detects rapid keystrokes
 * ending in Enter (default max interval 80ms, min length 4) from anywhere on the POS screen.
 */
export function createBarcodeScannerHandler({ onScan, maxGapMs = 80, minLength = 4 }) {
  let buf = '';
  let lastTs = 0;

  return function handleKeyDown(e) {
    if (!e || e.ctrlKey || e.altKey || e.metaKey) return;
    const now = Date.now();
    if (now - lastTs > maxGapMs) {
      buf = '';
    }
    lastTs = now;

    if (e.key === 'Enter') {
      const code = normalizeBarcode(buf);
      buf = '';
      if (code.length >= minLength) {
        onScan(code);
      }
      return;
    }
    if (typeof e.key === 'string' && e.key.length === 1) {
      buf += e.key;
    }
  };
}

// Cash received / change logic for the POS keypad. Money is compared in whole piastres.
const MAX_INTEGER_DIGITS = 7;
const toMinor = (n: number) => Math.round(n * 100);

/** Keypad, five keys per row. Multi-digit keys are banknotes that fill the whole amount. */
export const KEYPAD = [
  '1', '2', '3', 'exact', '10',
  '4', '5', '6', 'C', '20',
  '7', '8', '9', '50', '100',
  '.', '0', 'back', '200', '500',
];
export const isQuickKey = (key: string) => key === 'exact' || /^\d{2,}$/.test(key);

/** Apply one typed key ('0'-'9', '.', 'back', 'C') to the amount. Invalid keys leave it unchanged. */
export const pressCashKey = (current: string, key: string): string => {
  if (key === 'C') return '';
  if (key === 'back') return current.slice(0, -1);
  if (key === '.') return current.includes('.') ? current : `${current || '0'}.`;
  if (!/^[0-9]$/.test(key)) return current;
  const [whole, decimals] = current.split('.');
  if (decimals !== undefined) return decimals.length >= 2 ? current : current + key;
  if (whole === '0') return key;
  return whole.length >= MAX_INTEGER_DIGITS ? current : current + key;
};

/** Clean free text from the physical keyboard (accepts Arabic digits). */
export const sanitizeCash = (raw: string): string =>
  Array.from(raw)
    .map(c => {
      const arabic = '٠١٢٣٤٥٦٧٨٩'.indexOf(c);
      if (arabic >= 0) return String(arabic);
      return c === '٫' || c === ',' ? '.' : c;
    })
    .reduce(pressCashKey, '');

/** Change and what is still missing. Nothing typed means the exact amount was paid. */
export const cashTender = (typed: string, total: number) => {
  const received = toMinor(parseFloat(typed) || 0);
  const due = toMinor(total);
  return {
    received: received / 100,
    change: Math.max(0, received - due) / 100,
    shortfall: received > 0 ? Math.max(0, due - received) / 100 : 0,
  };
};

/** What the owner chooses about paper: size, copies and what each print shows. Saved in settings.printing. */

/** Roll widths that receipt and kitchen printers on the market take, in millimetres. */
export const ROLL_WIDTHS = [58, 76, 80];
export const TEXT_SIZES = { small: 0.88, normal: 1, large: 1.18 };
export const MAX_COPIES = 5;

export const PRINT_DEFAULTS = {
  receipt: {
    width: 80, margin: 3, textSize: 'normal', copies: 1, auto: false,
    logo: false, shopName: true, branch: true, address: true, phone: true, taxId: true,
    dateTime: true, orderType: true, cashier: true, customer: true,
    unitPrice: true, addons: true, payment: true,
    header: '', footer: 'شكراً لزيارتكم',
  },
  kitchen: {
    width: 80, margin: 3, textSize: 'normal', copies: 1, auto: false,
    orderType: true, table: true, cashier: true, dateTime: true, customer: false,
    addons: true, notes: true, prices: false,
    header: 'المطبخ', footer: '',
  },
  a4: { copies: 1 },
};

export const clampCopies = value => Math.min(MAX_COPIES, Math.max(1, Math.round(Number(value)) || 1));

/** Saved settings may be old, partial or hand-edited: every field comes out usable. */
const clean = (defaults, saved) => {
  const out = { ...defaults };
  for (const key of Object.keys(defaults)) {
    const value = saved?.[key];
    if (typeof value === typeof defaults[key]) out[key] = value;
  }
  if ('copies' in out) out.copies = clampCopies(out.copies);
  if ('width' in out && !ROLL_WIDTHS.includes(out.width)) out.width = defaults.width;
  if ('margin' in out) out.margin = Math.min(8, Math.max(0, out.margin));
  if ('textSize' in out && !Object.hasOwn(TEXT_SIZES, out.textSize)) out.textSize = defaults.textSize;
  return out;
};

export const normalizePrinting = saved => ({
  receipt: clean(PRINT_DEFAULTS.receipt, saved?.receipt),
  kitchen: clean(PRINT_DEFAULTS.kitchen, saved?.kitchen),
  a4: clean(PRINT_DEFAULTS.a4, saved?.a4),
});

const PX_PER_MM = 96 / 25.4;

/**
 * The page a roll document is laid out on, in CSS pixels. Larger text is the same layout on a
 * narrower page that is then printed over the full width of the roll.
 */
export const rollPage = ({ widthMm, marginMm, textScale }) => ({
  width: Math.round((widthMm * PX_PER_MM) / textScale),
  padding: Math.round((marginMm * PX_PER_MM) / textScale),
});

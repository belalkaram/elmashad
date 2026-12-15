/**
 * Shared POS, QR, and order-conversion pricing logic.
 * Variant price is ALWAYS the full unit price (not a delta on basePrice).
 */
export function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function calculateLineUnitPrice(item, variant = null, addons = []) {
  const base = variant ? Number(variant.price || 0) : Number(item?.basePrice ?? item?.price ?? 0);
  const addonsSum = Array.isArray(addons)
    ? addons.reduce((sum, a) => sum + Number(a?.price || 0), 0)
    : 0;
  return roundMoney(base + addonsSum);
}

export function calculateLineTotal(unitPrice, quantity = 1) {
  const qty = Math.max(1, Math.floor(Number(quantity) || 1));
  return roundMoney(Number(unitPrice || 0) * qty);
}

/**
 * Converts a QR CustomerOrder into POS cart entries using current menu unit prices
 * (ignoring CustomerOrder's line-level `totalItemPrice`) while preserving exact quantities.
 */
export function convertCustomerOrderToCartItems(customerOrder, menuItems = []) {
  const items = Array.isArray(customerOrder?.items) ? customerOrder.items : [];
  return items.map(raw => {
    const currentItem = menuItems.find(m => m.id === raw.id) || raw;
    const rawVariant = raw.selectedVariant || null;
    const resolvedVariant = rawVariant
      ? (currentItem.variants || []).find(v => v.id === rawVariant.id) || rawVariant
      : null;

    const rawAddons = Array.isArray(raw.selectedAddons) ? raw.selectedAddons : [];
    const resolvedAddons = rawAddons.map(
      ra => (currentItem.addons || []).find(a => a.id === ra.id) || ra
    );

    const quantity = Math.max(1, Math.floor(Number(raw.quantity) || 1));
    const unitPrice = calculateLineUnitPrice(currentItem, resolvedVariant, resolvedAddons);
    const note = raw.notes ?? raw.note ?? '';

    return {
      menuItem: currentItem,
      variant: resolvedVariant,
      addons: resolvedAddons,
      note,
      quantity,
      unitPrice,
    };
  });
}

export function validateVariantPrices(variants = []) {
  for (const v of variants) {
    const price = Number(v?.price);
    if (!Number.isFinite(price) || price <= 0) {
      return {
        ok: false,
        error: `سعر الحجم "${v?.nameAr || v?.nameEn || ''}" يجب أن يكون أكبر من صفر.`,
      };
    }
  }
  return { ok: true };
}

export function findSuspiciousVariants(menuItems = []) {
  const bad = [];
  for (const item of menuItems) {
    const basePrice = Number(item?.basePrice || 0);
    for (const v of item?.variants || []) {
      const vp = Number(v?.price || 0);
      if (vp <= 0 || vp < basePrice) {
        bad.push({
          itemId: item.id,
          nameAr: item.nameAr,
          nameEn: item.nameEn,
          basePrice,
          variantId: v.id,
          variantName: v.nameAr || v.nameEn,
          variantPrice: vp,
        });
      }
    }
  }
  return bad;
}

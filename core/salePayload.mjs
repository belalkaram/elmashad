/**
 * Shared pure sale payload & display helpers used by both frontend and tests.
 * `totalItemPrice` ALWAYS means single-unit price everywhere (cart, server, print, queue).
 */

/**
 * Round a numeric value to 2 decimal places (piasters precision).
 * @param {number} n
 * @returns {number}
 */
export function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/**
 * Convert an Order object from POS / Table / Split UI into a SaleRequestPayload.
 * Never divides `totalItemPrice` by `quantity` because `totalItemPrice` is unit price.
 * @param {any} order
 * @param {string} activeShiftId
 */
export function buildSalePayloadFromOrder(order, activeShiftId = '') {
  const shiftIdToUse = order?.shiftId || activeShiftId || '';
  return {
    id: order.id,
    orderNumber: order.orderNumber || order.id,
    createdAt: order.createdAt || new Date().toISOString(),
    source: order.source || 'pos',
    lines: (order.items || []).map(it => ({
      menuItemId: it.menuItemId || it.id,
      variantId: it.selectedVariant?.id,
      addonIds: (it.selectedAddons || []).map(a => a.id),
      quantity: it.quantity || 1,
      note: it.notes,
      unitPriceShown: round2(it.totalItemPrice ?? it.basePrice ?? 0),
    })),
    payment: {
      method: order.paymentMethod || 'cash',
      received: order.amountReceived,
    },
    customerId: order.customerId,
    orderType: order.type === 'dine-in' ? 'dine_in' : 'takeaway',
    discount: order.discount || 0,
    table: order.tableId
      ? {
          id: order.tableId,
          name: order.tableName,
          ...(order.tableSignature ? { signature: order.tableSignature } : {}),
          ...(order.tableSplit ? { split: true } : {}),
          ...(Array.isArray(order.tablePaidItems) ? { paidItems: order.tablePaidItems } : {}),
        }
      : undefined,
    shiftId: shiftIdToUse,
  };
}

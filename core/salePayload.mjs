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
    lines: (order.items || []).flatMap(it => {
      const baseLine = {
        menuItemId: it.menuItemId || it.id,
        variantId: it.selectedVariant?.id,
        addonIds: (it.selectedAddons || []).map(a => a.id),
        note: it.notes,
        unitPriceShown: round2(it.totalItemPrice ?? it.basePrice ?? 0),
      };
      const totalQty = it.quantity || 1;
      if (Array.isArray(it.lineIds) && it.lineIds.length > 0) {
        const expanded = [];
        let left = totalQty;
        for (const part of it.lineIds) {
          if (left <= 0) break;
          const take = Math.min(left, Number(part.quantity || 0));
          if (take > 0) {
            expanded.push({ ...baseLine, lineId: part.lineId, quantity: take });
            left -= take;
          }
        }
        if (left > 0) {
          expanded.push({ ...baseLine, quantity: left });
        }
        return expanded;
      }
      return [{
        ...baseLine,
        ...(it.lineId ? { lineId: it.lineId } : {}),
        quantity: totalQty,
      }];
    }),
    payment: {
      method: order.paymentMethod || 'cash',
      received: order.amountReceived,
    },
    customerId: order.customerId,
    orderType: order.type === 'dine-in' ? 'dine-in' : 'takeaway',
    discount: order.discount || 0,
    ...(order.loyalty ? {
      loyalty: {
        redeemPoints: Number(order.loyalty.redeemPoints || 0),
        ...(order.loyalty.rulesVersion !== undefined ? { rulesVersion: order.loyalty.rulesVersion } : {}),
        ...(order.loyalty.clientLoyaltyDiscount !== undefined ? { clientLoyaltyDiscount: round2(order.loyalty.clientLoyaltyDiscount) } : {}),
      },
    } : {}),
    table: order.tableId
      ? {
          id: order.tableId,
          name: order.tableName,
          signature: order.tableSignature ?? '',
          ...(order.tableSplit ? { split: true } : {}),
        }
      : undefined,
    shiftId: shiftIdToUse,
  };
}

/**
 * Convert a queued SaleRequestPayload into a valid display Order object
 * so Sales/Dashboard/Reports/Shifts never crash when `items` or `total` are absent.
 */
export function salePayloadToDisplayOrder(payload, menuItems = []) {
  const p = payload && typeof payload === 'object' ? payload : {};
  if (Array.isArray(p.items) && typeof p.total === 'number') {
    return {
      ...p,
      status: p.status || 'completed',
      paymentMethod: p.paymentMethod || 'cash',
      type: p.type || 'takeaway',
      createdAt: p.createdAt || new Date().toISOString(),
    };
  }

  const lines = Array.isArray(p.lines) ? p.lines : [];
  const items = lines.map((line, idx) => {
    const m = Array.isArray(menuItems) ? menuItems.find(x => x.id === line.menuItemId) : null;
    const qty = Number(line.quantity || 1);
    const unitPrice = round2(
      line.unitPriceShown ?? m?.basePrice ?? 0
    );
    return {
      id: line.id || `${line.menuItemId || 'item'}-${idx}`,
      menuItemId: line.menuItemId,
      nameAr: m?.nameAr || line.name || 'صنف',
      nameEn: m?.nameEn || line.name || 'Item',
      basePrice: Number(m?.basePrice ?? unitPrice),
      quantity: qty,
      selectedAddons: Array.isArray(line.addonIds) ? line.addonIds.map(id => ({ id, nameAr: '', nameEn: '', price: 0 })) : [],
      notes: line.note || '',
      totalItemPrice: unitPrice,
    };
  });

  const subtotal = items.reduce((s, it) => s + round2(it.totalItemPrice * it.quantity), 0);
  const discount = round2(p.discount || 0);
  const total = Math.max(0, round2(subtotal - discount));
  const method = p.payment?.method || 'cash';
  return {
    id: String(p.id || ''),
    orderNumber: String(p.orderNumber || p.id || ''),
    items,
    subtotal,
    discount,
    tax: 0,
    serviceCharge: 0,
    total,
    paymentMethod: method,
    amountReceived: p.payment?.received ?? total,
    changeAmount: method === 'cash' ? Math.max(0, round2((p.payment?.received ?? total) - total)) : 0,
    type: (p.orderType === 'dine-in' || p.orderType === 'dine_in') ? 'dine-in' : (p.source === 'gaming' ? 'gaming' : 'takeaway'),
    source: p.source || 'pos',
    tableId: p.table?.id,
    tableName: p.table?.name,
    customerId: p.customerId,
    shiftId: p.shiftId || '',
    status: 'completed',
    createdAt: p.createdAt || new Date().toISOString(),
  };
}

/**
 * Merge server orders with locally queued pending/needs_review sales,
 * preferring the full Order saved in IndexedDB when available.
 */
export function mergeServerAndQueuedOrders(serverOrders = [], queuedItems = [], idbOrders = [], menuItems = []) {
  const merged = Array.isArray(serverOrders) ? [...serverOrders] : [];
  const seenIds = new Set(merged.map(o => o.id));
  const idbById = new Map((Array.isArray(idbOrders) ? idbOrders : []).map(o => [o.id, o]));

  for (const q of Array.isArray(queuedItems) ? queuedItems : []) {
    if (!q || (q.entity !== 'orders' && q.entity !== 'sales') || q.operation !== 'create') continue;
    if (!q.data || typeof q.data !== 'object') continue;
    const id = String(q.data.id || '');
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    const fromIdb = idbById.get(id);
    const displayOrder = (fromIdb && Array.isArray(fromIdb.items))
      ? fromIdb
      : salePayloadToDisplayOrder(q.data, menuItems);
    merged.unshift(displayOrder);
  }
  return merged;
}

/** Every sale (admin or cashier) requires an active open shift. */
export function requiresShiftToSell(activeShift) {
  return !activeShift || !activeShift.id;
}

/**
 * Q9: Cashiers only see orders belonging to their own active open shift
 * (including voided & pending queued orders). Admins see all orders.
 */
export function filterOrdersForRole(orders, role, activeShiftId) {
  const list = Array.isArray(orders) ? orders : [];
  if (role === 'cashier') {
    if (!activeShiftId) return [];
    return list.filter(o => o && o.shiftId === activeShiftId);
  }
  return list;
}

/** B1-R1-13: Only completed/active sales count toward revenue; voided/cancelled are excluded. */
export function isCountedSale(order) {
  return Boolean(order && order.status !== 'voided' && order.status !== 'cancelled');
}

/** B1-R1-14: Unified gaming session charge (ceil to whole minutes, rounded to 2 decimals). */
export function calcGamingSessionCharge(startTime, endTime, hourlyRate) {
  const startMs = new Date(startTime).getTime();
  const endMs = endTime ? new Date(endTime).getTime() : Date.now();
  const durationMinutes = Math.max(1, Math.ceil((endMs - startMs) / 60000));
  const totalAmount = round2((durationMinutes / 60) * Number(hourlyRate || 0));
  return { durationMinutes, totalAmount };
}

/** B1-R3-5: Tables with a queued sale waiting for sync must not be paid again until synced. */
export function getPendingSyncTableIds(queuedItems = []) {
  const ids = new Set();
  for (const q of Array.isArray(queuedItems) ? queuedItems : []) {
    if (!q || (q.entity !== 'sales' && q.entity !== 'orders') || q.operation !== 'create') continue;
    const tid = q.data?.table?.id || q.data?.tableId;
    if (tid) ids.add(String(tid));
  }
  return ids;
}

/** B1-R3-5 / B1-R3-6: Returns false if the table has a pending queued sale waiting for sync. */
export function canPayTable(tableId, pendingSyncTableIds) {
  if (!tableId || !pendingSyncTableIds) return true;
  return !pendingSyncTableIds.has(String(tableId));
}

/** B1-R2-1 / B1-R3-6: Only show full-screen loading on the very first load, never on background refreshes. */
export function shouldShowLoadingScreen(hasLoadedOnce) {
  return !hasLoadedOnce;
}

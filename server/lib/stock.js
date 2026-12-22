const crypto = require('crypto');
const { roundCost4 } = require('./money');

const roundQty4 = n => Math.round((Number(n) + Number.EPSILON) * 10000) / 10000;

const parseWq = raw => {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try { return JSON.parse(raw || '{}'); } catch { return {}; }
  }
  return { ...raw };
};

async function lockInventoryItems(tx, itemIds) {
  const sorted = [...new Set(itemIds.filter(Boolean))].sort();
  const map = new Map();
  for (const id of sorted) {
    const { rows } = await tx.query('SELECT * FROM inventory_items WHERE id=$1 FOR UPDATE', [id]);
    if (rows[0]) map.set(id, rows[0]);
  }
  startTotals.set(map, new Map([...map].map(([id, row]) => [id, totalWarehouseQty(row.warehouse_quantities)])));
  return map;
}

// Total quantity of each locked item before the operation touched it.
const startTotals = new WeakMap();

/** Locked items whose total fell to their minimum, or to zero, during this operation. */
function stockAlerts(map) {
  const alerts = [];
  for (const [id, row] of map) {
    const before = startTotals.get(map).get(id);
    const qty = totalWarehouseQty(row.warehouse_quantities);
    const crossed = limit => before > limit && qty <= limit;
    if (crossed(Number(row.min_level || 0)) || crossed(0)) {
      alerts.push({ nameAr: row.name_ar, nameEn: row.name_en || row.name_ar, unit: row.unit || '', qty });
    }
  }
  return alerts;
}

async function applyStockDelta(tx, {
  itemRow = null,
  itemId,
  warehouseId,
  delta,
  type,
  unitCost = 0,
  referenceId = null,
  userId = null,
  notes = null,
  dateStr = null,
}) {
  let row = itemRow;
  if (!row) {
    const res = await tx.query('SELECT * FROM inventory_items WHERE id=$1 FOR UPDATE', [itemId]);
    row = res.rows[0];
  }
  if (!row) return null;

  const wq = parseWq(row.warehouse_quantities);
  const prevQty = Number(wq[warehouseId] || 0);
  const signedDelta = roundQty4(delta);
  const newQty = roundQty4(prevQty + signedDelta);
  wq[warehouseId] = newQty;
  row.warehouse_quantities = wq;

  await tx.query(
    'UPDATE inventory_items SET warehouse_quantities=$2, updated_at=NOW() WHERE id=$1',
    [itemId, JSON.stringify(wq)]
  );

  const now = new Date().toISOString();
  const d = dateStr || now.slice(0, 10);
  const movId = `sm-${crypto.randomUUID()}`;
  await tx.query(
    `INSERT INTO stock_movements (id, item_id, warehouse_id, type, quantity, delta, unit_cost, reference_id, user_id, date, notes, created_at)
     VALUES ($1,$2,$3,$4,$5,$5,$6,$7,$8,$9,$10,$11)`,
    [movId, itemId, warehouseId, type, signedDelta, roundCost4(unitCost), referenceId, userId, d, notes, now]
  );

  return { movId, prevQty, newQty, delta: signedDelta };
}

function totalWarehouseQty(wqRaw) {
  const wq = parseWq(wqRaw);
  return roundQty4(Object.values(wq).reduce((s, v) => s + Number(v || 0), 0));
}

function recomputeWeightedCost(existingTotalQty, oldCostPerUnit, addedQty, purchaseUnitCost) {
  const existing = Number(existingTotalQty || 0);
  const added = Number(addedQty || 0);
  const pCost = Number(purchaseUnitCost || 0);
  if (existing <= 0 || existing + added <= 0) {
    return roundCost4(pCost);
  }
  return roundCost4((existing * Number(oldCostPerUnit || 0) + added * pCost) / (existing + added));
}

module.exports = {
  roundQty4,
  parseWq,
  lockInventoryItems,
  applyStockDelta,
  stockAlerts,
  totalWarehouseQty,
  recomputeWeightedCost,
};

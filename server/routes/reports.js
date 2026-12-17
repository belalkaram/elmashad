const router = require('express').Router();
const { query } = require('../db');
const { ensureD4Schema } = require('../lib/d4Schema');
const { businessDate, cairoHour, addBusinessDays } = require('../../core/businessDate.mjs');
const { computeSalesMetrics, isCountedOrder } = require('../../core/metrics.mjs');
const { hasTab } = require('../../core/tableTabs.mjs');

const parseJson = (v, fallback) => {
  if (v == null) return fallback;
  if (typeof v === 'string') {
    try { return JSON.parse(v); } catch { return fallback; }
  }
  return v;
};

function parseRange(req) {
  const today = businessDate(new Date());
  const from = (typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from))
    ? req.query.from
    : today;
  const to = (typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to))
    ? req.query.to
    : today;
  return { from, to, today };
}

function orderBusinessDate(o) {
  if (o.business_date && /^\d{4}-\d{2}-\d{2}$/.test(String(o.business_date))) {
    return String(o.business_date);
  }
  return businessDate(o.created_at || new Date());
}

function inRange(dateStr, from, to) {
  return dateStr >= from && dateStr <= to;
}

async function fetchOrdersAndTreasuryInRange(from, to) {
  await ensureD4Schema();
  const [ordRes, trRes] = await Promise.all([
    query('SELECT * FROM orders'),
    query('SELECT * FROM treasury_transactions'),
  ]);
  const orders = ordRes.rows.filter(o => inRange(orderBusinessDate(o), from, to));
  const treasury = trRes.rows.filter(tr => {
    const d = tr.date instanceof Date
      ? tr.date.toISOString().slice(0, 10)
      : (typeof tr.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(tr.date)
          ? tr.date.slice(0, 10)
          : businessDate(tr.created_at || new Date()));
    return inRange(d, from, to);
  });
  return { orders, treasury, allOrders: ordRes.rows, allTreasury: trRes.rows };
}

router.get('/summary', async (req, res, next) => {
  try {
    const { from, to, today } = parseRange(req);
    const { orders, treasury, allOrders } = await fetchOrdersAndTreasuryInRange(from, to);
    const metrics = computeSalesMetrics(orders, treasury);

    // Same day last week comparison (for today's KPI)
    const lastWeekDay = addBusinessDays(from, -7);
    const prevOrders = allOrders.filter(o => orderBusinessDate(o) === lastWeekDay);
    const prevMetrics = computeSalesMetrics(prevOrders, []);

    const [shiftsRes, tablesRes, custRes, invRes] = await Promise.all([
      query("SELECT id, user_id, user_name, start_time, start_balance FROM shifts WHERE status='open'"),
      query('SELECT id, name, status, tab FROM tables'),
      query('SELECT id, name, balance FROM customers'),
      query('SELECT id, name_ar, name_en, min_level, warehouse_quantities FROM inventory_items'),
    ]);

    const openTables = tablesRes.rows
      .map(t => ({ ...t, tab: parseJson(t.tab, null) }))
      .filter(hasTab);

    const creditReceivables = Math.round(
      custRes.rows.reduce((sum, c) => sum + Math.max(0, parseFloat(c.balance || 0)), 0) * 100
    ) / 100;

    const lowStockCount = invRes.rows.filter(item => {
      const wq = parseJson(item.warehouse_quantities, {});
      const qty = Object.values(wq).reduce((a, b) => a + Number(b || 0), 0);
      return qty <= Number(item.min_level || 0);
    }).length;

    res.json({
      from,
      to,
      today,
      ...metrics,
      comparison: {
        date: lastWeekDay,
        netSales: prevMetrics.netSales,
        orderCount: prevMetrics.orderCount,
      },
      openShiftsCount: shiftsRes.rows.length,
      openTablesCount: openTables.length,
      creditReceivables,
      lowStockCount,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/sales', async (req, res, next) => {
  try {
    const { from, to } = parseRange(req);
    const { orders, treasury } = await fetchOrdersAndTreasuryInRange(from, to);
    const metrics = computeSalesMetrics(orders, treasury);

    const byDay = new Map();
    for (const o of orders) {
      const d = orderBusinessDate(o);
      if (!byDay.has(d)) byDay.set(d, []);
      byDay.get(d).push(o);
    }
    const daily = [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, list]) => ({
        date,
        ...computeSalesMetrics(list, []),
      }));

    res.json({ from, to, ...metrics, daily });
  } catch (err) {
    next(err);
  }
});

router.get('/items', async (req, res, next) => {
  try {
    const { from, to } = parseRange(req);
    const { orders } = await fetchOrdersAndTreasuryInRange(from, to);
    const menuRes = await query('SELECT id, name_ar, name_en, cost FROM menu_items');
    const menuCostMap = new Map(menuRes.rows.map(m => [m.id, parseFloat(m.cost || 0)]));

    const agg = new Map();
    for (const o of orders) {
      if (!isCountedOrder(o)) continue;
      const items = parseJson(o.items, []);
      for (const it of items) {
        const id = String(it.menuItemId || it.id || 'unknown');
        const qty = Number(it.quantity || 0);
        const unitPrice = Number(it.totalItemPrice ?? it.unitPrice ?? 0);
        const revP = Math.round(unitPrice * qty * 100);
        const unitCost = menuCostMap.get(id) ?? 0;
        const costP = Math.round(unitCost * qty * 100);
        const cur = agg.get(id) || {
          menuItemId: id,
          nameAr: it.nameAr || id,
          nameEn: it.nameEn || id,
          quantity: 0,
          revenueP: 0,
          costP: 0,
        };
        cur.quantity += qty;
        cur.revenueP += revP;
        cur.costP += costP;
        agg.set(id, cur);
      }
    }

    const result = [...agg.values()]
      .map(r => ({
        menuItemId: r.menuItemId,
        nameAr: r.nameAr,
        nameEn: r.nameEn,
        quantity: r.quantity,
        revenue: r.revenueP / 100,
        cost: r.costP / 100,
        profit: (r.revenueP - r.costP) / 100,
      }))
      .sort((a, b) => b.profit - a.profit);

    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/hours', async (req, res, next) => {
  try {
    const { from, to } = parseRange(req);
    const { orders } = await fetchOrdersAndTreasuryInRange(from, to);
    const buckets = Array.from({ length: 24 }, (_, hour) => ({ hour, orderCount: 0, netSalesP: 0 }));
    for (const o of orders) {
      if (!isCountedOrder(o)) continue;
      const h = cairoHour(o.created_at || new Date());
      buckets[h].orderCount += 1;
      buckets[h].netSalesP += Math.round(Number(o.total || 0) * 100);
    }
    res.json(buckets.map(b => ({ hour: b.hour, orderCount: b.orderCount, netSales: b.netSalesP / 100 })));
  } catch (err) {
    next(err);
  }
});

router.get('/cashiers', async (req, res, next) => {
  try {
    const { from, to } = parseRange(req);
    const { orders } = await fetchOrdersAndTreasuryInRange(from, to);
    const byCashier = new Map();
    for (const o of orders) {
      const perf = parseJson(o.performed_by, {});
      const key = String(perf?.id || perf?.name || 'unknown');
      const name = String(perf?.name || key);
      if (!byCashier.has(key)) byCashier.set(key, { userId: key, name, orders: [] });
      byCashier.get(key).orders.push(o);
    }
    const result = [...byCashier.values()].map(c => {
      const m = computeSalesMetrics(c.orders, []);
      return {
        userId: c.userId,
        name: c.name,
        orderCount: m.orderCount,
        netSales: m.netSales,
        discounts: m.totalDiscounts,
        voidCount: m.voidCount,
        voidAmount: m.voidAmount,
      };
    }).sort((a, b) => b.netSales - a.netSales);

    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/shifts', async (req, res, next) => {
  try {
    const { from, to } = parseRange(req);
    const { orders } = await fetchOrdersAndTreasuryInRange(from, to);
    const shiftsRes = await query('SELECT * FROM shifts ORDER BY start_time DESC');

    const ordersByShift = new Map();
    for (const o of orders) {
      const sid = o.shift_id || 'unassigned';
      if (!ordersByShift.has(sid)) ordersByShift.set(sid, []);
      ordersByShift.get(sid).push(o);
    }

    const result = [];
    for (const sh of shiftsRes.rows) {
      const shOrders = ordersByShift.get(sh.id) || [];
      const shDate = businessDate(sh.start_time || new Date());
      if (shOrders.length === 0 && !inRange(shDate, from, to)) continue;
      const m = computeSalesMetrics(shOrders, []);
      result.push({
        id: sh.id,
        userId: sh.user_id,
        userName: sh.user_name,
        status: sh.status,
        startTime: sh.start_time,
        endTime: sh.end_time,
        startBalance: parseFloat(sh.start_balance || 0),
        expectedBalance: sh.expected_balance !== null ? parseFloat(sh.expected_balance) : null,
        endBalance: sh.end_balance !== null ? parseFloat(sh.end_balance) : null,
        variance: sh.variance !== null ? parseFloat(sh.variance) : null,
        modifiedAfterClose: Boolean(sh.modified_after_close),
        orderCount: m.orderCount,
        netSales: m.netSales,
        paymentBreakdown: m.paymentBreakdown,
      });
    }

    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/profit', async (req, res, next) => {
  try {
    const { from, to } = parseRange(req);
    const { orders, treasury } = await fetchOrdersAndTreasuryInRange(from, to);
    const metrics = computeSalesMetrics(orders, treasury);
    res.json({
      from,
      to,
      grossSales: metrics.grossSales,
      discounts: metrics.totalDiscounts,
      netSales: metrics.netSales,
      cogs: metrics.cogs,
      grossProfit: metrics.grossProfit,
      expenses: metrics.expenses,
      profit: metrics.profit,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

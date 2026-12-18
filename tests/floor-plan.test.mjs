import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers/server.mjs';
import { startPgTestServer } from './helpers/pg.mjs';
import { sendToTable, tabLines } from '../features/pos/tableTabs.ts';

const DRIVERS = [
  { name: 'SQLite', start: startTestServer },
  { name: 'PGlite', start: startPgTestServer },
];

for (const driver of DRIVERS) {
  test(`[${driver.name}] Floor Plan (2.2-9): floors CRUD, Indoor/Outdoor zones, batch layout preserves tab, delete guards & RBAC`, async () => {
    const srv = await driver.start({ env: { TEST_ADMIN_PASSWORD: 'TestAdmin!123' } });
    try {
      const admin = srv.createClient();
      const cashier = srv.createClient();
      assert.equal((await admin.request('/api/auth/login', {
        method: 'POST',
        body: { username: 'elmashad', password: 'TestAdmin!123' },
      })).status, 200);
      await cashier.loginAs('cashier');

      // 1) Default floor exists automatically (H7)
      const floorsRes1 = await admin.request('/api/tables/floors');
      assert.equal(floorsRes1.status, 200);
      assert.ok(floorsRes1.json.length >= 1, 'Default floor must be auto-created');
      const groundFloor = floorsRes1.json[0];

      // Cannot delete the last remaining floor
      const delLast = await admin.request(`/api/tables/floors/${groundFloor.id}`, { method: 'DELETE' });
      assert.ok(delLast.status === 409 || delLast.status === 422, `Deleting last floor must be rejected, got ${delLast.status}`);

      // 2) Create a second floor with indoor/outdoor zones
      const newFloor = {
        id: 'floor-roof',
        nameAr: 'الروف',
        nameEn: 'Roof Terrace',
        sortOrder: 1,
        areaType: 'outdoor',
        width: 1000,
        height: 640,
        zones: [
          { id: 'z-1', labelAr: 'تراس خارجي', labelEn: 'Outdoor Terrace', kind: 'outdoor', x: 20, y: 20, width: 400, height: 300 },
          { id: 'z-2', labelAr: 'البار', labelEn: 'Bar', kind: 'bar', x: 450, y: 20, width: 200, height: 120 },
        ],
      };
      const createFloor = await admin.request('/api/tables/floors', { method: 'POST', body: newFloor });
      assert.equal(createFloor.status, 200);
      assert.equal(createFloor.json.areaType, 'outdoor');
      assert.equal(createFloor.json.zones.length, 2);

      // 3) Create menu item & open a table with a tab on floor-roof
      assert.equal((await admin.request('/api/menu', {
        method: 'POST',
        body: { id: 'fp-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18, cost: 3, categoryId: 'cat-001', available: true, variants: [], addons: [], recipe: [] },
      })).status, 200);

      const teaLine = { id: 'fp-tea', nameAr: 'شاي', nameEn: 'Tea', basePrice: 18, quantity: 2, selectedAddons: [], notes: '', totalItemPrice: 18 };
      const tOpen = sendToTable(
        { id: 't-fp-1', name: 'R-1', capacity: 4, status: 'available', floorId: 'floor-roof', areaType: 'outdoor', shape: 'round', width: 110, height: 110 },
        [teaLine],
        new Date().toISOString(),
        'b-fp-1'
      ).value;
      const postT = await admin.request('/api/tables', { method: 'POST', body: tOpen });
      assert.equal(postT.status, 200);

      // 4) Batch layout update moves/resizes table WITHOUT touching its open tab (H5)
      const batchRes = await cashier.request('/api/tables/layout/batch', {
        method: 'PUT',
        body: {
          tables: [{ id: 't-fp-1', x: 320, y: 180, width: 140, height: 120, rotation: 45, shape: 'rect', areaType: 'outdoor', floorId: 'floor-roof' }],
        },
      });
      assert.equal(batchRes.status, 200, `Cashier batch layout failed: ${batchRes.status} ${batchRes.text}`);
      const tAfterBatch = (await admin.request('/api/tables')).json.find(t => t.id === 't-fp-1');
      assert.equal(tAfterBatch.x, 320);
      assert.equal(tAfterBatch.y, 180);
      assert.equal(tAfterBatch.width, 140);
      assert.equal(tabLines(tAfterBatch).length, 1, 'Batch layout must never wipe open tab');
      assert.equal(tabLines(tAfterBatch)[0].quantity, 2);

      // 5) Guards: cannot delete occupied table or floor with open tab; cashier cannot delete (H12)
      assert.equal((await cashier.request('/api/tables/t-fp-1', { method: 'DELETE' })).status, 403);
      assert.equal((await cashier.request('/api/tables/floors/floor-roof', { method: 'DELETE' })).status, 403);
      assert.equal((await admin.request('/api/tables/t-fp-1', { method: 'DELETE' })).status, 409);
      assert.equal((await admin.request('/api/tables/floors/floor-roof', { method: 'DELETE' })).status, 409);
    } finally {
      await srv.stop();
    }
  });
}

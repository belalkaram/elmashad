import test from 'node:test';
import assert from 'node:assert/strict';
import {
  equalShares, findTableByNumber, freeTable, hasTab, linesTotal, mergeTabs, removeFromTab, sendToTable, tabLines, tabSignature, takeLines, transferTab,
} from '../features/pos/tableTabs.ts';
import { analyzeChanges, effectiveFeatures, isWriteAllowed } from '../core/modules.mjs';

const line = (id, quantity, price = 10, extra = {}) => ({ id, quantity, totalItemPrice: price, selectedAddons: [], image: 'data:x', ...extra });
const table = id => ({ id, name: `T-${id}`, capacity: 4, status: 'available' });
const open = (id, ...lines) => sendToTable(table(id), lines, '2026-01-01T10:00:00Z', `b-${id}`).value;

test('rounds add up on one bill and pictures are not stored', () => {
  const t = sendToTable(open('1', line('tea', 2)), [line('tea', 1), line('cake', 1, 35)], '2026-01-01T11:00:00Z', 'b2').value;
  assert.equal(t.status, 'occupied');
  assert.deepEqual(tabLines(t).map(l => [l.id, l.quantity]), [['tea', 3], ['cake', 1]]);
  assert.equal(linesTotal(tabLines(t)), 65);
  assert.ok(!JSON.stringify(t).includes('data:x'));
});

test('splitting: parts always add up to the bill and the last part frees the table', () => {
  const t = open('1', line('tea', 3), line('cake', 1, 35));
  const first = takeLines(tabLines(t), [2, 0]).value;
  const rest = removeFromTab(t, first).value;
  assert.equal(linesTotal(first) + linesTotal(tabLines(rest)), linesTotal(tabLines(t)));
  const last = removeFromTab(rest, tabLines(rest)).value;
  assert.equal(last.status, 'available');
  assert.equal(last.tab, null);
});

test('splitting refuses nothing, too much, or items that are not there', () => {
  const t = open('1', line('tea', 1));
  assert.equal(takeLines(tabLines(t), [0]).error, 'nothing_selected');
  assert.equal(takeLines(tabLines(t), [2]).error, 'bad_quantity');
  assert.equal(removeFromTab(t, [line('tea', 2)]).error, 'not_on_table');
  assert.equal(removeFromTab(t, [line('cake', 1)]).error, 'not_on_table');
});

test('merge and transfer move the whole bill', () => {
  const [target, source] = mergeTabs(open('1', line('tea', 1)), open('2', line('tea', 2))).value;
  assert.equal(tabLines(target)[0].quantity, 3);
  assert.ok(!hasTab(source));
  const [from, to] = transferTab(target, table('3')).value;
  assert.ok(!hasTab(from) && tabLines(to)[0].quantity === 3);
  assert.equal(transferTab(to, open('4', line('tea', 1))).error, 'target_busy');
  assert.equal(mergeTabs(to, freeTable(from)).error, 'no_tab');
});

test('signature notices edits from another device', () => {
  const t = open('1', line('tea', 2));
  assert.notEqual(tabSignature(t), tabSignature(removeFromTab(t, [line('tea', 1)]).value));
  assert.equal(tabSignature(t), tabSignature(JSON.parse(JSON.stringify(t))));
});

test('equal shares are exact; QR table numbers match names', () => {
  assert.deepEqual(equalShares(100, 3), [33.34, 33.33, 33.33]);
  assert.equal(findTableByNumber([table('3'), table('13')], ' 3 ')?.id, '3');
  assert.equal(findTableByNumber([table('3')], ''), undefined);
});

test('super admin control of table bills', () => {
  assert.ok(effectiveFeatures({}).has('cap:tables.split'));
  const noTables = analyzeChanges({}, [{ key: 'module:tables', enabled: false }]).next;
  assert.ok(!noTables.has('cap:tables.tab'));
  assert.ok(isWriteAllowed(noTables, 'PUT', '/tables/1', {}), 'a bill that is already open can still be settled');
  assert.ok(!isWriteAllowed(noTables, 'POST', '/tables', {}));
});

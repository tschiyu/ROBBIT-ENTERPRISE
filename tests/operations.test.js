import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../model.js';
import { assertRevision } from '../storage.js';
test('demo dataset is complete, marked, separate and consistent', () => {
  const d = M.demoCycle(),
    s = { schema: 1, active: d.id, cycles: [d] },
    m = M.summary(d);
  assert.equal(M.validate(s), s);
  assert.equal(d.demo, true);
  assert.equal(d.products.length, 7);
  assert.equal(d.customers.length, 4);
  assert.equal(d.orders.length, 8);
  assert.equal(m.orders, 8);
  assert.ok(m.revenue > 0 && m.receivable > 0 && m.receipts > 0 && m.net !== null);
  assert.ok(d.orders.every((o) => o.date >= d.start && o.date <= d.end));
  assert.ok(d.customers.every((u) => u.name.startsWith('示範')));
  assert.equal(M.empty().cycles.length, 0);
});
test('daily sales use active orders and ordered continuous dates', () => {
  const d = M.demoCycle(),
    rows = M.dailySales(d, 14);
  assert.equal(
    rows.reduce((a, b) => a + b.value, 0),
    M.summary(d).revenue,
  );
  assert.ok(rows.every((r, i) => i === 0 || r.date > rows[i - 1].date));
  d.orders[0].canceled = true;
  d.orders[0].payments = [];
  assert.equal(
    M.dailySales(d, 14).reduce((a, b) => a + b.value, 0),
    M.summary(d).revenue,
  );
});
test('search, payment, fulfillment and date filters combine; canceled excluded from collect', () => {
  let d = M.demoCycle(),
    o = d.orders[0];
  assert.equal(
    M.orderMatch(o, {
      query: o.customerName,
      payment: 'collect',
      shipping: '未出貨',
      dateFrom: o.date,
      dateTo: o.date,
    }),
    true,
  );
  assert.equal(M.orderMatch(o, { query: 'not_a_customer' }), false);
  assert.equal(M.orderMatch(o, { payment: '已收清' }), false);
  assert.equal(M.orderMatch(o, { dateFrom: d.end }), false);
  o.canceled = true;
  assert.equal(M.orderMatch(o, { payment: 'collect' }), false);
  assert.equal(M.orderMatch(o, { payment: '已取消' }), true);
  assert.equal(M.orderMatch(o, { shipping: '未出貨' }), false);
});
test('only actionable collection, fulfillment and low-stock tasks remain', () => {
  const d = M.demoCycle();
  const orders = M.activeOrders(d);
  d.products[0].cost = null;
  d.products[1].stock = 0;
  let t = M.tasks(d);
  assert.equal(t.collect, orders.filter((o) => M.balance(o) > 0).length);
  assert.equal(t.ship, orders.filter((o) => o.fulfillment === '未出貨').length);
  assert.deepEqual(Object.keys(t).sort(), ['collect', 'low', 'ship']);
  assert.ok(t.low >= 1);
});
test('schema 1 legacy state without demo property is compatible', () => {
  const c = M.newCycle('Legacy', '2026-12-01', '2026-12-31');
  const state = { schema: 1, active: c.id, cycles: [c] };
  assert.equal(M.validate(state), state);
  assert.equal(c.demo, undefined);
});
test('referential validation rejects orphan order, disallowed tier, invalid legacy field format', () => {
  const d = M.demoCycle(),
    s = { schema: 1, active: d.id, cycles: [d] };
  const old = d.orders[0].customerId;
  d.orders[0].customerId = 'missing';
  assert.throws(() => M.validate(s));
  d.orders[0].customerId = old;
  const p = d.products[0],
    id = p.id;
  p.id = 'missing';
  assert.throws(() => M.validate(s));
  p.id = id;
  d.tiers.push('__proto__');
  assert.throws(() => M.validate(s));
  d.tiers.pop();
  p.cost = -1;
  assert.throws(() => M.validate(s));
});
test('stale local revision rejected deterministically', () => {
  assert.doesNotThrow(() => assertRevision(0, 0));
  assert.doesNotThrow(() => assertRevision(7, 7));
  assert.throws(() => assertRevision(7, 8), /其他頁籤/);
});

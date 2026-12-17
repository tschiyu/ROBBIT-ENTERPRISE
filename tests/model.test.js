import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../model.js';
function fixture() {
  let cycle = M.newCycle('2027 年節限定', '2026-12-16', '2027-02-10'),
    p = M.template(cycle)[0];
  p.cost = 11000;
  p.pack = 500;
  p.stock = 10;
  p.prices['批發價'] = 15000;
  cycle.products.push(p);
  let u = { id: M.uid(), name: '測試客戶', phone: '', tier: '批發價', note: '' };
  cycle.customers.push(u);
  let o = {
    id: M.uid(),
    date: '2026-12-20',
    customerId: u.id,
    customerName: u.name,
    tier: u.tier,
    lines: [{ productId: p.id, name: p.name, unit: p.unit, qty: 3, price: 15000, cost: M.cost(p) }],
    discount: 1000,
    shipping: 6000,
    shippingCost: 5000,
    payments: [{ id: M.uid(), date: '2027-02-12', method: '轉帳', amount: 20000, note: '' }],
    fulfillment: '未出貨',
    canceled: false,
    note: '',
  };
  cycle.orders.push(o);
  cycle.expenses.push({
    id: M.uid(),
    name: '廣告',
    date: '2026-12-20',
    category: '行銷',
    amount: 2000,
    note: '',
  });
  return { cycle, p, u, o, s: { schema: 1, active: cycle.id, cycles: [cycle] } };
}
test('reference template price, cost unknown', () => {
  let c = M.newCycle('a', '2026-01-01', '2026-01-02');
  let p = M.template(c);
  assert.equal(p.length, 7);
  assert.equal(p[0].prices['零售價'], 20000);
  assert.equal(p[6].prices['零售價'], 49000);
  assert.equal(p[0].cost, null);
  assert.equal(p[0].prices['批發價'], null);
});
test('sales, receipts, stock, expenses and margin calculation', () => {
  let { cycle, p, o, s } = fixture();
  assert.equal(M.total(o), 50000);
  assert.equal(M.balance(o), 30000);
  assert.equal(M.status(o), '部分收款');
  assert.equal(M.stock(cycle, p), 7);
  assert.deepEqual(M.summary(cycle), {
    revenue: 50000,
    knownCost: 34500,
    unknown: 0,
    receipts: 20000,
    receivable: 30000,
    shippingCost: 5000,
    expenses: 2000,
    units: 3,
    orders: 1,
    gross: 10500,
    net: 8500,
  });
  assert.equal(M.validate(s), s);
  assert.equal(M.customerReport(cycle)[0].unpaid, 30000);
  assert.equal(M.productReport(cycle)[0].revenue, 45000);
});
test('historical prices and costs unaffected by product edits', () => {
  let { cycle, p } = fixture();
  p.cost = 90000;
  p.prices['批發價'] = 33000;
  assert.equal(M.summary(cycle).knownCost, 34500);
  assert.equal(M.summary(cycle).revenue, 50000);
});
test('unknown cost cannot inflate profit; zero is valid', () => {
  let { cycle, o } = fixture();
  o.lines[0].cost = null;
  assert.equal(M.summary(cycle).unknown, 3);
  assert.equal(M.summary(cycle).net, null);
  o.lines[0].cost = 0;
  assert.equal(M.summary(cycle).net, 43000);
});
test('canceled order excluded, payment prevents cancellation', () => {
  let { cycle, o, p, s } = fixture();
  o.canceled = true;
  assert.throws(() => M.validate(s));
  o.payments = [];
  assert.equal(M.summary(cycle).revenue, 0);
  assert.equal(M.stock(cycle, p), 10);
  M.validate(s);
});
test('reject overpayment, excessive discount, bad date and unsafe image', () => {
  let { s, o, p } = fixture();
  o.payments[0].amount = 50001;
  assert.throws(() => M.validate(s));
  o.payments[0].amount = 20000;
  o.discount = 45001;
  assert.throws(() => M.validate(s));
  o.discount = 1000;
  o.date = '2026-12-32';
  assert.throws(() => M.validate(s));
  o.date = '2026-12-20';
  p.image = 'javascript:alert(1)';
  assert.throws(() => M.validate(s));
});
test('money parser and csv quoting, formula protection', () => {
  assert.equal(M.cents('1.23'), 123);
  assert.equal(M.cents('', true), null);
  assert.throws(() => M.cents('-2'));
  assert.throws(() => M.cents('1.234'));
  assert.throws(() => M.quantity('1.2'));
  assert.equal(M.csv([['=1+1', 'x"y', -3]]), '\uFEFF"\'=1+1","x""y","-3"');
});
test('JSON roundtrip preserves full data and invalid versions rejected', () => {
  let { s } = fixture();
  assert.deepEqual(M.validate(JSON.parse(JSON.stringify(s))), s);
  assert.throws(() => M.validate({ schema: 2, active: null, cycles: [] }));
});

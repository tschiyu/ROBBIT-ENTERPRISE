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
    lines: [
      { productId: p.id, name: p.name, unit: p.unit, qty: 3, price: 15000, cost: p.cost + p.pack },
    ],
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
test('reference template prices retain neutral compatibility fields', () => {
  let c = M.newCycle('a', '2026-01-01', '2026-01-02');
  let p = M.template(c);
  assert.equal(p.length, 7);
  assert.equal(p[0].prices['零售價'], 20000);
  assert.equal(p[6].prices['零售價'], 49000);
  assert.equal(p[0].cost, null);
  assert.equal(p[0].prices['批發價'], null);
});
test('sales, receipts, stock and income less expenditure', () => {
  let { cycle, p, o, s } = fixture();
  assert.equal(M.total(o), 50000);
  assert.equal(M.balance(o), 30000);
  assert.equal(M.status(o), '部分收款');
  assert.equal(M.stock(cycle, p), 7);
  assert.deepEqual(M.summary(cycle), {
    revenue: 50000,
    receipts: 20000,
    receivable: 30000,
    shippingCollected: 6000,
    freeShippingExpense: 0,
    shippingExpense: 6000,
    expenses: 2000,
    totalExpense: 8000,
    units: 3,
    orders: 1,
    net: 42000,
    cashBalance: 12000,
  });
  assert.equal(M.validate(s), s);
  assert.equal(M.customerReport(cycle)[0].unpaid, 30000);
  assert.equal(M.productReport(cycle)[0].revenue, 45000);
});
test('historical sales prices unaffected by product edits, legacy costs ignored', () => {
  let { cycle, p } = fixture();
  p.cost = 90000;
  p.prices['批發價'] = 33000;
  assert.equal(M.summary(cycle).net, 42000);
  assert.equal(M.summary(cycle).revenue, 50000);
});
test('legacy line cost changes never change income or balance', () => {
  let { cycle, o, s } = fixture();
  const before = M.summary(cycle);
  for (const cost of [null, 0, 12500, 999999]) {
    o.lines[0].cost = cost;
    assert.equal(M.validate(s), s);
    assert.deepEqual(M.summary(cycle), before);
    assert.deepEqual(M.productReport(cycle), [{ name: o.lines[0].name, qty: 3, revenue: 45000 }]);
  }
});
test('202 unpriced legacy cost units and NT$28,400 revenue display immediately', () => {
  const { cycle, o, s } = fixture();
  o.lines = [
    { ...o.lines[0], qty: 200, price: 14000, cost: null },
    { ...o.lines[0], qty: 2, price: 20000, cost: null },
  ];
  o.discount = o.shipping = o.shippingCost = 0;
  cycle.expenses = [];
  o.payments[0].amount = 2840000;
  const sum = M.summary(cycle);
  assert.equal(M.validate(s), s);
  assert.equal(sum.units, 202);
  assert.equal(sum.revenue, 2840000);
  assert.equal(sum.net, 2840000);
  assert.equal(sum.cashBalance, 2840000);
  cycle.expenses.push({
    id: M.uid(),
    date: o.date,
    name: '進貨',
    category: '商品進貨',
    amount: 1800000,
    note: '',
  });
  assert.equal(M.summary(cycle).totalExpense, 1800000);
  assert.equal(M.summary(cycle).net, 1040000);
});
test('expense list and summary reconcile, canceled shipping excluded, negative balance allowed', () => {
  const { cycle, o, s } = fixture();
  const rows = M.expenseReport(cycle);
  assert.equal(rows.length, 2);
  assert.equal(
    rows.reduce((n, e) => n + e.amount, 0),
    M.summary(cycle).totalExpense,
  );
  assert.equal(rows.find((e) => e.source === 'order').id, o.id);
  const expense = cycle.expenses[0];
  expense.amount = 60000;
  assert.equal(M.summary(cycle).net, -16000);
  assert.equal(M.summary(cycle).cashBalance, -46000);
  o.canceled = true;
  o.payments = [];
  assert.equal(M.validate(s), s);
  assert.equal(M.expenseReport(cycle).length, 1);
  assert.equal(M.summary(cycle).net, -60000);
});
test('an empty period has zero total expense, balance and cash balance', () => {
  const c = M.newCycle('Empty', '2026-12-01', '2026-12-31');
  assert.equal(M.summary(c).totalExpense, 0);
  assert.equal(M.summary(c).net, 0);
  assert.equal(M.summary(c).cashBalance, 0);
  assert.deepEqual(M.expenseReport(c), []);
});
test('old JSON can omit all retired unit cost fields', () => {
  const { cycle, p, o, s } = fixture();
  delete p.cost;
  delete p.pack;
  delete o.lines[0].cost;
  assert.equal(M.validate(s), s);
  assert.equal(M.summary(cycle).net, 42000);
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

test('customer-paid shipping matches income to expense without double counting or legacy mutations', () => {
  const {cycle,o,s} = fixture();
  for (const oldCost of [0, 5000, 6000, 10000]) {
    o.shippingCost = oldCost;
    const before = structuredClone(s);
    assert.equal(M.shippingMode(o), 'buyer');
    assert.equal(M.shippingExpense(o), 6000);
    assert.equal(M.summary(cycle).net, 42000);
    assert.equal(M.expenseReport(cycle).find(e=>e.source==='order').amount, 6000);
    assert.deepEqual(M.shippingFields('buyer',6000,o),{shipping:6000,shippingCost:oldCost});
    assert.deepEqual(s,before);
  }
  assert.deepEqual(M.shippingFields('buyer',7000,o),{shipping:7000,shippingCost:7000});
});
test('free shipping is expense only; pickup is neither revenue nor expense', () => {
  const {cycle,o,s} = fixture();
  Object.assign(o,M.shippingFields('free',6000,o));
  assert.equal(M.validate(s),s);
  assert.equal(M.shippingMode(o),'free');
  assert.equal(M.total(o),44000);
  assert.equal(M.balance(o),24000);
  assert.equal(M.summary(cycle).shippingCollected,0);
  assert.equal(M.summary(cycle).freeShippingExpense,6000);
  assert.equal(M.summary(cycle).net,36000);
  Object.assign(o,M.shippingFields('none',0,o));
  assert.equal(M.shippingMode(o),'none');
  assert.equal(M.shippingExpense(o),0);
  assert.equal(M.summary(cycle).net,42000);
  assert.equal(M.expenseReport(cycle).length,1);
});
test('mixed orders, cancellations, and shipping expense reconciliation', () => {
  const {cycle,o} = fixture();
  const copy=(mode,amount,canceled=false)=>({...structuredClone(o),id:M.uid(),...M.shippingFields(mode,amount),payments:[],canceled});
  cycle.orders.push(copy('free',8000),copy('buyer',5000,true),copy('free',9000,true),copy('none',0));
  const sum=M.summary(cycle);
  assert.equal(sum.shippingCollected,6000);
  assert.equal(sum.freeShippingExpense,8000);
  assert.equal(sum.shippingExpense,14000);
  assert.equal(sum.totalExpense,16000);
  assert.equal(sum.revenue,138000);
  assert.equal(sum.net,122000);
  assert.equal(sum.receivable,118000);
  assert.equal(M.expenseReport(cycle).reduce((n,e)=>n+e.amount,0),16000);
  assert.throws(()=>M.shippingFields('buyer',-1));
  assert.throws(()=>M.shippingFields('invalid',0));
});

test('photo frame defaults retain legacy photos without modifying their stored product', () => {
  const {p,s}=fixture();
  const before=structuredClone(s);
  assert.equal(M.validate(s),s);
  const f=M.photoFrame(p);
  assert.deepEqual(f,{mode:'auto',zoom:100,x:50,y:50});
  f.zoom=150;
  assert.deepEqual(s,before);
  assert.equal(M.isDefaultPhotoFrame(M.photoFrame(p)),true);
});
test('optional photo composition round trips and rejects unsafe or out-of-range settings', () => {
  const {p,s}=fixture();
  p.photoFrame={mode:'cover',zoom:175,x:20,y:80};
  assert.equal(M.validate(s),s);
  assert.deepEqual(M.photoFrame(JSON.parse(JSON.stringify(p))),p.photoFrame);
  const f={...p.photoFrame};
  for(const invalid of [null,[],{}, {...f,mode:'url()'}, {...f,zoom:99}, {...f,zoom:301}, {...f,zoom:150.5}, {...f,x:-1}, {...f,y:101}, {...f,zoom:'150'}, {...f,x:'50; color:red'}]){
    p.photoFrame=invalid;
    assert.throws(()=>M.validate(s),/產品/);
  }
  p.photoFrame=f;
  p.image='';
  assert.throws(()=>M.validate(s),/產品/);
  delete p.photoFrame;
  assert.equal(M.validate(s),s);
});

test('inventory receipts, legacy opening, cancellation, unlimited and cycle copy', () => {
  const {cycle,p,o,s}=fixture();
  const old=structuredClone(p);
  const opening=M.inventory(cycle,p);
  assert.equal(opening.receipts[0].qty,10);
  assert.equal(opening.receipts[0].date,cycle.start);
  assert.deepEqual(p,old);
  const receipts=[{id:M.uid(),date:'2026-12-16',qty:500,note:'第一批'},{id:M.uid(),date:'2026-12-18',qty:200,note:'第二批'}];
  Object.assign(p,M.inventoryFields(true,receipts));
  assert.equal(M.validate(s),s);
  assert.equal(M.totalStock(cycle,p),700);
  assert.equal(M.stock(cycle,p),697);
  o.fulfillment='已交付';
  assert.equal(M.stock(cycle,p),697);
  o.lines[0].qty=800;
  assert.equal(M.stock(cycle,p),-100);
  o.canceled=true;
  assert.equal(M.stock(cycle,p),700);
  o.canceled=false;
  Object.assign(p,M.inventoryFields(false,receipts));
  assert.equal(M.stock(cycle,p),null);
  assert.equal(M.inventory(cycle,p).receipts.length,2);
  Object.assign(p,M.inventoryFields(true,M.inventory(cycle,p).receipts));
  assert.equal(M.stock(cycle,p),-100);
  assert.deepEqual(M.copyInventory(p),{inventory:{enabled:true,receipts:[]},stock:0});
  assert.throws(()=>M.inventoryFields(true,[{...receipts[0],qty:0}]));
  assert.throws(()=>M.inventoryFields(true,[receipts[0],receipts[0]]));
  assert.throws(()=>M.inventoryFields(true,[{...receipts[0],date:'2026-02-30'}]));
  assert.throws(()=>M.inventoryFields(true,[{...receipts[0],qty:1000000},receipts[1]]));
  p.stock=701;
  assert.throws(()=>M.validate(s));
});

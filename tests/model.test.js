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

function bundleFixture(){
  const {cycle:c,o,s}=fixture();
  c.products=M.template(c);
  const [candy,peanut,spicy,peas,beans,b1,b2]=c.products;
  candy.stock=30;peanut.stock=12;spicy.stock=20;peas.stock=8;beans.stock=null;
  b1.components=M.presetComponents(c,b1);b2.components=M.presetComponents(c,b2);
  const row=(p,qty,parts=M.components(p))=>({productId:p.id,name:p.name,unit:p.unit,qty,price:p.prices['零售價'],cost:null,...(parts.length?{components:parts}:{})});
  o.lines=[row(candy,3),row(b1,2),row(b2,4)];o.payments=[];o.discount=0;o.shipping=0;o.shippingCost=0;
  return {c,o,s,candy,peanut,spicy,peas,beans,b1,b2,row};
}
test('shared component inventory from direct and multiple combinations; no double revenue',()=>{
  const {c,o,s,candy,peanut,spicy,peas,beans,b1,b2}=bundleFixture();
  assert.equal(M.stock(c,candy),21);
  assert.equal(M.directQty(c,candy),3);assert.equal(M.componentQty(c,candy),6);
  assert.equal(M.stock(c,peanut),10);assert.equal(M.stock(c,spicy),18);
  assert.equal(M.stock(c,peas),4);assert.equal(M.stock(c,beans),null);
  assert.equal(M.stock(c,b1),10);assert.equal(M.stock(c,b2),4);
  assert.equal(M.totalStock(c,b1),null);assert.equal(M.orderedQty(c,b2),4);
  assert.equal(M.summary(c).revenue,3*20000+2*59000+4*49000);
  assert.equal(M.summary(c).units,9);assert.equal(M.productReport(c).length,3);
  assert.equal(M.validate(s),s);
  o.canceled=true;assert.equal(M.stock(c,candy),30);assert.equal(M.stock(c,b2),8);
  o.canceled=false;assert.equal(M.stock(c,candy),21);
});
test('component quantity multiplier, combined shortages and edit credit; unlimited components do not limit',()=>{
  const {c,o,candy,peanut,spicy,peas,beans,b1,b2,row}=bundleFixture();
  b1.components[0].qty=2;
  const lines=[row(candy,20),row(b1,2),row(b2,2)];
  assert.deepEqual(M.shortages(c,lines).map(x=>[x.name,x.available,x.required]),[[candy.name,21,26]]);
  assert.equal(M.shortages(c,lines,o.lines).length,0);
  assert.equal(M.stock(c,b1),10);
  candy.stock=0; assert.equal(M.stock(c,candy),-9);assert.equal(M.stock(c,b1),0);
  for(const p of [candy,peanut,spicy,peas,beans]) p.stock=null;
  assert.equal(M.stock(c,b1),null);assert.equal(M.stock(c,b2),null);
});
test('legacy gift orders opt-in, future composition edits do not change history, cancellation/restore',()=>{
  const {c,o,s,candy,peanut,b1,row}=bundleFixture();
  o.lines=[row(b1,5,[])];const total=M.total(o);
  assert.equal(M.stock(c,candy),30);
  assert.equal(M.legacyBundleLines(c,b1.id).length,1);
  M.applyBundleHistory(c,b1.id,b1.components);
  assert.equal(M.stock(c,candy),25);
  assert.equal(M.total(o),total);
  b1.components[0].qty=3;
  M.applyBundleHistory(c,b1.id,b1.components); // cannot rewrite already captured recipes
  assert.equal(o.lines[0].components[0].qty,1);assert.equal(M.stock(c,candy),25);
  o.lines.push(row(b1,2));
  assert.equal(M.stock(c,candy),19);assert.equal(M.stock(c,peanut),5);
  o.canceled=true;assert.equal(M.stock(c,candy),30);
  o.canceled=false;assert.equal(M.stock(c,candy),19);
  assert.equal(M.validate(JSON.parse(JSON.stringify(s))).cycles[0].orders[0].lines[0].components[0].qty,1);
});
test('no self/duplicate/nested/dangling references and copy remaps component IDs',()=>{
  const {c,o,s,candy,b1,b2}=bundleFixture();
  const original=structuredClone(b1.components);
  for(const bad of [[{productId:b1.id,qty:1}],[{productId:b2.id,qty:1}],[{productId:'invalid',qty:1}],[original[0],original[0]],[{...original[0],qty:0}]]) {
    b1.components=bad;assert.throws(()=>M.validate(s),/組合/);
  }
  b1.components=original;
  assert.equal(M.referencedAsComponent(c,candy.id),true);
  const saved=o.lines[1].components;o.lines[1].components=[{productId:b2.id,qty:1}];
  assert.throws(()=>M.validate(s),/訂單品項/);o.lines[1].components=saved;
  const next=M.newCycle('next',c.start,c.end);next.products=M.copyProducts(c);
  const copied=next.products[5];assert.notEqual(copied.id,b1.id);
  assert.equal(copied.components[0].productId,next.products[0].id);
  assert.equal(M.stock(next,next.products[0]),0);
  assert.equal(M.stock(next,copied),0);
  M.validate({schema:1,active:next.id,cycles:[next]});
});

test('V2.6.1 regression: correct classic boxes without touching double boxes or money',()=>{
  const {c,o,s,candy,peanut,spicy,peas,beans,b1,b2,row}=bundleFixture();
  candy.stock=100; for(const p of [peanut,spicy,peas,beans]) p.stock=null;
  o.lines=[row(candy,50),row(peanut,10),row(spicy,7),row(peas,4),row(beans,5),
    row(b1,2),row(b2,8,M.components(b1))];
  const canceled={...structuredClone(o),id:M.uid(),canceled:true,lines:[row(b2,2,M.components(b1))]};
  c.orders.push(canceled);
  const financial=JSON.stringify(M.summary(c));
  const before=JSON.stringify(c);
  assert.deepEqual([candy,peanut,spicy,peas,beans].map(p=>M.componentQty(c,p)),[10,10,10,0,0]);
  const plan=M.bundleHistoryPreview(c,b2.id,b2.components,'all');
  assert.equal(JSON.stringify(c),before);
  assert.deepEqual(plan.changed,{orders:2,lines:2,active:8,canceled:2});
  assert.deepEqual(plan.delta.map(r=>[r.name,r.old,r.next]),
    [[peanut.name,20,12],[spicy.name,17,9],[peas.name,4,12],[beans.name,5,13]]);
  assert.equal(M.bundleHistoryPreview(c,b2.id,b2.components,'future').changed.lines,0);
  assert.equal(M.bundleHistoryPreview(c,b2.id,b2.components,'missing').changed.lines,0);
  const unchanged=structuredClone(o.lines.slice(0,-1));
  M.applyBundleHistory(c,b2.id,b2.components,'all');
  assert.deepEqual(o.lines.slice(0,-1),unchanged);
  assert.deepEqual([candy,peanut,spicy,peas,beans].map(p=>M.componentQty(c,p)),[10,2,2,8,8]);
  assert.deepEqual([candy,peanut,spicy,peas,beans].map(p=>M.orderedQty(c,p)),[60,12,9,12,13]);
  assert.equal(M.stock(c,candy),40);assert.equal(M.stock(c,b2),40);
  assert.equal(JSON.stringify(M.summary(c)),financial);
  assert.equal(M.applyBundleHistory(c,b2.id,b2.components,'all').lines,0);
  assert.deepEqual(canceled.lines[0].components,b2.components);
  canceled.canceled=false;assert.equal(M.stock(c,candy),38);assert.equal(M.componentQty(c,peas),10);
  canceled.canceled=true;
  M.validate(s);M.validate(JSON.parse(JSON.stringify(s)));
});
test('history correction modes, quantity changes, multiple lines and no cross-cycle scope',()=>{
  const {c,o,s,candy,b1,b2,row}=bundleFixture();
  o.lines=[row(b2,3,[]),row(b2,2,M.components(b1)),row(b2,4),row(b1,5)];
  const other=structuredClone(c);other.id=M.uid();s.cycles.push(other);
  const oldOther=JSON.stringify(other), oldB1=structuredClone(o.lines[3]);
  const correct=M.components(b2);correct[0].qty=2;
  assert.equal(M.applyBundleHistory(c,b2.id,correct,'future').lines,0);
  assert.equal(M.applyBundleHistory(c,b2.id,correct,'missing').lines,1);
  assert.equal(M.bundleHistory(c,b2.id,correct,'all').changed.orders,1);
  assert.equal(M.applyBundleHistory(c,b2.id,correct,'all').lines,2);
  assert.equal(M.applyBundleHistory(c,b2.id,[...correct].reverse(),'all').lines,0);
  assert.deepEqual(o.lines[3],oldB1);assert.equal(JSON.stringify(other),oldOther);
  assert.throws(()=>M.applyBundleHistory(c,b2.id,[{productId:b1.id,qty:1}],'all'),/組合/);
  assert.throws(()=>M.applyBundleHistory(c,b2.id,correct,'invalid'),/範圍/);
  assert.equal(M.stock(c,candy),7);
});

test('V2.8.0 30 gift boxes picked up 4 + 16 + 10 without changing inventory or accounting', () => {
  const {cycle,p,o,s}=fixture();
  o.lines[0].qty=30;
  const before=M.summary(cycle), stock=M.stock(cycle,p), amounts=M.total(o);
  let next=o;
  for (const [i,n,total] of [[1,4,4],[2,16,20],[3,10,30]]) {
    next=M.saveDelivery(next,{id:'batch-'+i,date:'2026-12-2'+i,items:[{productId:p.id,qty:n}],note:'內部'});
    cycle.orders[0]=next;
    assert.deepEqual(M.deliveryProgress(next),{ordered:30,delivered:total,remaining:30-total});
    assert.equal(M.deliveryStatus(next),total===30?'已交付':'部分交付');
    assert.equal(M.needsHandover(next),total<30);
    assert.deepEqual(M.summary(cycle),before);
    assert.equal(M.stock(cycle,p),stock);
    assert.equal(M.total(next),amounts);
    assert.equal(M.validate(s),s);
  }
  assert.deepEqual(M.validate(JSON.parse(JSON.stringify(s))),s);
  assert.equal(M.hasDeliveries(o),false);
  next=M.saveDelivery(next,{...next.deliveries[1],items:[{productId:p.id,qty:12}]});
  assert.equal(M.deliveryProgress(next).remaining,4);
  next=M.removeDelivery(next,'batch-3');
  assert.equal(M.deliveryProgress(next).remaining,14);
  next=M.removeDelivery(M.removeDelivery(next,'batch-1'),'batch-2');
  assert.equal(next.fulfillment,'未出貨');
  assert.equal(next.deliveries,undefined);
});
test('V2.8.0 aggregates duplicate lines, checks each SKU, and rejects invalid edits', () => {
  const {cycle,p,o}=fixture(), other=M.template(cycle)[1];
  cycle.products.push(other);
  o.lines.push({...o.lines[0],qty:2},{...o.lines[0],productId:other.id,name:other.name,qty:20});
  const batch={id:'a',date:o.date,items:[{productId:p.id,qty:5},{productId:other.id,qty:1}],note:''};
  const updated=M.saveDelivery(o,batch);
  assert.deepEqual(M.deliveryProducts(updated).map(r=>[r.ordered,r.delivered,r.remaining]),[[5,5,0],[20,1,19]]);
  for(const bad of [
    {...batch,id:'b',items:[{productId:p.id,qty:1}]},
    {...batch,items:[{productId:p.id,qty:6}]},
    {...batch,date:'2026-12-19'},
    {...batch,items:[{productId:p.id,qty:1},{productId:p.id,qty:1}]},
    {...batch,items:[{productId:p.id,qty:0}]},
    {...batch,items:[{productId:'missing',qty:1}]}
  ]) assert.throws(()=>M.saveDelivery(updated,bad));
  assert.throws(()=>M.reconcileDeliveries({...updated,lines:[updated.lines[0],updated.lines[2]]}));
  assert.throws(()=>M.validateDeliveries({...updated,canceled:true}));
  assert.throws(()=>M.validateDeliveries({...updated,fulfillment:'未出貨'}));
  assert.throws(()=>M.validateDeliveries({...updated,deliveries:[batch,batch]}));
  assert.throws(()=>M.saveDelivery({...o,canceled:true},batch));
  assert.equal(M.deliveryProgress(o).delivered,0);
});
test('V2.8.0 legacy whole-order statuses have no fabricated pickup dates', () => {
  const {o}=fixture();
  assert.deepEqual(M.deliveryProgress({...o,fulfillment:'已交付'}),{ordered:3,delivered:3,remaining:0});
  assert.deepEqual(M.deliveryProgress({...o,fulfillment:'已出貨'}),{ordered:3,delivered:0,remaining:3});
  assert.throws(()=>M.validateDeliveries({...o,fulfillment:'部分交付'}));
  assert.throws(()=>M.saveDelivery({...o,fulfillment:'已交付'},{id:'a',date:o.date,items:[{productId:o.lines[0].productId,qty:1}],note:''}));
});

test('V2.9.0 complete product quantities across payment and handover statuses, snapshots and zero rows',()=>{
  const {cycle,o}=fixture();
  cycle.products=M.template(cycle);
  const [candy,peanut,spicy,peas,beans,b1,b2]=cycle.products;
  b1.components=[{productId:candy.id,qty:1},{productId:peanut.id,qty:1},{productId:spicy.id,qty:1}];
  b2.components=[{productId:candy.id,qty:1},{productId:peas.id,qty:1},{productId:beans.id,qty:1}];
  const line=(p,qty,components)=>({productId:p.id,name:p.name,unit:p.unit,qty,price:p.prices['零售價'],...(components?{components}: {})});
  const order=(lines,fields={})=>({...o,id:M.uid(),discount:0,shipping:0,shippingCost:0,payments:[],lines,...fields});
  const first=order([line(b2,30,b2.components),line(candy,2),line(candy,3)]);
  first.deliveries=[{id:M.uid(),date:first.date,items:[{productId:b2.id,qty:4},{productId:candy.id,qty:2}],note:''},
    {id:M.uid(),date:first.date,items:[{productId:b2.id,qty:16}],note:''}];
  first.payments=[{id:M.uid(),date:first.date,method:'現金',amount:100,note:''}];
  const second=order([line(b1,5,b1.components)],{fulfillment:'已交付'});
  second.payments=[{id:M.uid(),date:second.date,method:'現金',amount:M.total(second),note:''}];
  const third=order([line(peanut,8)],{fulfillment:'已出貨'});
  const fourth=order([line(b2,100,b2.components),line(spicy,50)],{canceled:true});
  const fifth=order([line(candy,1)],{fulfillment:'未出貨'});
  const zero={...candy,id:M.uid(),sku:'ZERO',name:'零訂購品'};
  cycle.products.push(zero);
  cycle.orders=[first,second,third,fourth,fifth];
  // Current recipe differs from snapshots; existing order requirements must not change.
  b2.components=[{productId:candy.id,qty:2},{productId:peanut.id,qty:1}];
  candy.name='花生糖（更名）';
  const before=JSON.stringify(cycle), rows=M.productOrderQuantities(cycle);
  const r=p=>rows.find(x=>x.id===p.id);
  assert.equal(rows.length,8);
  assert.equal(r(candy).name,candy.name);
  assert.deepEqual([r(candy).ordered,r(candy).delivered,r(candy).remaining,r(candy).componentUsed,r(candy).physicalDemand],[6,2,4,35,41]);
  assert.deepEqual([r(peanut).ordered,r(peanut).delivered,r(peanut).remaining,r(peanut).componentUsed,r(peanut).physicalDemand],[8,0,8,5,13]);
  assert.equal(r(spicy).componentUsed,5);
  assert.equal(r(peas).componentUsed,30);
  assert.equal(r(beans).physicalDemand,30);
  assert.deepEqual([r(b1).ordered,r(b1).delivered,r(b1).remaining,r(b1).physicalDemand],[5,5,0,null]);
  assert.deepEqual([r(b2).ordered,r(b2).delivered,r(b2).remaining,r(b2).physicalDemand],[30,20,10,null]);
  assert.deepEqual([r(zero).ordered,r(zero).delivered,r(zero).remaining,r(zero).physicalDemand],[0,0,0,0]);
  assert.equal(M.status(first),'部分收款');
  assert.equal(M.status(second),'已收清');
  assert.equal(M.status(third),'未收款');
  const csv=M.productOrderQuantityRows(cycle);
  assert.equal(csv.length,9);
  assert.deepEqual(csv[7].slice(4),[30,20,10,0,'']);
  assert.equal(M.productOrderQuantityRows(M.newCycle('單獨週期','2026-01-01','2026-01-31')).length,1);
  assert.equal(JSON.stringify(cycle),before);
});

test('V2.9.0 ranking count custom, all, default, bounds and revenue order',()=>{
  const cycle=M.demoCycle(), before=JSON.stringify(cycle), all=M.productReport(cycle);
  assert.equal(all.length,7);
  assert.deepEqual(M.hotRank(cycle),all.slice(0,5));
  assert.deepEqual(M.hotRank(cycle,'2'),all.slice(0,2));
  for(const limit of [7,10,'all',100000]) assert.deepEqual(M.hotRank(cycle,limit),all);
  for(const invalid of [null,'',0,-1,1.5,'2.5','bad',100001,Infinity]) {
    assert.equal(M.hotRankLimit(invalid),null);
    assert.deepEqual(M.hotRank(cycle,invalid),all.slice(0,5));
  }
  assert.equal(JSON.stringify(cycle),before);
});

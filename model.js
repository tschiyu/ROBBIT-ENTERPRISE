export const VERSION = '2.9.0',
  SCHEMA = 1;
export const uid = () => crypto.randomUUID();
export const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
export const fmt = (n) =>
  n == null
    ? '未設定'
    : new Intl.NumberFormat('zh-TW', {
        style: 'currency',
        currency: 'TWD',
        maximumFractionDigits: 2,
        minimumFractionDigits: 0,
      }).format(n / 100);
export const decimal = (n) => (n == null ? '' : String(n / 100));
export function cents(v, optional = false) {
  if (v === '' || v == null) {
    if (optional) return null;
    throw Error('請填寫金額');
  }
  if (!/^\d+(\.\d{1,2})?$/.test(String(v))) throw Error('金額須為非負數，最多兩位小數');
  let n = Math.round(Number(v) * 100);
  if (!Number.isSafeInteger(n) || n > 100000000000) throw Error('金額超出範圍');
  return n;
}
export function quantity(v, optional = false) {
  if (v === '' || v == null) {
    if (optional) return null;
    throw Error('請填數量');
  }
  const n = Number(v);
  if (!/^\d+$/.test(String(v)) || !Number.isSafeInteger(n) || n > 1000000)
    throw Error('數量須為 0–1,000,000 的整數');
  return n;
}
export const tiers = ['零售價', '批發價', '廠商價'];
export function newCycle(name, start, end) {
  return {
    id: uid(),
    name,
    start,
    end,
    closed: false,
    tiers: [...tiers],
    products: [],
    customers: [],
    orders: [],
    expenses: [],
  };
}
export const empty = () => ({ schema: SCHEMA, active: null, cycles: [] });
const ref = [
  ['古早味花生糖', '300g', 200, 'candy'],
  ['五香花生', '370g', 230, 'peanut'],
  ['麻辣花生', '370g', 250, 'spicy'],
  ['原味豌豆酥', '270g', 180, 'peas'],
  ['養生黑豆', '275g', 190, 'blackbeans'],
  ['雙味花生禮盒', '1組', 590, ''],
  ['經典三味禮盒', '1組', 490, ''],
];
export function template(c) {
  return ref.map(([name, unit, price, img], i) => ({
    id: uid(),
    name,
    unit,
    sku: 'RB-' + String(i + 1).padStart(3, '0'),
    // Legacy schema-1 compatibility fields. Never used for financial calculations.
    cost: null,
    pack: 0,
    prices: Object.fromEntries(c.tiers.map((t) => [t, t === '零售價' ? price * 100 : null])),
    image: img ? 'assets/' + img + '.webp' : '',
    stock: null,
    note: '',
  }));
}
export const lineRevenue = (l) => l.qty * l.price;
export const linesSum = (o) => o.lines.reduce((a, l) => a + lineRevenue(l), 0);
export const total = (o) => linesSum(o) - o.discount + o.shipping;
// Schema 1 is unchanged. A customer-paid shipment is a matched income/expense.
export const shippingMode = (o) => o.shipping > 0 ? 'buyer' : o.shippingCost > 0 ? 'free' : 'none';
export const shippingExpense = (o) => o.shipping > 0 ? o.shipping : o.shippingCost;
export const shippingLabel = (o) => ({buyer: '客人自付運費', free: '免運（賣方負擔）', none: '無運費／自取'})[shippingMode(o)];
export function shippingFields(mode, amount, old = null) {
  if (!['buyer', 'free', 'none'].includes(mode)) throw Error('請選擇運費方式');
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > 100000000000) throw Error('運費金額不正確');
  const fields = {shipping: mode === 'buyer' ? amount : 0, shippingCost: mode === 'none' ? 0 : amount};
  // Preserve the original legacy snapshot if shipping was not changed.
  if (old && shippingMode(old) === mode && old.shipping === fields.shipping && shippingExpense(old) === fields.shippingCost)
    return {shipping: old.shipping, shippingCost: old.shippingCost};
  return fields;
}
export const received = (o) => o.payments.reduce((a, p) => a + p.amount, 0);
export const balance = (o) => total(o) - received(o);
export const status = (o) =>
  o.canceled ? '已取消' : balance(o) === 0 ? '已收清' : received(o) > 0 ? '部分收款' : '未收款';
export const activeOrders = (c) => c.orders.filter((o) => !o.canceled);
// Deliveries are optional schema-1 order metadata. Stock and revenue remain
// based on ordered quantities; handover never consumes the same stock twice.
export const hasDeliveries = o => Array.isArray(o.deliveries) && o.deliveries.length > 0;
export function deliveryProducts(o, excludeId = null) {
  const grouped = new Map();
  for (const l of o.lines) {
    if (!grouped.has(l.productId)) grouped.set(l.productId, {
      productId: l.productId, name: l.name, unit: l.unit, ordered: 0, delivered: 0
    });
    grouped.get(l.productId).ordered += l.qty;
  }
  if (hasDeliveries(o)) {
    for (const batch of o.deliveries)
      if (batch.id !== excludeId)
        for (const item of batch.items) {
          const row = grouped.get(item.productId);
          if (row) row.delivered += item.qty;
        }
  } else if (o.fulfillment === '已交付') {
    // Legacy whole-order completion has no known individual dates.
    for (const row of grouped.values()) row.delivered = row.ordered;
  }
  return [...grouped.values()].map(r=>({...r,remaining:r.ordered-r.delivered}));
}
export function deliveryProgress(o) {
  const rows=deliveryProducts(o);
  return rows.reduce((a,r)=>({ordered:a.ordered+r.ordered,delivered:a.delivered+r.delivered,
    remaining:a.remaining+r.remaining}),{ordered:0,delivered:0,remaining:0});
}
export function deliveryStatus(o) {
  if (!hasDeliveries(o)) return o.fulfillment;
  const {ordered,delivered}=deliveryProgress(o);
  return delivered===0?'未出貨':delivered===ordered?'已交付':'部分交付';
}
export const needsHandover = o => !o.canceled && ['未出貨','部分交付'].includes(deliveryStatus(o));
// Assert records against aggregate quantities per product, not against the
// order total alone. Duplicate lines for one SKU are intentionally combined.
export function validateDeliveries(o) {
  if (o.deliveries === undefined) {
    check(o.fulfillment !== '部分交付','部分交付必須有分批紀錄');
    return o;
  }
  check(records(o.deliveries) && o.deliveries.length > 0 && o.deliveries.length <= 10000 &&
    !o.canceled,'交付紀錄格式或取消狀態');
  const ordered=new Map();
  for (const l of o.lines) ordered.set(l.productId,(ordered.get(l.productId)||0)+l.qty);
  const used=new Map();
  for (const b of o.deliveries) {
    check(date(b.date) && b.date>=o.date && str(b.note) && Array.isArray(b.items) &&
      b.items.length>0 && b.items.length<=1000,'交付日期或品項（不得早於訂單日期）');
    const unique=new Set();
    for (const i of b.items) {
      check(i && ordered.has(i.productId) && !unique.has(i.productId) && qty(i.qty) && i.qty>0,
        '交付商品或數量');
      unique.add(i.productId);
      const n=(used.get(i.productId)||0)+i.qty;
      check(n<=ordered.get(i.productId),'已交付數量超過訂購數量；請先修正交付紀錄');
      used.set(i.productId,n);
    }
  }
  check(o.fulfillment===deliveryStatus(o),'交付狀態與分批紀錄不符');
  return o;
}
// Pure updates make invalid edits non-destructive, and retain all other fields.
export function reconcileDeliveries(o) {
  const next={...o};
  if (hasDeliveries(next)) next.fulfillment=deliveryStatus(next);
  return validateDeliveries(next);
}
export function saveDelivery(o,batch) {
  if (!o || o.canceled || (!hasDeliveries(o) && o.fulfillment==='已交付'))
    throw Error('此訂單已取消或已整單交付，請先確認原出貨狀態');
  const deliveries=structuredClone(o.deliveries||[]);
  const ix=deliveries.findIndex(b=>b.id===batch.id);
  if (ix<0) deliveries.push(structuredClone(batch));
  else deliveries[ix]=structuredClone(batch);
  // Validate the exact new records before committing to storage.
  return reconcileDeliveries({...o,deliveries});
}
export function removeDelivery(o,batchId) {
  if (!o || o.canceled || !hasDeliveries(o) || !o.deliveries.some(b=>b.id===batchId))
    throw Error('交付紀錄不存在或不可修改');
  const next={...o,deliveries:o.deliveries.filter(b=>b.id!==batchId)};
  if (!next.deliveries.length) {
    delete next.deliveries;
    next.fulfillment='未出貨';
  }
  return reconcileDeliveries(next);
}

// Inventory is scoped to a product in its current cycle. Legacy stock was
// total supplied, not remaining. Read it as a virtual opening receipt.
export function inventory(c, p) {
  if (p.inventory !== undefined) return structuredClone(p.inventory);
  return {
    enabled: p.stock != null,
    receipts: p.stock > 0 ? [{id:p.id, date:c.start, qty:p.stock,
      note:'舊版期初庫存（日期為週期起日，實際進貨日未知）'}] : [],
  };
}
export const tracksStock = (p) => !!p && (p.inventory === undefined ? p.stock != null : p.inventory.enabled);
export const inventorySum = (r) => r.reduce((sum, entry) => sum + entry.qty, 0);
export const isBundle = (p) => Array.isArray(p.components) && p.components.length > 0;
export const components = (p) => structuredClone(p.components || []);
export const soldQty = (c,p) => activeOrders(c).flatMap(o=>o.lines)
  .filter(l=>l.productId===p.id).reduce((a,l)=>a+l.qty,0);
// Order snapshots, not the current recipe, determine physical stock demand.
// A bundle line only consumes components, never an additional copy of itself.
export function stockDemand(lines) {
  const demand = new Map();
  const add=(id,n)=>{
    const sum=(demand.get(id)||0)+n;
    check(Number.isSafeInteger(sum),'庫存需求超出範圍');
    demand.set(id,sum);
  };
  for(const l of lines) {
    if(l.components?.length) for(const r of l.components) add(r.productId,r.qty*l.qty);
    else add(l.productId,l.qty);
  }
  return demand;
}
export const orderDemand = (c) => stockDemand(activeOrders(c).flatMap(o=>o.lines));
export const totalStock = (c, p) => !isBundle(p) && tracksStock(p) ? (p.inventory ? inventorySum(p.inventory.receipts) : p.stock) : null;
export const orderedQty = (c, p) => isBundle(p) ? soldQty(c,p) : (orderDemand(c).get(p.id)||0);
export const directQty = (c,p) => activeOrders(c).flatMap(o=>o.lines)
  .filter(l=>l.productId===p.id && !l.components?.length).reduce((a,l)=>a+l.qty,0);
export const componentQty = (c,p) => isBundle(p)?0:orderedQty(c,p)-directQty(c,p);
export const physicalStock = (c,p,demand=orderDemand(c)) => totalStock(c,p)===null?null:totalStock(c,p)-(demand.get(p.id)||0);
export function bundleLimits(c,p,demand=orderDemand(c)) {
  return (p.components||[]).map(r=>{
    const child=c.products.find(q=>q.id===r.productId);
    const available=physicalStock(c,child,demand);
    return {...r,name:child.name,unit:child.unit,available,sets:available===null?null:Math.max(0,Math.floor(available/r.qty))};
  });
}
export function stock(c,p) {
  if(!isBundle(p)) return physicalStock(c,p);
  const limits=bundleLimits(c,p).map(r=>r.sets).filter(v=>v!==null);
  return limits.length?Math.min(...limits):null;
}
export const stockManaged = (c,p) => isBundle(p)?p.components.some(r=>tracksStock(c.products.find(q=>q.id===r.productId))):tracksStock(p);
export function shortages(c,lines,previous=[]) {
  const next=stockDemand(lines), prev=stockDemand(previous), current=orderDemand(c);
  return [...next].flatMap(([id,q])=>{
    const p=c.products.find(p=>p.id===id), available=physicalStock(c,p,current), before=prev.get(id)||0;
    return available!==null && q>before && q>available+before
      ? [{id,name:p.name,available:available+before,required:q}] : [];
  });
}
export const referencedAsComponent = (c,id) => c.products.some(p=>p.components?.some(r=>r.productId===id))
  || c.orders.some(o=>o.lines.some(l=>l.components?.some(r=>r.productId===id)));
// Explicitly repair snapshots only for the selected product and cycle.
export const legacyBundleLines = (c,id) => c.orders.flatMap(o=>o.lines.filter(l=>l.productId===id&&!l.components?.length));
export function sameComponents(a=[],b=[]) {
  return a.length===b.length && a.every(r=>b.some(q=>q.productId===r.productId&&q.qty===r.qty));
}
export function bundleHistory(c,id,parts,mode='all') {
  check(['future','missing','all'].includes(mode),'歷史訂單套用範圍');
  const entries=c.orders.flatMap(o=>o.lines.filter(l=>l.productId===id).map(l=>({o,l})));
  const missing=entries.filter(({l})=>!l.components?.length);
  const different=entries.filter(({l})=>!sameComponents(l.components||[],parts));
  const changes=mode==='future'?[]:mode==='missing'?missing:different;
  const stats=(rows)=>({lines:rows.length,orders:new Set(rows.map(({o})=>o.id)).size,
    active:rows.filter(({o})=>!o.canceled).reduce((n,{l})=>n+l.qty,0),
    canceled:rows.filter(({o})=>o.canceled).reduce((n,{l})=>n+l.qty,0)});
  return {entries:stats(entries),missing:stats(missing),different:stats(different),changed:stats(changes),changes};
}
export function applyBundleHistory(c,id,parts,mode='missing') {
  check(validComponents(c,id,parts),'組合成分');
  const plan=bundleHistory(c,id,parts,mode);
  for(const {l} of plan.changes) l.components=structuredClone(parts);
  return plan.changed;
}
export function bundleHistoryPreview(c,id,parts,mode) {
  const trial=structuredClone(c);
  const stats=bundleHistory(c,id,parts,mode);
  applyBundleHistory(trial,id,parts,mode);
  const before=orderDemand(c),after=orderDemand(trial);
  const delta=c.products.filter(p=>p.id!==id).flatMap(p=>{
    const old=before.get(p.id)||0,next=after.get(p.id)||0;
    if(old===next) return [];
    return [{id:p.id,name:p.name,old,next,available:physicalStock(c,p,before),remaining:physicalStock(c,p,after)}];
  });
  return {...stats,delta,trial};
}
// Presets use unique SKU (or a unique exact catalog name) within this cycle.
// They are only suggestions; never mutate existing data without saving.
const presetRows={
  'RB-006':{name:'雙味花生禮盒',items:[0,1,2]},
  'RB-007':{name:'經典三味禮盒',items:[0,3,4]},
};
export function presetComponents(c,p) {
  const spec=(Object.hasOwn(presetRows,p.sku)?presetRows[p.sku]:null)||Object.values(presetRows).find(r=>r.name===p.name);
  if(!spec) return null;
  const parts=spec.items.map(i=>{
    const sku='RB-'+String(i+1).padStart(3,'0');
    const bySku=c.products.filter(q=>q.sku===sku), byName=c.products.filter(q=>q.name===ref[i][0]);
    const matches=bySku.length?bySku:byName;
    return matches.length===1 && matches[0].id!==p.id && !isBundle(matches[0]) ? {productId:matches[0].id,qty:1}:null;
  });
  return parts.every(Boolean)&&new Set(parts.map(r=>r.productId)).size===parts.length?parts:null;
}
export function copyProducts(src) {
  const ids=new Map(src.products.map(p=>[p.id,uid()]));
  return src.products.map(p=>({
    ...structuredClone(p),id:ids.get(p.id),...copyInventory(p),cost:null,pack:0,
    ...(isBundle(p)?{components:p.components.map(r=>({...r,productId:ids.get(r.productId)}))}:{})
  }));
}
// Keep schema-1 aggregate projection. Disabling tracking retains receipts.
export function inventoryFields(enabled, receipts) {
  const result = {enabled, receipts:structuredClone(receipts)};
  check(validInventory(result), '庫存紀錄／總庫存（上限 1,000,000 件）');
  return {inventory:result, stock:enabled ? inventorySum(receipts) : null};
}
export function copyInventory(p) {
  return inventoryFields(tracksStock(p), []);
}
// Both explicit cycle expenses and shipping expenditure on valid orders are
// included exactly once. Legacy unit/line costs never contribute to expenditure.
export function expenseReport(c) {
  const rows = c.expenses.map((e) => ({ ...e, source: 'manual' }));
  for (const o of activeOrders(c))
    if (shippingExpense(o) > 0)
      rows.push({
        id: o.id,
        date: o.date,
        name: '訂單 #' + o.id.slice(0, 8).toUpperCase() + ' ' + shippingLabel(o),
        category: '出貨運費',
        amount: shippingExpense(o),
        note: '',
        source: 'order',
      });
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}
export function summary(c) {
  const orders = activeOrders(c);
  let revenue = 0,
    receipts = 0,
    shippingCollected = 0,
    freeShippingExpense = 0,
    units = 0;
  for (const o of orders) {
    revenue += total(o);
    receipts += received(o);
    shippingCollected += o.shipping;
    if (shippingMode(o) === 'free') freeShippingExpense += shippingExpense(o);
    for (const l of o.lines) units += l.qty;
  }
  const expenses = c.expenses.reduce((a, e) => a + e.amount, 0);
  const orderShippingExpense = shippingCollected + freeShippingExpense;
  const totalExpense = orderShippingExpense + expenses;
  return {
    revenue,
    receipts,
    receivable: revenue - receipts,
    shippingCollected,
    freeShippingExpense,
    shippingExpense: orderShippingExpense,
    expenses,
    totalExpense,
    units,
    orders: orders.length,
    net: revenue - totalExpense,
    cashBalance: receipts - totalExpense,
  };
}
export function productReport(c) {
  let map = new Map();
  for (const o of activeOrders(c))
    for (const l of o.lines) {
      let r = map.get(l.productId) || { name: l.name, qty: 0, revenue: 0 };
      r.name = l.name;
      r.qty += l.qty;
      r.revenue += lineRevenue(l);
      map.set(l.productId, r);
    }
  return [...map.values()].sort((a, b) => b.revenue - a.revenue);
}
// Aggregate all catalog products by stable product ID. Delivery/payment
// states never filter this report; canceled orders are not active sales.
// Bundle consumption uses each order's saved composition, not today's recipe.
export function productOrderQuantities(c) {
  const totals = new Map(c.products.map(p => [p.id, {
    id:p.id, sku:p.sku, name:p.name, unit:p.unit, bundle:isBundle(p),
    ordered:0, delivered:0, remaining:0, componentUsed:0, physicalDemand:isBundle(p)?null:0
  }]));
  const orders=activeOrders(c), demand=stockDemand(orders.flatMap(o=>o.lines));
  for (const o of orders) {
    for (const line of deliveryProducts(o)) {
      const row=totals.get(line.productId);
      row.ordered+=line.ordered;
      row.delivered+=line.delivered;
      row.remaining+=line.remaining;
    }
    for (const l of o.lines) for (const part of l.components||[]) {
      const row=totals.get(part.productId);
      row.componentUsed+=part.qty*l.qty;
    }
  }
  for (const row of totals.values())
    if (!row.bundle) row.physicalDemand=demand.get(row.id)||0;
  return [...totals.values()];
}
export function productOrderQuantityRows(c) {
  return [
    ['SKU','商品','規格','商品類型','訂購量','已交付量','未交付量','組合成分需求量','單品備貨需求量'],
    ...productOrderQuantities(c).map(r=>[
      r.sku,r.name,r.unit,r.bundle?'組合商品':'單一商品',
      r.ordered,r.delivered,r.remaining,r.componentUsed,r.physicalDemand??''
    ])
  ];
}
// The limit is a device display preference, never a ledger field.
export const DEFAULT_HOT_RANK_LIMIT=5;
export function hotRankLimit(value) {
  if(value==='all') return 'all';
  if(typeof value!=='string' && typeof value!=='number') return null;
  if(!/^\d+$/.test(String(value))) return null;
  const n=Number(value);
  return Number.isInteger(n)&&n>=1&&n<=100000?n:null;
}
export function hotRank(c,limit=DEFAULT_HOT_RANK_LIMIT) {
  const r=productReport(c), n=hotRankLimit(limit)??DEFAULT_HOT_RANK_LIMIT;
  return n==='all'?r:r.slice(0,n);
}
export function customerReport(c) {
  let m = new Map();
  for (const o of activeOrders(c)) {
    let r = m.get(o.customerId) || {
      id: o.customerId,
      name: c.customers.find((x) => x.id === o.customerId)?.name || o.customerName,
      orders: 0,
      total: 0,
      paid: 0,
      unpaid: 0,
    };
    r.orders++;
    r.total += total(o);
    r.paid += received(o);
    r.unpaid += balance(o);
    m.set(o.customerId, r);
  }
  return [...m.values()].sort((a, b) => b.unpaid - a.unpaid);
}
export function csv(rows) {
  return (
    '\uFEFF' +
    rows
      .map((r) =>
        r
          .map((v) => {
            let s = v == null ? '' : String(v);
            if (typeof v === 'string' && /^[\s\u0000-\u001f]*[=+\-@]/.test(s)) s = "'" + s;
            return '"' + s.replaceAll('"', '""') + '"';
          })
          .join(','),
      )
      .join('\r\n')
  );
}
const str = (x) => typeof x === 'string' && x.length <= 10000,
  nonempty = (x) => str(x) && x.trim().length > 0;
const date = (x) =>
  typeof x === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(x) &&
  !isNaN(Date.parse(x)) &&
  new Date(x).toISOString().slice(0, 10) === x;
const amount = (x) => Number.isSafeInteger(x) && x >= 0 && x <= 100000000000,
  nullable = (x) => x === null || amount(x);
const qty = (x) => Number.isInteger(x) && x >= 0 && x <= 1000000;
const records = (x) =>
  Array.isArray(x) &&
  x.length <= 100000 &&
  x.every((v) => v && nonempty(v.id)) &&
  new Set(x.map((v) => v.id)).size === x.length;
const validInventory = (v) => !!v && typeof v === 'object' && !Array.isArray(v) &&
  typeof v.enabled === 'boolean' && records(v.receipts) && v.receipts.length <= 10000 &&
  v.receipts.every(r => date(r.date) && qty(r.qty) && r.qty > 0 && str(r.note)) &&
  inventorySum(v.receipts) <= 1000000;
// Non-nested combinations use only same-cycle ordinary products, unique by ID.
export function validComponents(c,id,parts,allowEmpty=false) {
  return Array.isArray(parts) && parts.length <= 100 && (allowEmpty || parts.length>0) &&
    parts.every(r=>r && nonempty(r.productId) && r.productId!==id && qty(r.qty) && r.qty>0 &&
      c.products.some(p=>p.id===r.productId&&!isBundle(p))) &&
    new Set(parts.map(r=>r.productId)).size===parts.length;
}
// Optional schema-1 photo framing. Old photos use the original proportions.
export const defaultPhotoFrame = () => ({mode: 'auto', zoom: 100, x: 50, y: 50});
export const validPhotoFrame = (f) =>
  !!f && typeof f === 'object' && !Array.isArray(f) &&
  ['auto','cover'].includes(f.mode) &&
  Number.isInteger(f.zoom) && f.zoom >= 100 && f.zoom <= 300 &&
  Number.isInteger(f.x) && f.x >= 0 && f.x <= 100 &&
  Number.isInteger(f.y) && f.y >= 0 && f.y <= 100;
export const photoFrame = (p) => validPhotoFrame(p.photoFrame) ? {...p.photoFrame} : defaultPhotoFrame();
export const isDefaultPhotoFrame = (f) =>
  f.mode === 'auto' && f.zoom === 100 && f.x === 50 && f.y === 50;
const image = (x) =>
  typeof x === 'string' &&
  (x === '' ||
    /^assets\/(candy|peanut|spicy|peas|blackbeans)\.webp$/.test(x) ||
    (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(x) && x.length <= 1200000));
const check = (ok, msg) => {
  if (!ok) throw Error('資料驗證失敗：' + msg);
};
export function validate(s) {
  check(s && s.schema === SCHEMA && records(s.cycles), '版本或週期格式');
  check(s.active === null || s.cycles.some((c) => c.id === s.active), '目前週期');
  for (const c of s.cycles) {
    check(
      (c.demo === undefined || typeof c.demo === 'boolean') &&
        nonempty(c.name) &&
        date(c.start) &&
        date(c.end) &&
        c.start <= c.end &&
        typeof c.closed === 'boolean',
      '週期資訊',
    );
    check(
      Array.isArray(c.tiers) &&
        c.tiers.length >= 1 &&
        c.tiers.length <= 20 &&
        c.tiers.every(
          (t) =>
            nonempty(t) && t.length <= 40 && !['__proto__', 'constructor', 'prototype'].includes(t),
        ) &&
        new Set(c.tiers).size === c.tiers.length,
      '價格類別',
    );
    check(
      records(c.products) && records(c.customers) && records(c.orders) && records(c.expenses),
      '明細格式',
    );
    for (const p of c.products)
      check(
        nonempty(p.name) &&
          str(p.unit) &&
          str(p.sku) &&
          (p.cost == null || amount(p.cost)) &&
          (p.pack == null || amount(p.pack)) &&
          p.prices &&
          c.tiers.every((t) => Object.hasOwn(p.prices, t) && nullable(p.prices[t])) &&
          image(p.image) &&
          (p.photoFrame === undefined || (!!p.image && validPhotoFrame(p.photoFrame))) &&
          (p.stock === null || qty(p.stock)) &&
          (p.inventory === undefined || (validInventory(p.inventory) &&
            p.stock === (p.inventory.enabled ? inventorySum(p.inventory.receipts) : null))) &&
          (p.components === undefined || (validComponents(c,p.id,p.components,true) &&
            (!isBundle(p) || !tracksStock(p)))) &&
          str(p.note),
        '產品／組合成分', 
      );
    for (const u of c.customers)
      check(nonempty(u.name) && str(u.phone) && str(u.note) && c.tiers.includes(u.tier), '客戶');
    for (const o of c.orders) {
      check(
        c.customers.some((u) => u.id === o.customerId) &&
          date(o.date) &&
          o.date >= c.start &&
          o.date <= c.end &&
          nonempty(o.customerId) &&
          nonempty(o.customerName) &&
          nonempty(o.tier) &&
          str(o.note) &&
          ['未出貨', '已出貨', '部分交付', '已交付'].includes(o.fulfillment) &&
          typeof o.canceled === 'boolean' &&
          amount(o.discount) &&
          amount(o.shipping) &&
          amount(o.shippingCost) &&
          Array.isArray(o.lines) &&
          o.lines.length &&
          o.lines.length <= 1000 &&
          records(o.payments),
        '訂單',
      );
      for (const l of o.lines)
        check(
          c.products.some((p) => p.id === l.productId) &&
            nonempty(l.productId) &&
            nonempty(l.name) &&
            str(l.unit) &&
            qty(l.qty) &&
            l.qty > 0 &&
            amount(l.price) &&
            (l.cost == null || amount(l.cost)) &&
            (l.components === undefined || validComponents(c,l.productId,l.components,true)) &&
            Number.isSafeInteger(l.qty * l.price),
          '訂單品項',
        );
      validateDeliveries(o);
      for (const p of o.payments)
        check(
          date(p.date) && amount(p.amount) && p.amount > 0 && nonempty(p.method) && str(p.note),
          '收款',
        );
      check(
        Number.isSafeInteger(linesSum(o)) &&
          Number.isSafeInteger(received(o)) &&
          Number.isSafeInteger(total(o)) &&
          o.discount <= linesSum(o) &&
          total(o) >= received(o) &&
          (!o.canceled || !o.payments.length),
        '訂單金額或取消狀態',
      );
    }
    for (const e of c.expenses)
      check(
        date(e.date) &&
          e.date >= c.start &&
          e.date <= c.end &&
          nonempty(e.name) &&
          nonempty(e.category) &&
          amount(e.amount) &&
          e.amount > 0 &&
          str(e.note),
        '支出',
      );
    orderDemand(c);
    const sum = summary(c);
    check(
      Object.values(sum).every((v) => v === null || Number.isSafeInteger(v)),
      '財務總額超出範圍',
    );
  }
  return s;
}

// Operational insights and intentionally isolated fictional sample data.
export function dailySales(c, days = 14) {
  const by = new Map();
  for (const o of activeOrders(c)) by.set(o.date, (by.get(o.date) || 0) + total(o));
  const last =
    [...by.keys()].sort().at(-1) ||
    (today() < c.start ? c.start : today() > c.end ? c.end : today());
  const end = new Date(last + 'T00:00:00Z'),
    out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(end);
    d.setUTCDate(d.getUTCDate() - i);
    const key = d.toISOString().slice(0, 10);
    if (key >= c.start && key <= c.end) out.push({ date: key, value: by.get(key) || 0 });
  }
  return out;
}
export function orderMatch(
  o,
  { query = '', payment = 'all', shipping = 'all', dateFrom = '', dateTo = '' } = {},
) {
  const q = query.trim().toLocaleLowerCase();
  return (
    [o.customerName, o.date, o.note, ...o.lines.map((l) => l.name), o.id]
      .join(' ')
      .toLocaleLowerCase()
      .includes(q) &&
    (payment === 'all' ||
      (payment === 'collect' ? !o.canceled && balance(o) > 0 : status(o) === payment)) &&
    (shipping === 'all' || (shipping === 'pending' ? needsHandover(o) : !o.canceled && deliveryStatus(o) === shipping)) &&
    (!dateFrom || o.date >= dateFrom) &&
    (!dateTo || o.date <= dateTo)
  );
}
export function tasks(c) {
  const orders = activeOrders(c);
  return {
    collect: orders.filter((o) => balance(o) > 0).length,
    ship: orders.filter(needsHandover).length,
  };
}
export function demoCycle() {
  const now = today(),
    end = new Date(now + 'T00:00:00Z'),
    start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 13);
  const c = newCycle('示範週期（非正式帳務）', start.toISOString().slice(0, 10), now);
  c.demo = true;
  c.products = template(c);
  c.products.forEach((p, i) => {
    p.stock = [48, 45, 42, 40, 35, 15, 20][i];
    p.prices['批發價'] = Math.round((p.prices['零售價'] * 0.82) / 100) * 100;
    p.prices['廠商價'] = Math.round((p.prices['零售價'] * 0.74) / 100) * 100;
  });
  c.customers = ['示範客戶 A', '示範商行 B', '示範客戶 C', '示範公司 D'].map((name, i) => ({
    id: uid(),
    name,
    phone: '',
    tier: i % 2 ? '批發價' : '零售價',
    note: '測試用虛構資料',
  }));
  const specs = [
    [0, 1, 2, 0],
    [1, 2, 3, 1],
    [2, 3, 1, 0],
    [3, 4, 2, 1],
    [4, 5, 3, 2],
    [0, 6, 1, 0],
    [1, 2, 4, 1],
    [3, 0, 2, 2],
  ];
  specs.forEach(([a, b, q, k], i) => {
    const customer = c.customers[i % 4],
      d = new Date(start);
    d.setUTCDate(d.getUTCDate() + i + 4);
    let lines = [a, b].map((j, h) => {
      const p = c.products[j];
      return {
        productId: p.id,
        name: p.name,
        unit: p.unit,
        qty: q + h,
        price: p.prices[customer.tier],
        cost: null,
      };
    });
    const o = {
      id: uid(),
      date: d.toISOString().slice(0, 10),
      customerId: customer.id,
      customerName: customer.name,
      tier: customer.tier,
      lines,
      discount: i % 3 ? 0 : 5000,
      shipping: i % 2 ? 6000 : 0,
      shippingCost: i % 2 ? 6000 : i % 4 === 0 ? 5000 : 0,
      payments: [],
      fulfillment: k === 0 ? '未出貨' : k === 1 ? '已出貨' : '已交付',
      note: '示範訂單',
      canceled: false,
    };
    const paid = k === 0 ? 0 : k === 1 ? Math.floor(total(o) / 2) : total(o);
    if (paid)
      o.payments.push({ id: uid(), date: o.date, amount: paid, method: '轉帳', note: '示範收款' });
    c.orders.push(o);
  });
  c.expenses.push(
    {
      id: uid(),
      date: now,
      name: '示範進貨款',
      category: '商品進貨',
      amount: 530000,
      note: '虛構資料',
    },
    {
      id: uid(),
      date: now,
      name: '示範廣告費',
      category: '行銷',
      amount: 18000,
      note: '虛構資料',
    },
  );
  return c;
}

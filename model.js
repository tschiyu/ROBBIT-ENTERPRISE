export const VERSION = '2.0.1',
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
    cost: null,
    pack: 0,
    prices: Object.fromEntries(c.tiers.map((t) => [t, t === '零售價' ? price * 100 : null])),
    image: img ? 'assets/' + img + '.webp' : '',
    stock: null,
    note: '',
  }));
}
export const cost = (p) => (p.cost == null ? null : p.cost + p.pack);
export const lineRevenue = (l) => l.qty * l.price;
export const linesSum = (o) => o.lines.reduce((a, l) => a + lineRevenue(l), 0);
export const total = (o) => linesSum(o) - o.discount + o.shipping;
export const received = (o) => o.payments.reduce((a, p) => a + p.amount, 0);
export const balance = (o) => total(o) - received(o);
export const status = (o) =>
  o.canceled ? '已取消' : balance(o) === 0 ? '已收清' : received(o) > 0 ? '部分收款' : '未收款';
export const activeOrders = (c) => c.orders.filter((o) => !o.canceled);
export const stock = (c, p) =>
  p.stock == null
    ? null
    : p.stock -
      activeOrders(c)
        .flatMap((o) => o.lines)
        .filter((l) => l.productId === p.id)
        .reduce((a, l) => a + l.qty, 0);
export function summary(c) {
  let orders = activeOrders(c),
    revenue = 0,
    knownCost = 0,
    unknown = 0,
    receipts = 0,
    shippingCost = 0,
    units = 0;
  for (const o of orders) {
    revenue += total(o);
    receipts += received(o);
    shippingCost += o.shippingCost;
    for (const l of o.lines) {
      units += l.qty;
      if (l.cost == null) unknown += l.qty;
      else knownCost += l.qty * l.cost;
    }
  }
  let expenses = c.expenses.reduce((a, e) => a + e.amount, 0);
  return {
    revenue,
    knownCost,
    unknown,
    receipts,
    receivable: revenue - receipts,
    shippingCost,
    expenses,
    units,
    orders: orders.length,
    gross: unknown ? null : revenue - knownCost - shippingCost,
    net: unknown ? null : revenue - knownCost - shippingCost - expenses,
  };
}
export function productReport(c) {
  let map = new Map();
  for (const o of activeOrders(c))
    for (const l of o.lines) {
      let r = map.get(l.productId) || { name: l.name, qty: 0, revenue: 0, knownCost: 0, unknown: 0 };
      r.name = l.name;
      r.qty += l.qty;
      r.revenue += lineRevenue(l);
      if (l.cost == null) r.unknown += l.qty;
      else r.knownCost += l.cost * l.qty;
      map.set(l.productId, r);
    }
  return [...map.values()].sort((a, b) => b.revenue - a.revenue);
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
          (t) => nonempty(t) && t.length <= 40 && !['__proto__', 'constructor', 'prototype'].includes(t),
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
        (p.cost === null || amount(p.cost + p.pack)) &&
          nonempty(p.name) &&
          str(p.unit) &&
          str(p.sku) &&
          nullable(p.cost) &&
          amount(p.pack) &&
          p.prices &&
          c.tiers.every((t) => Object.hasOwn(p.prices, t) && nullable(p.prices[t])) &&
          image(p.image) &&
          (p.stock === null || qty(p.stock)) &&
          str(p.note),
        '產品',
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
          ['未出貨', '已出貨', '已交付'].includes(o.fulfillment) &&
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
            nullable(l.cost) &&
            Number.isSafeInteger(l.qty * l.price) &&
            Number.isSafeInteger(l.qty * (l.cost || 0)),
          '訂單品項',
        );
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
        '費用',
      );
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
    [...by.keys()].sort().at(-1) || (today() < c.start ? c.start : today() > c.end ? c.end : today());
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
    (shipping === 'all' || (!o.canceled && o.fulfillment === shipping)) &&
    (!dateFrom || o.date >= dateFrom) &&
    (!dateTo || o.date <= dateTo)
  );
}
export function tasks(c) {
  const orders = activeOrders(c);
  return {
    collect: orders.filter((o) => balance(o) > 0).length,
    ship: orders.filter((o) => o.fulfillment === '未出貨').length,
    missing: c.products.filter((p) => cost(p) === null).length,
    low: c.products.filter((p) => stock(c, p) !== null && stock(c, p) <= 5).length,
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
    p.cost = [105, 125, 135, 95, 110, 340, 275][i] * 100;
    p.pack = 500;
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
        cost: cost(p),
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
      shippingCost: i % 2 ? 5500 : 0,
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
  c.expenses.push({
    id: uid(),
    date: now,
    name: '示範廣告費',
    category: '行銷',
    amount: 18000,
    note: '虛構資料',
  });
  return c;
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as M from '../model.js';
const raw = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const funcs = raw.slice(raw.indexOf('const $ ='), raw.indexOf("document.addEventListener('click'"));
function context() {
  return vm.createContext({
    M,
    document: { querySelector: () => ({}) },
    navigator: { onLine: true },
    console,
    structuredClone,
    Date,
    Intl,
    Map,
    Set,
  });
}
function evalPage(p, demo = true, closed = false) {
  const ctx = context();
  const code =
    funcs +
    `\nif(${demo}){const d=M.demoCycle();d.closed=${closed};state={schema:1,active:d.id,cycles:[d]}};page=${JSON.stringify(p)};({home,products,orders,customers,finance,cycles,settings}[page])()`;
  return vm.runInContext(code, ctx);
}
test('all seven populated page templates render without runtime errors', () => {
  for (const p of ['home', 'products', 'orders', 'customers', 'finance', 'cycles', 'settings']) {
    let html = evalPage(p);
    assert.ok(html.length > 700, p);
    assert.ok(!html.includes('[object Object]'), p);
  }
  assert.match(evalPage('home'), /每日銷售/);
  assert.match(evalPage('orders'), /shipping-filter/);
  assert.match(evalPage('products'), /商品排序/);
});
test('onboarding and empty settings/cycles render, archived order page hides new actions', () => {
  assert.match(evalPage('home', false), /體驗示範週期/);
  assert.match(evalPage('settings', false), /下載完整備份/);
  assert.match(evalPage('cycles', false), /尚未建立營運週期/);
  const html = evalPage('orders', true, true);
  assert.ok(!html.includes('data-act="order-new"'));
  assert.ok(!html.includes('data-act="payment-new"'));
  assert.ok(!html.includes('data-act="fulfillment"'));
});
test('all static data-act and btn action names have implementation', () => {
  const supported = new Set([...raw.matchAll(/case '([^']+)'/g)].map((x) => x[1]));
  supported.add('photo-clear');
  const html = ['home', 'products', 'orders', 'customers', 'finance', 'cycles', 'settings']
    .map((p) => evalPage(p))
    .join('');
  for (const match of html.matchAll(/data-act="([^"]+)"/g))
    assert.ok(supported.has(match[1]), match[1]);
});

test('overview, catalog, finance exclude unit cost, margin and missing-cost tasks', () => {
  const html = ['home', 'products', 'orders', 'finance'].map((p) => evalPage(p)).join('');
  assert.doesNotMatch(
    html,
    /待補成本|缺少成本|缺成本|成交成本|商品成本|單件總成本|毛利|單件價差|營業淨利|data-missing/,
  );
  for (const term of ['收支結餘', '總支出', '實收扣支出', '支出明細', '商品進貨', '查看訂單'])
    assert.ok(html.includes(term), term);
});

test('catalog offers full-width photo viewing including archived cycles', () => {
  const html=evalPage('products',true,true);
  assert.match(html,/class="photo has-image photo-auto"/);
  assert.match(html,/data-act="photo-view"/);
  assert.match(html,/aria-label="放大查看/);
  assert.doesNotMatch(html,/data-act="product-edit"/);
});

test('inventory dashboard and catalog replace the fixed-five warning',()=>{
  const home=evalPage('home'), products=evalPage('products');
  assert.match(home,/庫存追蹤/);
  assert.match(products,/在庫：/);
  assert.doesNotMatch(home+products,/低庫存|剩餘 ≤ 5|data-low/);
  assert.match(products,/需庫存管理/);
  assert.match(products,/維護庫存/);
});

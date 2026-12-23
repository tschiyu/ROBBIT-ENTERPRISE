import { config } from './config.js';
import { Cloud, proof } from './cloud.js';

const app = document.querySelector('#app');
const E = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const money = (v) =>
  new Intl.NumberFormat('zh-TW', {
    style: 'currency',
    currency: 'TWD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(v / 100);
const stamp = (s) => new Date(s).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false });
const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
const header = `<header class="viewer-top"><img src="./assets/logo.webp" alt=""><strong>ROBBIT</strong><span>客戶對帳</span>
<a href="./UserManual.pdf#page=13" target="_blank" rel="noopener noreferrer" class="help" aria-label="操作手冊">?</a></header>`;
let token = '',
  access = '',
  timer,
  idle,
  generation = 0,
  loading = false;
function start() {
  token = location.hash.slice(1);
  history.replaceState(null, '', location.pathname);
  if (!/^[a-f0-9]{64}$/.test(token)) {
    gate('請從店家提供的完整專屬連結重新開啟。', false);
    return;
  }
  gate('');
}
function gate(message, valid = true) {
  generation++;
  access = '';
  loading = false;
  clearTimeout(timer);
  clearTimeout(idle);
  app.innerHTML =
    header +
    `<main class="viewer gate">
    <div class="gate-brand"><img src="./assets/logo.webp" alt=""><div class="kicker">CUSTOMER STATEMENT</div></div>
    <h1>查詢我的訂單</h1>
    ${
      valid
        ? `<p>請輸入店家另行提供的 16 碼查閱碼。<br>可查看本期訂單、出貨狀態與還款紀錄。</p>
    <form id="unlock"><label>查閱碼<input name="code" type="password" maxlength="32" autocomplete="off"
    autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX" required></label>
    <button type="submit" class="primary">查看對帳單</button></form>`
        : ''
    }
    <p role="alert" class="red" id="viewer-error">${E(message)}</p>
    <p class="muted">僅供本人查閱。請勿轉傳連結與查閱碼。</p></main>`;
  const form = document.querySelector('#unlock');
  if (form)
    form.onsubmit = async (e) => {
      e.preventDefault();
      const b = form.querySelector('button');
      b.disabled = true;
      try {
        access = await proof(token, form.elements.code.value);
        form.reset();
        await load();
      } catch (e) {
        document.querySelector('#viewer-error').textContent = e.message;
      } finally {
        b.disabled = false;
      }
    };
}
function receipt(o) {
  const subtotal = sum(o.lines, (l) => l.price * l.qty),
    paid = sum(o.payments, (p) => p.amount);
  return {
    ...o,
    subtotal,
    paid,
    total: subtotal + o.shipping - o.discount,
    due: subtotal + o.shipping - o.discount - paid,
  };
}
function line(label, value, cls = '') {
  return `<div class="rowline ${cls}"><span>${label}</span><strong>${value}</strong></div>`;
}
function handover(o) {
  const rows=Array.isArray(o.deliveryProgress)?o.deliveryProgress:o.lines.map(l=>({
    name:l.name,unit:l.unit,ordered:l.qty,delivered:o.fulfillment==='已交付'?l.qty:0
  }));
  const ordered=sum(rows,r=>r.ordered), delivered=sum(rows,r=>r.delivered);
  const batches=Array.isArray(o.deliveries)?o.deliveries:[];
  return `<section class="delivery-section"><h3>分批取貨／交付</h3>
    <div class="delivery-totals"><div><span>訂購數量</span><strong>${ordered}</strong></div><div><span>已交付</span><strong>${delivered}</strong></div><div><span>未交付</span><strong>${ordered-delivered}</strong></div></div>
    <progress class="delivery-progress" value="${delivered}" max="${ordered}" aria-label="交付進度"></progress>
    ${rows.map(r=>line(E(r.name)+' '+E(r.unit),E(r.delivered)+' / '+E(r.ordered)+'　未交付 '+E(r.ordered-r.delivered))).join('')}
    <h4>歷次交付紀錄</h4>
    ${batches.map(b=>line(E(b.date),b.items.map(i=>E(i.name)+' '+E(i.unit)+' × '+E(i.qty)).join('、'))).join('')||'<p class="muted">尚無分批交付日期紀錄。</p>'}
    </section>`;
}
function order(o) {
  return `<article class="panel receipt"><div class="panel-top"><div><h2>#${E(o.number)}</h2>
      <span class="muted">${E(o.date)}　·　${E(o.fulfillment)}</span></div>
      <span class="tag ${o.due ? 'warn' : ''}">${o.due ? (o.paid ? '部分已付' : '尚未付款') : '已付清'}</span></div>
    ${o.lines.map((l) => line(`${E(l.name)} ${E(l.unit)}<small>${money(l.price)} × ${E(l.qty)}</small>`, money(l.price * l.qty))).join('')}
    ${line('折扣 / 運費', (o.discount ? '−' : '') + money(o.discount) + ' / ' + (o.shipping ? '+' : '') + money(o.shipping))}
    ${line('訂單合計', money(o.total), 'strong-line')}
    ${handover(o)}<h3>還款紀錄</h3>
    ${o.payments.map((p) => line(E(p.date) + '　' + E(p.method), money(p.amount), 'green')).join('') || '<p class="muted">尚無還款紀錄</p>'}
    <div class="totals"><span>已付 ${money(o.paid)}</span><span class="${o.due ? 'red' : 'green'}">未付 ${money(o.due)}</span></div></article>`;
}
function display(data) {
  const list = data.orders.map(receipt);
  app.innerHTML =
    header +
    `<main class="viewer">
    <div class="head"><div><h1>${E(data.name)} 的對帳單</h1>
    <p>${E(data.start)} ～ ${E(data.end)}　·　僅供檢視</p></div>
    <div class="actions"><button id="refresh" class="small">重新整理</button><button id="lock" class="small">鎖定</button></div></div>
    <div class="viewer-total"><div>尚需支付<strong>${money(sum(list, (x) => x.due))}</strong></div>
    <div><span>訂單合計　${money(sum(list, (x) => x.total))}</span><span>已付金額　${money(sum(list, (x) => x.paid))}</span></div></div>
    <div class="panel-top"><h2>我的訂單 <small>${list.length} 筆</small></h2><span class="muted">更新於 ${E(stamp(data.checkedAt))}</span></div>
    ${list.map(order).join('') || '<section class="panel">本期尚無有效訂單。</section>'}
    <p class="muted">金額以新臺幣計，已取消的訂單不列入。款項如有疑問，請向店家提供訂單編號。<br>
    查閱期限至 ${E(stamp(data.expiresAt))}（臺灣時間）。本頁無付款功能。</p></main>`;
  document.querySelector('#refresh').onclick = () => load();
  document.querySelector('#lock').onclick = () => gate('已鎖定，請重新輸入查閱碼。');
}
function activity() {
  clearTimeout(idle);
  if (access) idle = setTimeout(() => gate('閒置已逾 10 分鐘，請重新輸入。'), 600000);
}
async function load(automatic = false) {
  if (!access || loading) return;
  const gen = generation;
  loading = true;
  clearTimeout(timer);
  try {
    if (!config) throw Error();
    const data = await new Cloud(config.url, config.key).statement(access);
    if (gen !== generation) return;
    if (!data) {
      gate('查閱碼不符或連結已失效。請聯絡店家確認。');
      return;
    }
    const ttl = Date.parse(data.expiresAt) - Date.parse(data.checkedAt);
    if (!(ttl > 0)) {
      gate('連結已到期。');
      return;
    }
    const y = automatic ? window.scrollY : 0;
    display(data);
    window.scrollTo(0, y);
    if (!automatic) activity();
    timer = setTimeout(() => load(true), Math.min(ttl, 60000));
  } catch {
    if (gen === generation) gate('暫時無法查詢，請確認網路或聯絡店家。');
  } finally {
    if (gen === generation) loading = false;
  }
}
for (const event of ['pointerdown', 'keydown', 'touchstart', 'scroll'])
  document.addEventListener(event, activity, { passive: true });
window.addEventListener('offline', () => gate('目前離線，請連網後重新查詢。', !!token));
window.addEventListener('pagehide', () => gate('', !!token));
window.addEventListener('hashchange', start);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && access) load(true);
});
start();

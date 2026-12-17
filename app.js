import * as M from './model.js';
import * as S from './storage.js';
import { Cloud, credentials, proof } from './cloud.js';
import { config } from './config.js';
const $ = (s) => document.querySelector(s),
  app = $('#app'),
  dialog = $('#dialog');
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const E = esc,
  F = M.fmt,
  D = M.decimal,
  opt = (v, label = v, selected = false) =>
    `<option value="${E(v)}" ${selected ? 'selected' : ''}>${E(label)}</option>`;
const btn = (label, act, id = '', cl = '') =>
  `<button type="button" class="${cl}" data-act="${act}" data-id="${E(id)}">${label}</button>`;
const textInput = (name, value = '', type = 'text', extra = '') =>
  `<input name="${name}" type="${type}" value="${E(value)}" ${extra}>`;
const money = (name, val, optional = false) =>
  textInput(
    name,
    D(val),
    'number',
    `min="0" step="0.01" max="1000000000" ${optional ? '' : 'required'}`,
  );
const field = (label, content, cl = '') => `<label class="${cl}">${label}${content}</label>`;
const area = (name, value = '') =>
  `<textarea name="${name}" rows="3" maxlength="2000">${E(value)}</textarea>`;
const select = (name, items, selected) =>
  `<select name="${name}">${items.map((x) => opt(x, x, x === selected)).join('')}</select>`;
const badge = (label, cl = '') => `<span class="tag ${cl}">${E(label)}</span>`;
const stat = (o) =>
  badge(
    M.status(o),
    o.canceled ? 'neutral' : M.balance(o) === 0 ? '' : M.received(o) > 0 ? 'warn' : 'bad',
  );
const empty = (title, desc = '', extra = '') =>
  `<div class="empty"><strong>${title}</strong>${desc}${extra ? '<div style="margin-top:12px">' + extra + '</div>' : ''}</div>`;
const table = (headers, rows, cls = '') =>
  `<div class="tablewrap ${cls}"><table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
const td = (x, cl = '', label = '') => `<td class="${cl}" data-label="${E(label)}">${x}</td>`,
  tr = (...x) => '<tr>' + x.join('') + '</tr>';
let state = M.empty(),
  meta = { revision: 0, updatedAt: null },
  page = 'home',
  cloud = null,
  cloudRows = [],
  cloudUser = '',
  busy = false,
  promptInstall = null,
  activeModal = 0,
  toastTimer,
  orderFilter = 'all',
  shippingFilter = 'all',
  dateFrom = '',
  dateTo = '',
  productFilter = 'all',
  productSort = 'name',
  query = '';
const pages = [
  ['home', 'home', '總覽'],
  ['products', 'box', '商品'],
  ['orders', 'cart', '訂單'],
  ['customers', 'users', '客戶'],
  ['finance', 'chart', '財務'],
  ['cycles', 'calendar', '週期'],
  ['settings', 'settings', '備份'],
];
const glyphs = {
  home: '<path d="M3 10.5 12 3l9 7.5V21h-6v-7H9v7H3z"/>',
  box: '<path d="m12 3 9 5-9 5-9-5 9-5ZM3 8v9l9 5 9-5V8M12 13v9"/>',
  cart: '<path d="M3 4h2l2 12h11l3-8H6M9 21h.01M18 21h.01"/><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>',
  users:
    '<path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-3-4"/><circle cx="9.5" cy="7" r="4"/><path d="M17 3a4 4 0 0 1 0 8"/>',
  chart: '<path d="M4 4v16h17M8 16v-5m5 5V6m5 10V9"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  settings:
    '<path d="M4 7h16M4 17h16M8 4v6M16 14v6"/><circle cx="8" cy="7" r="2" fill="currentColor"/><circle cx="16" cy="17" r="2" fill="currentColor"/>',
  more: '<circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  wallet: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M16 10h5v4h-5z"/>',
  truck:
    '<path d="M3 5h12v13H3zM15 9h4l3 4v5h-7"/><circle cx="7" cy="19" r="2"/><circle cx="18" cy="19" r="2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M12 3 2 21h20L12 3zM12 9v5m0 3h.01"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
};
const icon = (n) =>
  `<svg class="glyph" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyphs[n] || glyphs.box}</svg>`;
const c = () => state.cycles.find((x) => x.id === state.active);
const find = (arr, id) => arr.find((x) => x.id === id);
const help = `<a class="help" aria-label="操作手冊" title="開啟操作手冊 PDF" target="_blank" rel="noopener noreferrer" href="./UserManual.pdf">?</a>`;
let links = [],
  idleTimer,
  legacyAvailable = false;
const stamp = (s) => new Date(s).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false });
const linkFor = (cycleId, customerId) =>
  links.find(
    (r) => r.cycleId === cycleId && r.customerId === customerId && Date.parse(r.expiresAt) > Date.now(),
  );
function userActivity() {
  clearTimeout(idleTimer);
  if (cloud) idleTimer = setTimeout(() => signOut('閒置已逾 30 分鐘，請重新登入。'), 30 * 60000);
}
function signOut(message = '已登出。') {
  const old = cloud;
  cloud = null;
  cloudUser = '';
  cloudRows = [];
  links = [];
  legacyAvailable = false;
  if (old) {
    old.onExpired = null;
    old.logout();
  }
  clearTimeout(idleTimer);
  clearTimeout(toastTimer);
  $('#toast').style.display = 'none';
  activeModal++;
  dialog.close();
  dialog.replaceChildren();
  state = M.empty();
  meta = { revision: 0, updatedAt: null };
  page = 'home';
  query = '';
  orderFilter = shippingFilter = productFilter = 'all';
  dateFrom = dateTo = '';
  loginScreen(message);
}
function loginScreen(message = '') {
  app.innerHTML = `<div class="auth-top"><strong>ROBBIT <span>ENTERPRISE</span></strong>${help}</div>
  <main class="login-layout"><section class="login-art">
  <div class="kicker">ROBBIT　/　ENTERPRISE</div><img src="assets/logo.webp" alt="ROBBIT">
  <h2>從接單到收款</h2><p>管理預購、商品與客戶帳款</p></section>
  <section class="login-body"><div class="kicker">OWNER ACCESS　 /　 V${M.VERSION}</div>
  <h1>管理者登入</h1><p>使用指定的管理者帳號開啟雲端帳本。</p>
  ${
    config
      ? `<form id="login-form">
  ${field('電子郵件', textInput('email', '', 'email', 'autocomplete="username" required placeholder="name@example.com"'))}
  ${field('密碼', textInput('password', '', 'password', 'autocomplete="current-password" required placeholder="輸入密碼"'))}
  <button class="primary" type="submit">登入管理後台 ${icon('arrow')}</button></form>`
      : ''
  }
  <div role="alert" id="login-info">${E(config ? message : '本站尚未完成雲端部署。請依操作手冊設定 GitHub Actions。')}</div>
  <p class="login-hint">客戶查帳請使用店家提供的專屬連結與查閱碼。</p></section></main>`;
  const form = $('#login-form');
  if (form)
    form.onsubmit = async (e) => {
      e.preventDefault();
      const submit = form.querySelector('button');
      if (submit.disabled) return;
      submit.disabled = true;
      $('#login-info').textContent = '正在驗證帳號…';
      let cl;
      try {
        cl = new Cloud(config.url, config.key);
        const book = await cl.login(form.elements.email.value.trim(), form.elements.password.value);
        const rows = await cl.list();
        if (!form.isConnected) {
          cl.logout();
          return;
        }
        M.validate(book.state);
        try {
          legacyAvailable = (await S.load()).state.cycles.some((w) => !w.demo);
        } catch {}
        if (!form.isConnected) {
          cl.logout();
          return;
        }
        cloud = cl;
        cloud.onExpired = () => signOut('登入已失效，請重新登入。');
        cloudUser = cl.session.email;
        cloudRows = rows;
        links = book.links;
        state = book.state;
        meta = book.meta;
        if (!state.active && state.cycles.length) state.active = state.cycles[0].id;
        userActivity();
        go('home');
      } catch (e) {
        cl?.logout();
        if (form.isConnected) {
          form.elements.password.value = '';
          $('#login-info').textContent = e.message;
          submit.disabled = false;
        }
      }
    };
}
function formal(s) {
  const cycles = s.cycles.filter((q) => !q.demo);
  return {
    schema: M.SCHEMA,
    cycles,
    active: cycles.some((q) => q.id === s.active) ? s.active : cycles[0]?.id || null,
  };
}
async function store(next, restore = false) {
  M.validate(next);
  if (!cloud) {
    if (config) throw Error('請重新登入管理者帳號');
    meta = await (restore ? S.restore : S.save)(next, meta.revision);
  } else {
    const account = cloud;
    const data = formal(next);
    if (restore || JSON.stringify(data.cycles) !== JSON.stringify(formal(state).cycles)) {
      const result = await account.save(data, meta.revision, restore);
      if (cloud !== account) throw Error('請重新登入');
      const { links: current, ...newMeta } = result;
      links = current;
      meta = newMeta;
    }
  }
  state = next;
}
async function refreshBook() {
  if (busy) throw Error('正在儲存，請稍候');
  busy = true;
  try {
    const cl = cloud,
      active = state.active;
    const [fresh, rows] = await Promise.all([cl.rpc('rb_open'), cl.list()]);
    if (cl !== cloud) return;
    const data = M.validate(fresh.state);
    data.cycles.push(...state.cycles.filter((x) => x.demo && !data.cycles.some((z) => z.id === x.id)));
    if (data.cycles.some((x) => x.id === active)) data.active = active;
    if (!data.active) data.active = data.cycles[0]?.id || null;
    state = data;
    links = fresh.links;
    meta = fresh.meta;
    cloudRows = rows;
    if (dialog.open) dialog.close();
    render();
    notify('已重新讀取雲端帳本');
  } finally {
    busy = false;
  }
}
function authorizationPanel() {
  const rows = links.filter((l) => Date.parse(l.expiresAt) > Date.now());
  return `<section class="panel"><div class="panel-top"><h2>有效分享 · 全部週期</h2>${badge(rows.length + ' 份')}</div>
  ${
    rows
      .map((l) => {
        const cy = find(state.cycles, l.cycleId),
          u = cy && find(cy.customers, l.customerId);
        return `<div class="rowline"><div><strong>${E(u?.name)} · ${E(cy?.name)}</strong>
    <div class="muted">${E(u?.phone || '')}　${E(stamp(l.expiresAt))} 到期</div></div>
    ${btn('撤銷', 'link-revoke', l.id, 'small danger')}</div>`;
      })
      .join('') || '<p class="muted">目前沒有有效分享。請到「客戶」選擇一位客戶，再按「分享」。</p>'
  }</section>`;
}
function shareWindow(id) {
  const x = requireCycle(),
    u = find(x.customers, id),
    existing = linkFor(x.id, id);
  if (!cloud || x.demo || !u) throw Error('請於正式雲端週期建立分享。');
  const orders = M.activeOrders(x).filter((o) => o.customerId === id);
  const due = orders.reduce((a, o) => a + M.balance(o), 0);
  const form = modal(
    '分享客戶對帳單',
    `<div class="share-scope"><strong>${E(u.name)}</strong>
    <span>${E(u.phone || '未填聯絡方式')}　·　客戶識別 ${E(u.id.slice(0, 8))}</span>
    <div>${E(x.name)}　/　${orders.length} 筆有效訂單　/　待收 ${F(due)}</div></div>
    ${existing ? `<div class="notice">有效期限至 ${E(stamp(existing.expiresAt))}。重發會立即停用舊連結。</div>` : ''}
    <p>請核對下列訂單與收件人。這位客戶也能查閱本週期後續新增的訂單與還款。</p>
    <div class="scope-list">${orders.map((o) => `<div class="rowline"><span>#${E(o.id.slice(0, 8).toUpperCase())} · ${E(o.date)}</span><strong>${F(M.total(o))}</strong></div>`).join('') || '目前沒有有效訂單'}</div>
    ${field('查閱期限', `<select name="days">${[1, 7, 30, 90].map((n) => opt(n, n + ' 天', n === 7)).join('')}</select>`)}
    <p class="muted">僅顯示本人訂單、成交單價、折扣、運費、出貨狀態及還款。成本、其他客戶、電話、定價類別與內部備註均不提供。</p>`,
    orders.length
      ? async (fd) => {
          const { token, code } = credentials();
          const key = await proof(token, code),
            cl = cloud;
          const updated = await cl.issue(x.id, id, key, Number(fd.get('days')), meta.revision);
          if (cloud !== cl) return;
          links = updated;
          render();
          const url = new URL('./customer.html', location.href);
          url.hash = token;
          const expiry = links.find((r) => r.cycleId === x.id && r.customerId === id)?.expiresAt;
          modal(
            '對帳單已建立',
            `<div class="notice good">${E(u.name)}　·　有效至 ${E(stamp(expiry))}</div>
      <p>請分開傳送連結與查閱碼，並核對收件人。關閉後無法取回原碼，可重新發行。</p>
      ${field('1　專屬連結', `<div class="copy-row"><input id="share-url" readonly value="${E(url.href)}">${btn('複製連結', 'copy-field', 'share-url')}</div>`)}
      ${field('2　查閱碼（請透過其他管道提供）', `<div class="copy-row"><input id="share-code" readonly value="${code}">${btn('複製查閱碼', 'copy-field', 'share-code')}</div>`)}
      <p id="copy-status" role="status" class="green"></p><p class="muted">同時取得兩者的人都可以查看。寄錯時請立即撤銷。</p>`,
            null,
          );
        }
      : null,
    existing ? '重新發行' : '建立分享',
    existing ? btn('撤銷分享', 'link-revoke', existing.id, 'danger') : '',
  );
  if (!orders.length) form.querySelector('select').disabled = true;
}
async function copyField(id) {
  const el = document.getElementById(id);
  el.select();
  try {
    await navigator.clipboard.writeText(el.value);
    $('#copy-status').textContent = id === 'share-code' ? '已複製查閱碼' : '已複製專屬連結';
  } catch {
    if ($('#copy-status')) $('#copy-status').textContent = '請長按或按 Ctrl+C 複製已選取文字。';
  }
}
function accountSettings() {
  return (
    heading(
      '雲端帳本與備份',
      '管理登入、客戶授權及資料還原',
      btn('登出', 'cloud-logout', '', 'danger'),
    ) +
    `<section class="panel"><div class="panel-top"><h2>${E(cloudUser)}</h2>${badge('管理者')}</div>
    <p class="muted">帳本版本 ${meta.revision}　·　${E(stamp(meta.updatedAt))}　·　正式週期儲存成功後，客戶即可重新整理查閱。</p>
    <div class="actions">${btn('下載完整備份', 'backup', '', 'primary')}${btn('選擇 JSON 還原', 'restore')}${legacyAvailable ? btn('下載此裝置舊資料', 'legacy') : ''}</div>
    <input type="file" id="restore-input" accept=".json,application/json" hidden>
    <p class="muted">雲端與下載備份均排除示範週期。還原將替換全部正式週期、建立還原前快照並撤銷全部分享。</p></section>
    ${authorizationPanel()}
    <section class="panel"><div class="panel-top"><h2>雲端快照</h2>${btn('建立雲端備份', 'cloud-backup', '', 'primary')}</div>
    <p class="muted">顯示最近 100 筆，含此帳號先前的備份。快照可還原至雲端帳本。</p>
    ${cloudRows.map((r) => `<div class="rowline"><div><strong>${E(r.label)}</strong><div class="muted">${E(stamp(r.created_at))}</div></div>${btn('還原', 'cloud-restore', r.id, 'small')}</div>`).join('') || empty('尚無雲端快照')}</section>` +
    appSettings()
  );
}
function appSettings() {
  return `<section class="panel"><h2>安裝與更新</h2><div class="actions">${btn('安裝 App', 'install')}${btn('檢查 App 更新', 'update')}${badge('V' + M.VERSION, 'neutral')}</div></section>`;
}

function notify(msg) {
  $('#toast').textContent = msg;
  $('#toast').style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('#toast').style.display = 'none'), 4500);
}
function err(e) {
  let msg = dialog.open && dialog.querySelector('.form-error');
  if (msg) {
    msg.hidden = false;
    msg.textContent = e.message || String(e);
    msg.scrollIntoView({ block: 'nearest' });
  } else notify(e.message || String(e));
}
function requireCycle() {
  if (!c()) throw Error('請先建立週期');
  return c();
}
function writable() {
  let x = requireCycle();
  if (x.closed) throw Error('此週期已封存，請先於週期管理重新開啟');
  return x;
}
function freshDate(x = c()) {
  let d = M.today();
  return d < x.start ? x.start : d > x.end ? x.end : d;
}
async function commit(fn, close = true) {
  if (busy) throw Error('正在儲存，請稍候');
  busy = true;
  try {
    let next = structuredClone(state),
      sc = next.cycles.find((x) => x.id === next.active);
    fn(next, sc);
    await store(next);
    if (close && dialog.open) dialog.close();
    render();
    notify(cloud ? (c()?.demo ? '示範變更僅保留在本頁' : '已儲存至雲端') : '已儲存至本機');
  } finally {
    busy = false;
  }
}
function go(p) {
  if (dialog.open) dialog.close();
  page = p;
  query = '';
  orderFilter = 'all';
  shippingFilter = 'all';
  dateFrom = '';
  dateTo = '';
  productFilter = 'all';
  render();
  window.scrollTo(0, 0);
}
async function setActive(id) {
  if (cloud) {
    if (busy) throw Error('正在儲存');
    state.active = id || null;
    render();
  } else
    await commit((s) => {
      s.active = id || null;
    }, false);
}
function nav(mobile = false) {
  const selected = mobile
    ? pages.filter(([id]) => ['home', 'products', 'orders', 'finance'].includes(id))
    : pages;
  return (
    selected
      .map(
        ([id, g, name]) =>
          `<button type="button" data-act="nav" data-id="${id}" class="${page === id ? 'active' : ''}" ${page === id ? 'aria-current="page"' : ''}><span class="nav-icon">${icon(g)}</span><span>${name}</span></button>`,
      )
      .join('') +
    (mobile
      ? `<button type="button" data-act="more" class="${['customers', 'cycles', 'settings'].includes(page) ? 'active' : ''}"><span class="nav-icon">${icon('more')}</span><span>更多</span></button>`
      : '')
  );
}
function heading(title, desc, actions = '') {
  return `<div class="head"><div><h1>${title}</h1><p>${desc}</p></div><div class="actions">${actions}</div></div>`;
}
function metric(label, value, sub = '', cl = '', g = '') {
  return `<div class="metric"><div class="label">${label}${g ? icon(g) : ''}</div><div class="value ${cl}">${value}</div><div class="sub">${sub || '&nbsp;'}</div></div>`;
}
function cycleBadge(x) {
  return x.demo
    ? badge('DEMO · 示範', 'warn')
    : x.closed
      ? badge('已封存', 'neutral')
      : M.today() < x.start
        ? badge('尚未開始', 'warn')
        : M.today() > x.end
          ? badge('已過日期', 'warn')
          : badge('進行中');
}
function render() {
  if (!cloud && (config || !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname))) return;
  let x = c();
  app.innerHTML = `<div class="app-shell"><aside class="sidebar"><div class="brand"><img src="assets/logo.webp" alt="ROBBIT Logo"><div><strong>ROBBIT<br>ENTERPRISE</strong><small>${cloud ? '管理者' : '本機版'}</small></div></div><nav class="nav">${nav()}</nav><div class="side-foot"><div class="local-status"><i></i> ${cloud ? '雲端帳本 · ' + meta.revision : '本機資料庫'}</div><div>V${M.VERSION} · ${navigator.onLine ? '連線中' : '離線模式'}</div>${cloud ? btn('登出', 'cloud-logout', '', 'small ghost') : btn('檢查更新', 'update', '', 'small ghost')}</div></aside><main class="main"><div class="mobile-brand"><img src="assets/logo.webp" alt=""><strong>ROBBIT ENTERPRISE</strong><span class="local-status"><i></i>${navigator.onLine ? (cloud ? '雲端' : '本機') : '離線'}</span>${help}</div><header class="top"><div class="cycle-control"><span class="eyebrow">目前營運週期</span><select id="cycle-picker" aria-label="切換週期">${state.cycles.length ? '' : opt('', '尚未建立週期', true)}${state.cycles.map((q) => opt(q.id, (q.demo ? '[示範] ' : '') + q.name + (q.closed ? '（封存）' : ''), q.id === state.active)).join('')}</select></div><div class="top-actions">${x ? cycleBadge(x) : ''}${btn('+ 週期', 'cycle-new', '', 'small')}${cloud ? btn('重新整理', 'refresh', '', 'small refresh-top') : ''}${btn(icon('settings') + '<span class="sr-only">備份設定</span>', 'nav', 'settings', 'icon-btn')}${help}</div></header>${x?.demo ? `<div class="demo-banner"><span><strong>示範模式</strong> · 以下皆為虛構測試資料，與正式週期分開。</span>${btn('移除示範', 'demo-delete', x.id, 'small')}</div>` : ''}${cloud && !navigator.onLine ? '<div class="notice">目前離線，無法寫入雲端。連線後請重新整理。</div>' : ''}<div id="content"></div></main><nav class="mobile-nav" aria-label="主選單">${nav(true)}</nav></div>`;
  $('#cycle-picker').onchange = (e) =>
    setActive(e.target.value)
      .then(() => {
        query = '';
        orderFilter = shippingFilter = 'all';
        dateFrom = dateTo = '';
        productFilter = 'all';
        render();
      })
      .catch(err);
  let content = $('#content');
  if (!x && ['products', 'orders', 'customers', 'finance'].includes(page)) {
    content.innerHTML =
      heading('先建立營運週期', '每個週期獨立管理商品、訂單與報表') +
      `<div class="panel">${empty('尚未建立週期', '建立活動名稱與起訖日期後即可開始使用。', btn('建立週期', 'cycle-new', '', 'primary'))}</div>`;
    return;
  }
  content.innerHTML = { home, products, orders, customers, finance, cycles, settings }[page]();
  let input = $('#restore-input');
  if (input)
    input.onchange = async () => {
      try {
        let f = input.files[0];
        if (!f) return;
        if (f.size > 100 * 1024 * 1024) throw Error('備份檔超過 100 MB');
        await restoreData(JSON.parse(await f.text()), f.name);
      } catch (e) {
        err(e);
      } finally {
        input.value = '';
      }
    };
  let sf = $('#search');
  if (sf) {
    sf.value = query;
    sf.addEventListener('input', () => {
      query = sf.value;
      filterRows();
    });
  }
  let of = $('#order-filter');
  if (of) {
    of.value = orderFilter;
    of.onchange = () => {
      orderFilter = of.value;
      filterRows();
    };
  }
  let sh = $('#shipping-filter');
  if (sh) {
    sh.value = shippingFilter;
    sh.onchange = () => {
      shippingFilter = sh.value;
      filterRows();
    };
  }
  for (let [id, key] of [
    ['from-date', 'from'],
    ['to-date', 'to'],
  ]) {
    let el = $('#' + id);
    if (el) {
      el.value = key === 'from' ? dateFrom : dateTo;
      el.onchange = () => {
        if (key === 'from') dateFrom = el.value;
        else dateTo = el.value;
        filterRows();
      };
    }
  }
  let pf = $('#product-filter');
  if (pf) {
    pf.value = productFilter;
    pf.onchange = () => {
      productFilter = pf.value;
      filterRows();
    };
  }
  let ps = $('#product-sort');
  if (ps) {
    ps.value = productSort;
    ps.onchange = () => {
      productSort = ps.value;
      render();
    };
  }
  filterRows();
}
function filterRows() {
  let q = query.trim().toLocaleLowerCase(),
    count = 0;
  document.querySelectorAll('#content [data-search]').forEach((el) => {
    let fits = el.dataset.search.toLocaleLowerCase().includes(q);
    if (page === 'orders') {
      let o = find(c()?.orders || [], el.dataset.orderId);
      if (o)
        fits = M.orderMatch(o, {
          query,
          payment: orderFilter,
          shipping: shippingFilter,
          dateFrom,
          dateTo,
        });
    }
    if (page === 'products' && productFilter !== 'all')
      fits =
        fits &&
        (productFilter === 'missing' ? el.dataset.missing === 'true' : el.dataset.low === 'true');
    el.hidden = !fits;
    if (fits) count++;
  });
  let n = $('#result-count');
  if (n) n.textContent = count + ' 筆結果';
  let z = $('#filter-empty');
  if (z) z.hidden = count !== 0;
}
function actionTile(label, count, desc, g, act, id, cl = '') {
  return `<button class="task-tile ${cl}" type="button" data-act="${act}" data-id="${id}"><span class="task-icon">${icon(g)}</span><span class="task-copy"><strong>${label}</strong><small>${desc}</small></span><span class="task-count">${count}</span></button>`;
}
function salesTrend(x) {
  let rows = M.dailySales(x),
    max = Math.max(1, ...rows.map((r) => r.value));
  return `<section class="panel chart-panel"><div class="panel-top"><div><h2>每日銷售</h2><p class="muted">${rows.length ? '最近銷售日至多 14 天' : '尚無資料'} · 訂單營收</p></div>${badge('NT$')}</div>${rows.length ? `<div class="sales-chart" role="img" aria-label="${E(rows.map((r) => r.date + ' ' + F(r.value)).join('；'))}">${rows.map((r, i) => `<div class="chart-col" title="${E(r.date + ' ' + F(r.value))}"><div class="chart-track"><span class="chart-bar ${r.value ? 'has-sales' : ''}" style="height:${r.value ? Math.max(4, (r.value / max) * 100) : 2}%"></span></div><small>${i % 3 === 0 || i === rows.length - 1 ? E(r.date.slice(5).replace('-', '/')) : '&nbsp;'}</small></div>`).join('')}</div><div class="chart-foot"><span>區間銷售額</span><strong>${F(rows.reduce((t, r) => t + r.value, 0))}</strong></div>` : empty('尚無銷售紀錄')}</section>`;
}
function home() {
  let x = c();
  if (!x)
    return (
      heading('營運總覽', '建立週期，即可開始營運管理') +
      `<section class="hero onboarding"><div><span class="eyebrow">ROBBIT ENTERPRISE</span><h2>開始你的第一個銷售活動</h2><p>建立週期、商品與價格，接著登記訂單及收款。</p><div class="actions">${btn(icon('plus') + ' 建立第一個週期', 'cycle-new', '', 'primary')}${btn('體驗示範週期', 'demo-new', '', 'outline')}</div></div><img src="assets/logo.webp" alt="ROBBIT 品牌 Logo"></section><div class="grid2"><section class="panel"><h2>第一次使用</h2><ol class="setup-list"><li>建立營運週期及期間</li><li>載入參考商品或自行建立商品</li><li>輸入成本、價格、庫存與客戶</li><li>建立訂單並登記收款</li></ol></section><section class="panel"><h2>資料備份</h2><p class="muted">${cloud ? '可還原原有 JSON 或雲端快照。此操作會取代全部正式週期。' : '本機自動儲存，請定期下載 JSON。正式雲端版可分享對帳單。'}</p>${btn('前往備份管理', 'nav', 'settings')} ${cloud && legacyAvailable ? btn('下載此裝置舊資料', 'legacy') : ''}</section></div>`
    );
  let s = M.summary(x),
    r = M.productReport(x),
    u = M.customerReport(x).filter((t) => t.unpaid > 0),
    ratio = s.revenue ? Math.min(100, (s.receipts / s.revenue) * 100) : 0,
    t = M.tasks(x);
  return (
    heading(
      '營運總覽',
      E(x.start) + ' ～ ' + E(x.end) + '　·　' + s.orders + ' 筆訂單　·　' + s.units + ' 件商品',
      btn('客戶對帳', 'nav', 'customers') +
        (x.closed ? '' : btn(icon('plus') + ' 新增訂單', 'order-new', '', 'primary')),
    ) +
    `<div class="hero summary-strip"><div><span>${E(x.name)}</span><strong>${x.closed ? '週期已封存' : t.collect === 0 && t.ship === 0 ? '目前沒有待收款或待出貨訂單' : '待收款 ' + t.collect + ' 筆，待出貨 ' + t.ship + ' 筆'}</strong></div><div class="actions">${btn('查看全部訂單 ' + icon('arrow'), 'nav', 'orders', 'hero-btn')}${x.closed ? '' : btn('建立商品', 'product-new', '', 'hero-secondary')}</div></div>` +
    `<div class="metrics">${metric('銷售營收', F(s.revenue), '含運費、扣除折扣', '', 'chart')}${metric('已收款', F(s.receipts), '實收款項', 'green', 'wallet')}${metric('應收帳款', F(s.receivable), u.length + ' 位客戶待收', 'red', 'clock')}${metric('估計營業淨利', s.net == null ? '待補成本' : F(s.net), s.unknown ? s.unknown + ' 件缺少成本' : '扣除成本與費用', s.net !== null && s.net < 0 ? 'red' : 'green', 'chart')}</div>` +
    `<section class="panel task-panel"><div class="panel-top"><h2>營運待辦</h2></div><div class="task-grid">${actionTile('待收款', t.collect, '未收／部分收款', 'wallet', 'task-orders', 'collect', 'warm')}${actionTile('待出貨', t.ship, '尚未出貨訂單', 'truck', 'task-orders', 'ship')}${actionTile('待補成本', t.missing, '商品成本未設定', 'alert', 'task-products', 'missing', 'warm')}${actionTile('低庫存', t.low, '剩餘 ≤ 5 件', 'box', 'task-products', 'low')}</div></section>` +
    `<div class="grid2">${salesTrend(x)}<section class="panel"><div class="panel-top"><div><h2>收款進度</h2><p class="muted">有效訂單的累計收款</p></div>${badge(Math.round(ratio) + '%')}</div><div class="receipt-value">${F(s.receipts)} <span>/ ${F(s.revenue)}</span></div><div class="bar big"><span style="width:${ratio}%"></span></div>${
      u.length
        ? u
            .slice(0, 4)
            .map(
              (t) =>
                `<div class="rowline"><div><strong>${E(t.name)}</strong><div class="muted">${t.orders} 筆訂單</div></div><div class="actions"><strong class="red">${F(t.unpaid)}</strong>${btn('帳款', 'customer-detail', t.id, 'small')}</div></div>`,
            )
            .join('')
        : empty('目前沒有待收款')
    }${btn('查看客戶帳款 ' + icon('arrow'), 'nav', 'customers', 'small ghost')}</section></div>` +
    `<div class="grid2 bottom-grid"><section class="panel"><div class="panel-top"><h2>熱銷商品</h2>${btn('商品管理', 'nav', 'products', 'small ghost')}</div>${
      r.length
        ? r
            .slice(0, 5)
            .map(
              (t, i) =>
                `<div class="rowline"><div class="rank">${i + 1}</div><div style="flex:1"><strong>${E(t.name)}</strong><div class="muted">${t.qty} 件</div><div class="bar"><span style="width:${r[0].revenue ? (t.revenue / r[0].revenue) * 100 : 0}%"></span></div></div><strong>${F(t.revenue)}</strong></div>`,
            )
            .join('')
        : empty('尚無銷售紀錄', '新增訂單後即可查看熱銷排名。')
    }</section><section class="panel"><div class="panel-top"><h2>近期訂單</h2>${btn('全部訂單', 'nav', 'orders', 'small ghost')}</div>${
      x.orders.length
        ? [...x.orders]
            .sort((a, b) => b.date.localeCompare(a.date))
            .slice(0, 5)
            .map(
              (o) =>
                `<div class="rowline recent"><div><strong>${E(o.customerName)}</strong><div class="muted">${E(o.date)} · ${o.lines.reduce((a, l) => a + l.qty, 0)} 件</div></div><div class="recent-amount"><strong>${F(M.total(o))}</strong>${stat(o)}</div>${btn(icon('arrow') + '<span class="sr-only">訂單詳情</span>', 'order-detail', o.id, 'icon-btn')}</div>`,
            )
            .join('')
        : empty('尚無訂單', '建立第一筆銷售紀錄。')
    }</section></div>`
  );
}
function products() {
  const x = c(),
    ps = [...x.products].sort((a, b) =>
      productSort === 'stock'
        ? (M.stock(x, a) ?? Infinity) - (M.stock(x, b) ?? Infinity)
        : productSort === 'price'
          ? (a.prices[x.tiers[0]] ?? Infinity) - (b.prices[x.tiers[0]] ?? Infinity)
          : a.name.localeCompare(b.name, 'zh-TW'),
    );
  return (
    heading(
      '商品管理',
      x.products.length + ' 項商品 · 成本、售價與庫存',
      x.closed
        ? ''
        : btn('價格類別', 'tier-edit', '', '') +
            btn(icon('plus') + ' 新增商品', 'product-new', '', 'primary'),
    ) +
    `<section class="panel filter-panel"><div class="filter"><div class="search-box">${icon('search')}<input id="search" placeholder="搜尋品名、規格或 SKU" aria-label="搜尋商品"></div><select id="product-filter" aria-label="商品篩選">${[
      ['all', '全部商品'],
      ['missing', '待補成本'],
      ['low', '低庫存'],
    ]
      .map(([v, n]) => opt(v, n))
      .join('')}</select><select id="product-sort" aria-label="商品排序">${[
      ['name', '依名稱'],
      ['price', '依售價'],
      ['stock', '依剩餘庫存'],
    ]
      .map(([v, n]) => opt(v, n))
      .join(
        '',
      )}</select></div><div class="filter-bottom"><span id="result-count"></span><div class="actions">${x.closed ? '' : btn('載入商品範本', 'template', '', 'small ghost')}${btn('匯出商品資料', 'export', 'catalog', 'small ghost')}</div></div></section><div class="product-grid">${ps
      .map((p) => {
        const n = M.stock(x, p),
          co = M.cost(p),
          price = p.prices[x.tiers[0]];
        return `<article class="product" data-search="${E([p.name, p.sku, p.unit].join(' '))}" data-missing="${co === null}" data-low="${n !== null && n <= 5}"><div class="photo">${p.image ? `<img loading="lazy" src="${E(p.image)}" alt="${E(p.name)}">` : icon('box')}<span class="photo-badge">${n === null ? '未追蹤庫存' : n <= 5 ? '低庫存 · ' + n : '在庫 ' + n}</span></div><div class="product-body"><div class="product-title"><h3>${E(p.name)}</h3><div class="muted">${E(p.unit || '無規格')} · ${E(p.sku || '無 SKU')}</div></div><div class="product-primary"><span>${E(x.tiers[0])}</span><strong>${F(price)}</strong></div><div class="prices"><div><span>單件總成本</span><strong class="${co === null ? 'red' : ''}">${F(co)}</strong></div>${x.tiers
          .slice(1)
          .map((t) => `<div><span>${E(t)}</span><strong>${F(p.prices[t])}</strong></div>`)
          .join(
            '',
          )}<div><span>首類別單件價差</span><strong class="${price !== null && co !== null && price < co ? 'red' : 'green'}">${F(price === null || co === null ? null : price - co)}</strong></div></div>${x.closed ? '' : `<div class="actions product-actions">${btn('編輯', 'product-edit', p.id, 'small')}${btn('刪除', 'product-delete', p.id, 'small danger ghost')}</div>`}</div></article>`;
      })
      .join(
        '',
      )}</div><div class="panel" id="filter-empty" hidden>${empty('沒有符合條件的商品', ps.length ? '試著清除篩選或調整搜尋條件。' : '可新增商品或載入參考商品。', ps.length ? btn('清除篩選', 'clear-filters', '', 'small') : x.closed ? '' : btn('載入售價範本', 'template', '', 'primary'))}</div>`
  );
}
function orderTable(rows, full = true) {
  if (!rows.length) return empty('尚無訂單', '新增一筆訂單後，會在此顯示銷售與應收明細。');
  return table(
    ['日期', '客戶／品項', '訂單金額', '已收', '未收', '收款／出貨', '操作'],
    rows.map(
      (o) =>
        `<tr data-order-id="${E(o.id)}" data-search="${E([o.customerName, o.date, o.note, ...o.lines.map((l) => l.name)].join(' '))}" data-status="${E(M.status(o))}">${td(E(o.date) + '<div class="order-number">#' + E(o.id.slice(0, 8).toUpperCase()) + '</div>', 'order-date', '日期')}${td('<strong>' + E(o.customerName) + '</strong><div class="muted order-items">' + E(o.lines.map((l) => l.name + ' × ' + l.qty).join('、')) + '</div>', 'order-person', '客戶')}${td(F(M.total(o)), 'num order-amount', '總額')}${td(F(M.received(o)), 'num order-paid', '已收')}${td(o.canceled ? '—' : F(M.balance(o)), o.canceled ? 'num order-balance' : 'num red order-balance', '未收')}${td(stat(o) + ' <span class="ship-status">' + (o.canceled ? '' : E(o.fulfillment)) + '</span>', 'order-status', '狀態')}${td(btn('詳細', 'order-detail', o.id, 'small') + (full && !c().closed && !o.canceled && M.balance(o) > 0 ? btn('收款', 'payment-new', o.id, 'small primary') : '') + (full && !c().closed && !o.canceled && o.fulfillment === '未出貨' ? btn('出貨', 'fulfillment', o.id, 'small') : ''), 'order-actions')}</tr>`,
    ),
    'order-table mobile-cards',
  );
}
function orders() {
  let x = c(),
    s = M.summary(x),
    t = M.tasks(x);
  return (
    heading(
      '訂單管理',
      '追蹤銷售、收款與出貨進度',
      x.closed ? '' : btn(icon('plus') + ' 新增訂單', 'order-new', '', 'primary'),
    ) +
    `<div class="metrics">${metric('有效訂單', s.orders, t.ship + ' 筆待出貨', '', 'cart')}${metric('訂單營收', F(s.revenue), '有效訂單合計', '', 'chart')}${metric('已收款', F(s.receipts), '累計收款', 'green', 'wallet')}${metric('尚未收款', F(s.receivable), t.collect + ' 筆待收款', 'red', 'clock')}</div><section class="panel filter-panel"><div class="filter"><div class="search-box">${icon('search')}<input id="search" placeholder="搜尋客戶、商品、日期或單號" aria-label="搜尋訂單"></div><select id="order-filter" aria-label="收款狀態">${[
      ['all', '所有收款狀態'],
      ['collect', '待收款（未收＋部分）'],
      ['未收款', '未收款'],
      ['部分收款', '部分收款'],
      ['已收清', '已收清'],
      ['已取消', '已取消'],
    ]
      .map(([v, n]) => opt(v, n))
      .join(
        '',
      )}</select><select id="shipping-filter" aria-label="出貨狀態">${['all', '未出貨', '已出貨', '已交付'].map((t) => opt(t, t === 'all' ? '所有出貨狀態' : t)).join('')}</select></div><div class="filter dates"><label>起日<input type="date" id="from-date" aria-label="訂單開始日期"></label><label>迄日<input type="date" id="to-date" aria-label="訂單結束日期"></label>${btn('清除篩選', 'clear-filters', '', 'small ghost')}</div><div class="filter-bottom"><span id="result-count"></span><div class="actions">${btn('匯出篩選結果 CSV', 'export', 'filtered-orders', 'small')}${btn('匯出全部訂單 CSV', 'export', 'orders', 'small ghost')}</div></div></section><section class="panel list-panel">${x.orders.length ? orderTable([...x.orders].sort((a, b) => b.date.localeCompare(a.date))) : empty('尚無訂單', '建立第一筆銷售紀錄。', x.closed ? '' : btn('＋ 新增訂單', 'order-new', '', 'primary'))}<div id="filter-empty" hidden>${x.orders.length ? empty('沒有符合條件的訂單', '請調整搜尋、日期或收款狀態。', btn('清除篩選', 'clear-filters', '', 'small')) : ''}</div></section>`
  );
}
function customers() {
  let x = c(),
    rs = M.customerReport(x);
  return (
    heading(
      '客戶與帳款',
      '依未收金額排序，從明細登記收款',
      x.closed ? '' : btn(icon('plus') + ' 新增客戶', 'customer-new', '', 'primary'),
    ) +
    `<div class="metrics">${metric('客戶數', x.customers.length, '', '', 'users')}${metric('待收款客戶', rs.filter((r) => r.unpaid > 0).length, '', '', 'clock')}${metric('應收總額', F(rs.reduce((a, r) => a + r.unpaid, 0)), '', 'red', 'wallet')}${metric('已收款', F(rs.reduce((a, r) => a + r.paid, 0)), '', 'green', 'check')}</div><section class="panel"><div class="filter"><div class="search-box">${icon('search')}<input id="search" placeholder="搜尋客戶姓名或電話" aria-label="搜尋客戶"></div>${btn('匯出客戶帳款', 'export', 'customers', 'small')}${cloud ? btn('管理分享', 'nav', 'settings', 'small') : ''}</div>${
      x.customers.length
        ? table(
            ['客戶', '預設定價', '訂單', '已收款', '未收款', '操作'],
            [...x.customers]
              .sort(
                (a, b) =>
                  (rs.find((t) => t.id === b.id)?.unpaid || 0) -
                  (rs.find((t) => t.id === a.id)?.unpaid || 0),
              )
              .map((u) => {
                let r = rs.find((t) => t.id === u.id) || { orders: 0, paid: 0, unpaid: 0 };
                return `<tr data-search="${E(u.name + ' ' + u.phone + ' ' + u.note)}">${td('<strong>' + E(u.name) + '</strong><div class="muted">' + E(u.phone ? u.phone + ' · ' : '') + '' + E(u.id.slice(0, 8)) + '</div>', 'customer-name', '客戶')}${td(E(u.tier), '', '定價')}${td(r.orders, '', '訂單')}${td(F(r.paid), 'num', '已收')}${td(F(r.unpaid), 'num red', '未收')}${td(btn('明細', 'customer-detail', u.id, 'small') + (cloud && !x.demo ? btn(linkFor(x.id, u.id) ? '已分享' : '分享', 'share', u.id, 'small primary') : '') + (x.closed ? '' : btn('編輯', 'customer-edit', u.id, 'small') + btn('刪除', 'customer-delete', u.id, 'small danger ghost')), 'customer-actions')}</tr>`;
              }),
            'customer-table mobile-cards',
          )
        : empty('尚無客戶資料', '可先新增，或由銷售訂單快速建立。')
    }<div id="filter-empty" hidden>${x.customers.length ? empty('沒有符合條件的客戶', '', btn('清除篩選', 'clear-filters', '', 'small')) : ''}</div></section>`
  );
}
function finance() {
  let x = c(),
    s = M.summary(x),
    pr = M.productReport(x),
    cr = M.customerReport(x),
    os = M.activeOrders(x);
  return (
    heading(
      '財務報表',
      E(x.name) + ' ｜ ' + E(x.start) + ' ～ ' + E(x.end),
      (x.closed ? '' : btn('＋ 新增費用', 'expense-new', '', 'primary')) +
        btn('列印／PDF', 'print', '', ''),
    ) +
    `<div class="metrics">${metric('營收', F(s.revenue))}${metric('已知商品成本', F(s.knownCost), s.unknown ? s.unknown + ' 件缺少成本' : '成交成本快照')}${metric('毛利', F(s.gross), '營收 − 商品成本 − 出貨成本')}${metric('營業淨利', F(s.net), '毛利 − 其他費用', 'green')}</div>${s.unknown ? `<div class="notice">有 ${s.unknown} 件商品未填成交成本，毛利／淨利暫不計算；請編輯原訂單補登成本。</div>` : ''}
 <div class="grid2"><section class="panel"><h2>週期損益表</h2>${[
   ['商品銷售額', os.reduce((a, o) => a + M.linesSum(o), 0)],
   ['折扣', -os.reduce((a, o) => a + o.discount, 0)],
   ['向客戶收取運費', os.reduce((a, o) => a + o.shipping, 0)],
   ['銷售營收', s.revenue],
   ['已知商品成本', -s.knownCost],
   ['實際出貨成本', -s.shippingCost],
   ['毛利', s.gross],
   ['其他營業費用', -s.expenses],
   ['營業淨利', s.net],
 ]
   .map(
     ([k, v], i) =>
       `<div class="rowline ${i === 8 ? 'report-total' : ''}"><span>${k}</span><strong>${F(v)}</strong></div>`,
   )
   .join('')}</section><section class="panel"><h2>收款與應收</h2>${[
   ['訂單營收', s.revenue],
   ['已收款', s.receipts],
   ['應收帳款', s.receivable],
 ]
   .map(([k, v]) => `<div class="rowline"><span>${k}</span><strong>${F(v)}</strong></div>`)
   .join(
     '',
   )}<p class="muted">收款依所屬訂單週期歸集，包含週期後收款。不是現金流量表；費用為登錄的營業費用。</p><h3>報表匯出</h3><div class="actions">${['summary', 'products', 'customers', 'orders', 'lines', 'payments', 'expenses'].map((id, i) => btn(['損益表 CSV', '商品銷售 CSV', '客戶帳款 CSV', '訂單 CSV', '品項 CSV', '收款 CSV', '費用 CSV'][i], 'export', id, 'small')).join('')}</div></section></div>
 <section class="panel"><h2>商品銷售分析</h2><p class="muted">以下品項收入不分攤整單折扣及運費。</p>${
   pr.length
     ? table(
         ['商品', '售出數量', '品項收入', '已知成本', '缺成本數量', '品項毛利'],
         pr.map((r) =>
           tr(
             td(E(r.name)),
             td(r.qty),
             td(F(r.revenue)),
             td(F(r.knownCost)),
             td(r.unknown),
             td(F(r.unknown ? null : r.revenue - r.knownCost)),
           ),
         ),
       )
     : empty('尚無銷售')
 }</section>
 <section class="panel"><h2>客戶應收帳款</h2>${
   cr.length
     ? table(
         ['客戶', '訂單', '銷售金額', '已收款', '應收帳款'],
         cr.map((r) =>
           tr(td(E(r.name)), td(r.orders), td(F(r.total)), td(F(r.paid)), td(F(r.unpaid), 'red')),
         ),
       )
     : empty('尚無帳款')
 }</section>
 <section class="panel"><div class="panel-top"><h2>其他營業費用</h2>${x.closed ? '' : btn('新增費用', 'expense-new', '', 'small')}</div>${
   x.expenses.length
     ? table(
         ['日期', '類別', '名稱', '金額', '操作'],
         [...x.expenses]
           .sort((a, b) => b.date.localeCompare(a.date))
           .map((e) =>
             tr(
               td(E(e.date)),
               td(E(e.category)),
               td(E(e.name)),
               td(F(e.amount)),
               td(
                 x.closed
                   ? '—'
                   : btn('編輯', 'expense-edit', e.id, 'small') +
                       btn('刪除', 'expense-delete', e.id, 'small danger'),
               ),
             ),
           ),
       )
     : empty('尚無費用', '可登錄廣告、包裝耗材等未列入商品成本的支出。')
 }</section>`
  );
}
function cycles() {
  return (
    heading(
      '週期管理',
      '建立、切換、複製商品或封存銷售活動',
      btn('體驗示範', 'demo-new', '', '') + btn('＋ 建立週期', 'cycle-new', '', 'primary'),
    ) +
    `<section class="panel">${
      state.cycles.length
        ? state.cycles
            .map((x) => {
              let s = M.summary(x);
              return `<div class="rowline" style="flex-wrap:wrap"><div><strong style="font-size:17px">${E(x.name)}</strong> ${cycleBadge(x)} ${x.id === state.active ? badge('目前使用') : ''}<div class="muted">${E(x.start)} ～ ${E(x.end)} · ${x.products.length} 項商品 · ${s.orders} 筆訂單</div><div class="muted">營收 ${F(s.revenue)}　應收 ${F(s.receivable)}</div></div><div class="actions">${btn('切換', 'cycle-switch', x.id, 'small')}${btn('編輯', 'cycle-edit', x.id, 'small')}${btn(x.closed ? '重新開啟' : '封存', 'cycle-toggle', x.id, 'small')}${btn('刪除', x.demo ? 'demo-delete' : 'cycle-delete', x.id, 'small danger')}</div></div>`;
            })
            .join('')
        : empty('尚未建立營運週期', '例如 2027 年節限定。')
    }</section>`
  );
}
function settings() {
  if (cloud) return accountSettings();
  return (
    heading('資料備份與還原', '本機獨立帳本 · 僅供此瀏覽器使用') +
    `<section class="panel"><h2>本機資料</h2><div class="notice good">最近本機儲存：${meta.updatedAt ? E(new Date(meta.updatedAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' })) : '尚未變更'}　·　${state.cycles.length} 個週期</div><p class="muted">每次變更自動寫入瀏覽器 IndexedDB，包含所有週期與商品圖片。請定期下載 JSON 備份，避免瀏覽器清除資料造成遺失。</p><div class="actions">${btn('下載完整備份', 'backup', '', 'primary')}${btn('選擇 JSON 還原', 'restore')}${btn('還原前的本機快照', 'undo-restore') + btn('重新讀取本機資料', 'reload')}</div><input type="file" id="restore-input" accept=".json,application/json" hidden style="display:none"></section>
 <section class="panel"><h2>雲端與分享</h2><p>本機版不連雲端。部署完成後，請到正式網址登入，選擇 JSON 還原。還原前請備份現有帳本。</p></section>` +
    appSettings()
  );
}
function modal(title, content, submit, submitLabel = '儲存', footer = '') {
  let token = ++activeModal;
  dialog.scrollTop = 0;
  dialog.setAttribute('aria-label', title.replace(/<[^>]*>/g, ''));
  dialog.innerHTML = `<div class="dialog-head"><h2>${title}</h2>${btn('✕', 'close', '', 'small')}</div><form id="modal-form"><div class="dialog-body">${content}<p class="notice form-error" role="alert" hidden></p></div><div class="dialog-actions">${footer}${btn('關閉', 'close')}${submit ? `<button class="primary" type="submit">${submitLabel}</button>` : ''}</div></form>`;
  if (!dialog.open) dialog.showModal();
  let form = $('#modal-form');
  if (submit)
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (form.dataset.busy) return;
      form.dataset.busy = 'yes';
      const msg = form.querySelector('.form-error');
      msg.hidden = true;
      let b = form.querySelector('[type=submit]');
      b.disabled = true;
      try {
        await submit(new FormData(form), form);
      } catch (e) {
        if (token === activeModal) {
          msg.textContent = e.message || String(e);
          msg.hidden = false;
          msg.scrollIntoView({ block: 'nearest' });
        }
      } finally {
        if (token === activeModal) {
          delete form.dataset.busy;
          b.disabled = false;
        }
      }
    };
  else form.onsubmit = (e) => e.preventDefault();
  return form;
}
const val = (fd, k) => String(fd.get(k) ?? '').trim();
const req = (fd, k, label) => {
  let x = val(fd, k);
  if (!x) throw Error('請輸入' + label);
  return x;
};
function cycleModal(id) {
  let old = find(state.cycles, id),
    now = M.today();
  modal(
    old ? '編輯週期' : '建立營運週期',
    `<div class="form-grid">${field('週期名稱', textInput('name', old?.name || '', 'text', 'required maxlength="80" placeholder="例如：2027 年節限定"'), 'full')}${field('開始日期', textInput('start', old?.start || now, 'date', 'required'))}${field('結束日期', textInput('end', old?.end || now, 'date', 'required'))}${
      !old
        ? field(
            '商品來源',
            `<select name="copy">${opt('', '不載入商品')}${opt('template', '年節限定參考商品（成本待填）')}${state.cycles
              .filter((x) => !x.demo)
              .map((x) => opt(x.id, '複製 ' + x.name + ' 商品與價格'))
              .join('')}</select>`,
            'full',
          )
        : ''
    }</div>`,
    async (fd) => {
      let name = req(fd, 'name', '週期名稱'),
        start = val(fd, 'start'),
        end = val(fd, 'end');
      if (start > end) throw Error('結束日期不能早於開始日期');
      await commit((s) => {
        if (old) {
          Object.assign(find(s.cycles, id), { name, start, end });
        } else {
          let x = M.newCycle(name, start, end),
            copy = val(fd, 'copy');
          if (copy === 'template') x.products = M.template(x);
          else {
            let src = find(s.cycles, copy);
            if (src) {
              x.tiers = [...src.tiers];
              x.products = src.products.map((p) => ({
                ...structuredClone(p),
                id: M.uid(),
                stock: null,
              }));
            }
          }
          s.cycles.push(x);
          s.active = x.id;
        }
      });
      go('home');
    },
  );
}
function productModal(id) {
  let x = writable(),
    p = find(x.products, id) || {
      id: M.uid(),
      name: '',
      sku: '',
      unit: '',
      cost: null,
      pack: 0,
      prices: Object.fromEntries(x.tiers.map((t) => [t, null])),
      stock: null,
      note: '',
      image: '',
    };
  let img = p.image;
  let form = modal(
    id ? '編輯商品' : '新增商品',
    `<div class="form-grid">${field('商品名稱', textInput('name', p.name, 'text', 'required maxlength="100"'), 'full')}${field('SKU / 商品編號', textInput('sku', p.sku, 'text', 'maxlength="50"'))}${field('規格 / 單位', textInput('unit', p.unit, 'text', 'placeholder="300g / 1組"'))}${field('單件商品成本（未填＝未知）', money('cost', p.cost, true))}${field('單件額外包裝成本', money('pack', p.pack))}${x.tiers.map((t, i) => field(E(t), money('price' + i, p.prices[t], true))).join('')}${field('總可供銷售數量（空白不追蹤）', textInput('stock', p.stock ?? '', 'number', 'min="0" step="1" max="1000000"'), 'full')}${field('商品照片', `<div class="actions"><img class="photo-preview" id="photo-preview" ${img ? 'src="' + E(img) + '"' : 'hidden'} alt="商品照片預覽"><input id="photo-file" type="file" accept="image/*">${btn('移除照片', 'photo-clear', '', 'small')}</div>`, 'full')}${field('備註', area('note', p.note), 'full')}</div>`,
    async (fd) => {
      let products = x.products,
        sku = val(fd, 'sku');
      if (sku && products.some((q) => q.id !== p.id && q.sku === sku)) throw Error('SKU 已存在');
      let newP = {
        id: p.id,
        name: req(fd, 'name', '商品名稱'),
        sku,
        unit: val(fd, 'unit'),
        cost: M.cents(val(fd, 'cost'), true),
        pack: M.cents(val(fd, 'pack')),
        prices: Object.fromEntries(x.tiers.map((t, i) => [t, M.cents(val(fd, 'price' + i), true)])),
        stock: M.quantity(val(fd, 'stock'), true),
        image: img,
        note: val(fd, 'note'),
      };
      await commit((s, w) => {
        let i = w.products.findIndex((q) => q.id === p.id);
        if (i < 0) w.products.push(newP);
        else w.products[i] = newP;
      });
    },
  );
  let file = $('#photo-file');
  file.onchange = async () => {
    try {
      let b = form.querySelector('[type=submit]');
      b.disabled = true;
      let result = await S.photo(file.files[0]);
      if (!form.isConnected) return;
      img = result;
      form.querySelector('#photo-preview').src = img;
      form.querySelector('#photo-preview').hidden = false;
      b.disabled = false;
    } catch (e) {
      err(e);
      form.querySelector('[type=submit]').disabled = false;
    }
  };
  form.querySelector('[data-act="photo-clear"]').onclick = () => {
    img = '';
    file.value = '';
    $('#photo-preview').hidden = true;
    $('#photo-preview').removeAttribute('src');
  };
}
function tierModal() {
  let x = writable();
  modal(
    '價格類別',
    `<p class="muted">每行輸入一個類別。目前僅可新增；避免刪除已使用的價格類別及歷史對應。</p>${field('價格類別', area('tiers', x.tiers.join('\n')))}`,
    async (fd) => {
      let tt = [
        ...new Set(
          val(fd, 'tiers')
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      ];
      if (!x.tiers.every((t) => tt.includes(t))) throw Error('不支援刪除原有價格類別');
      if (
        tt.length > 20 ||
        tt.some((t) => t.length > 40 || ['__proto__', 'constructor', 'prototype'].includes(t))
      )
        throw Error('類別格式不合法（最多 20 個）');
      await commit((s, w) => {
        w.tiers = tt;
        for (let p of w.products) for (let t of tt) if (!Object.hasOwn(p.prices, t)) p.prices[t] = null;
      });
    },
  );
}
function customerModal(id) {
  let x = writable(),
    u = find(x.customers, id) || { id: M.uid(), name: '', phone: '', tier: x.tiers[0], note: '' };
  modal(
    id ? '編輯客戶' : '新增客戶',
    `<div class="form-grid">${field('姓名／廠商', textInput('name', u.name, 'text', 'required maxlength="100"'), 'full')}${field('電話 / LINE', textInput('phone', u.phone, 'text', 'maxlength="100"'))}${field('預設價格類別', select('tier', x.tiers, u.tier))}${field('聯絡與備註', area('note', u.note), 'full')}</div>`,
    async (fd) => {
      let obj = {
        id: u.id,
        name: req(fd, 'name', '姓名'),
        phone: val(fd, 'phone'),
        tier: val(fd, 'tier'),
        note: val(fd, 'note'),
      };
      if (
        linkFor(x.id, u.id) &&
        (obj.name !== u.name || obj.phone !== u.phone) &&
        !confirm('變更客戶名稱或聯絡方式將撤銷原分享，是否繼續？')
      )
        throw Error('已取消修改');
      await commit((s, w) => {
        let i = w.customers.findIndex((a) => a.id === obj.id);
        if (i < 0) w.customers.push(obj);
        else w.customers[i] = obj;
      });
    },
  );
}
function customerDetail(id) {
  let x = requireCycle(),
    u = find(x.customers, id);
  let rows = x.orders.filter((o) => o.customerId === id);
  modal(
    E(u.name) + ' · 客戶帳款',
    `<p class="muted">${E(u.phone)}　${E(u.note)}</p><div class="actions">${cloud && !x.demo ? btn(linkFor(x.id, id) ? '管理分享' : '分享對帳單', 'share', id, 'primary') : ''}${!x.closed ? btn('新增訂單', 'order-for', id) : ''}</div>${orderTable(rows)}`,
    null,
  );
}
function orderModal(id, customerId = '') {
  let x = writable(),
    old = find(x.orders, id);
  if (old?.canceled) throw Error('取消訂單不可編輯');
  if (!x.products.length) throw Error('請先新增商品');
  let draft = old
    ? structuredClone(old)
    : {
        id: M.uid(),
        date: freshDate(x),
        customerId,
        customerName: '',
        tier: find(x.customers, customerId)?.tier || x.tiers[0],
        lines: [],
        discount: 0,
        shipping: 0,
        shippingCost: 0,
        payments: [],
        fulfillment: '未出貨',
        note: '',
        canceled: false,
      };
  let form = modal(
    id ? '編輯訂單' : '新增銷售訂單',
    `<div class="form-grid">${field('訂單日期', textInput('date', draft.date, 'date', `min="${x.start}" max="${x.end}" required`))}${field('客戶', `<select name="customerId" required>${opt('', '請選擇客戶', !draft.customerId)}${x.customers.map((u) => opt(u.id, u.name + ' · ' + (u.phone || u.id.slice(0, 8)), u.id === draft.customerId)).join('')}${opt('__new', '＋ 快速新增客戶')}</select>`)}<div class="full" id="new-client" hidden>${field('新客戶名稱', textInput('customerName', '', 'text', 'maxlength="100"'))}${field('電話／LINE', textInput('phone', '', 'text', 'maxlength="100"'))}</div>${field('價格類別', select('tier', x.tiers, draft.tier))}${field('出貨狀態', select('fulfillment', ['未出貨', '已出貨', '已交付'], draft.fulfillment))}<div class="full"><div class="panel-top"><h3>銷售品項</h3><button type="button" id="add-line" class="small">＋ 加入商品</button></div><div id="lines"></div><div class="muted">成交單價與成本會保留快照，可手動覆寫。空白成本代表未知。</div></div>${field('整單折扣', money('discount', draft.discount))}${field('收取運費', money('shipping', draft.shipping))}${field('實際出貨成本', money('shippingCost', draft.shippingCost))}${!old ? `<div class="full payment-box"><h3>初次收款（選填）</h3><div class="form-grid">${field('本次已收金額', money('initialPaid', 0))}${field('付款方式', select('initialMethod', ['現金', '轉帳', 'LINE Pay', '信用卡', '其他'], '轉帳'))}</div><p class="muted">填 0 表示稍後收款；此筆收款日期為今天。</p></div>` : ''}${field('備註', area('note', draft.note), 'full')}<div class="full totals" id="order-total"></div></div>`,
    async (fd, form) => {
      let lines = readLines(true);
      let cid = val(fd, 'customerId'),
        customer = find(x.customers, cid),
        newCustomer = null;
      if (cid === '__new') {
        newCustomer = {
          id: M.uid(),
          name: req(fd, 'customerName', '新客戶名稱'),
          phone: val(fd, 'phone'),
          tier: val(fd, 'tier'),
          note: '',
        };
        customer = newCustomer;
      }
      if (!customer) throw Error('請選擇或建立客戶');
      let obj = {
        ...draft,
        date: val(fd, 'date'),
        customerId: customer.id,
        customerName: customer.name,
        tier: val(fd, 'tier'),
        lines,
        discount: M.cents(val(fd, 'discount')),
        shipping: M.cents(val(fd, 'shipping')),
        shippingCost: M.cents(val(fd, 'shippingCost')),
        fulfillment: val(fd, 'fulfillment'),
        note: val(fd, 'note'),
      };
      if (
        old &&
        old.customerId !== obj.customerId &&
        !confirm('變更客戶後，新客戶有效分享會顯示本訂單及歷次收款。確認移轉？')
      )
        throw Error('已取消移轉');
      if (!old) {
        let paid = M.cents(val(fd, 'initialPaid'));
        if (paid)
          obj.payments.push({
            id: M.uid(),
            date: M.today(),
            amount: paid,
            method: val(fd, 'initialMethod'),
            note: '新增訂單時收款',
          });
      }
      if (obj.discount > M.linesSum(obj)) throw Error('折扣不得大於品項銷售額');
      if (M.received(obj) > M.total(obj)) throw Error('修改後金額不得低於已收款；請先調整收款');
      let quantities = new Map();
      for (let l of lines) quantities.set(l.productId, (quantities.get(l.productId) || 0) + l.qty);
      let previous = old?.lines || [];
      for (let [pid, q] of quantities) {
        let p = find(x.products, pid),
          available = M.stock(x, p);
        if (available != null) {
          available += previous.filter((l) => l.productId === pid).reduce((a, l) => a + l.qty, 0);
          if (
            q > available &&
            !confirm(p.name + ' 的可用庫存為 ' + available + '，仍要以超量訂單儲存？')
          )
            throw Error('已取消儲存');
        }
      }
      await commit((s, w) => {
        if (newCustomer) w.customers.push(newCustomer);
        let ix = w.orders.findIndex((a) => a.id === obj.id);
        if (ix < 0) w.orders.push(obj);
        else w.orders[ix] = obj;
      });
      go('orders');
    },
  );
  const tier = form.elements.tier;
  function addLine(l = null) {
    let p = l ? find(x.products, l.productId) : x.products[0];
    if (!p) throw Error('商品已不存在');
    let div = document.createElement('div');
    div.className = 'order-line';
    div.innerHTML = `<div class="line-head"><select class="line-product" aria-label="商品">${x.products.map((q) => opt(q.id, q.name + ' ' + q.unit, q.id === (l?.productId || p.id))).join('')}</select><button type="button" class="small danger remove-line">移除</button></div><div class="line-grid">${field('數量', textInput('qty', l?.qty ?? 1, 'number', 'required min="1" step="1" max="1000000"'))}${field('銷售單價', money('price', l ? l.price : (p.prices[tier.value] ?? null)))}${field('成交成本', money('cost', l ? l.cost : M.cost(p), true))}</div>`;
    $('#lines').append(div);
    // Explicitly preserve the selected product in new and historical lines.
    div.querySelector('.line-product').value = l?.productId || p.id;
    div.dataset.snapshotName = l?.name || p.name;
    div.dataset.snapshotUnit = l?.unit || p.unit;
    div.querySelector('.line-product').onchange = () => {
      let product = find(x.products, div.querySelector('.line-product').value);
      div.querySelector('[name=price]').value = D(product.prices[tier.value] ?? null);
      div.querySelector('[name=cost]').value = D(M.cost(product));
      div.dataset.snapshotName = product.name;
      div.dataset.snapshotUnit = product.unit;
      recalc();
    };
    div.querySelector('.remove-line').onclick = () => {
      div.remove();
      recalc();
    };
    div.addEventListener('input', recalc);
    recalc();
  }
  function readLines(strict) {
    let l = [...form.querySelectorAll('.order-line')].map((div) => {
      let p = find(x.products, div.querySelector('.line-product').value),
        q = M.quantity(div.querySelector('[name=qty]').value),
        price = M.cents(div.querySelector('[name=price]').value),
        cost = M.cents(div.querySelector('[name=cost]').value, true);
      if (!q) throw Error('數量須大於零');
      return {
        productId: p.id,
        name: div.dataset.snapshotName,
        unit: div.dataset.snapshotUnit,
        qty: q,
        price,
        cost,
      };
    });
    if (strict && !l.length) throw Error('至少新增一個商品');
    return l;
  }
  function recalc() {
    try {
      let o = {
        ...draft,
        lines: readLines(false),
        discount: M.cents(form.elements.discount.value),
        shipping: M.cents(form.elements.shipping.value),
        shippingCost: M.cents(form.elements.shippingCost.value),
      };
      let t = M.total(o),
        paid = M.received(o) + (old ? 0 : M.cents(form.elements.initialPaid.value));
      $('#order-total').innerHTML =
        `<span>訂單合計 ${F(t)}</span><span>已收 ${F(paid)} · 尚欠 ${F(t - paid)}</span>`;
    } catch {
      $('#order-total').textContent = '請填寫所有銷售金額與數量';
    }
  }
  form.elements.customerId.onchange = () => {
    let cid = form.elements.customerId.value;
    $('#new-client').hidden = cid !== '__new';
    let u = find(x.customers, cid);
    if (u && !id) {
      tier.value = u.tier;
      applyTier();
    }
  };
  function applyTier() {
    for (let div of form.querySelectorAll('.order-line')) {
      let p = find(x.products, div.querySelector('.line-product').value);
      div.querySelector('[name=price]').value = D(p.prices[tier.value] ?? null);
    }
    recalc();
  }
  tier.onchange = () => {
    if (id && !confirm('套用目前商品的此類別價格？將覆蓋本訂單所有成交單價。')) {
      tier.value = draft.tier;
      return;
    }
    applyTier();
    draft.tier = tier.value;
  };
  $('#add-line').onclick = () => addLine();
  for (const k of ['discount', 'shipping', 'shippingCost', 'initialPaid'])
    if (form.elements[k]) form.elements[k].oninput = recalc;
  if (draft.lines.length) draft.lines.forEach(addLine);
  else addLine();
  recalc();
}
function orderDetail(id) {
  let x = requireCycle(),
    o = find(x.orders, id);
  if (!o) throw Error('訂單不存在');
  modal(
    '訂單詳細 · #' + E(o.id.slice(0, 8).toUpperCase()),
    `<div class="rowline"><div><strong>${E(o.customerName)}</strong><div class="muted">${E(o.date)} · ${E(o.tier)} · ${E(o.fulfillment)}</div></div>${stat(o)}</div>${table(
      ['商品', '數量', '成交單價', '成本', '小計'],
      o.lines.map((l) =>
        tr(td(E(l.name)), td(l.qty), td(F(l.price)), td(F(l.cost)), td(F(M.lineRevenue(l)))),
      ),
    )}<div class="rowline"><span>折扣 / 收取運費 / 出貨成本</span><strong>${F(o.discount)} / ${F(o.shipping)} / ${F(o.shippingCost)}</strong></div><div class="totals"><span>應收 ${F(M.total(o))}</span><span>已收 ${F(M.received(o))}</span><span>未收 ${F(M.balance(o))}</span></div><p class="muted">備註：${E(o.note || '—')}</p><h3>收款記錄</h3>${
      o.payments.length
        ? table(
            ['日期', '方式', '金額', '備註', '操作'],
            o.payments.map((p) =>
              tr(
                td(E(p.date)),
                td(E(p.method)),
                td(F(p.amount)),
                td(E(p.note)),
                td(x.closed ? '—' : btn('移除', 'payment-delete', o.id + '|' + p.id, 'small danger')),
              ),
            ),
          )
        : empty('尚未登記收款')
    }${x.closed ? '' : !o.canceled ? `<div class="actions">${btn('編輯訂單', 'order-edit', id)}${M.balance(o) > 0 ? btn('新增收款', 'payment-new', id, 'primary') : ''}${btn('更改出貨狀態', 'fulfillment', id)}${btn('取消訂單', 'order-cancel', id, 'danger')}</div>` : btn('恢復訂單', 'order-reactivate', id)}`,
    null,
  );
}
function paymentModal(id) {
  let x = writable(),
    o = find(x.orders, id);
  if (o.canceled || M.balance(o) <= 0) throw Error('此訂單無待收款');
  modal(
    '登記收款',
    `<p class="notice">客戶：${E(o.customerName)}　尚欠：${F(M.balance(o))}</p><div class="form-grid">${field('收款日期', textInput('date', M.today(), 'date', 'required'))}${field('收款金額', money('amount', M.balance(o)))}${field('付款方式', select('method', ['現金', '轉帳', 'LINE Pay', '信用卡', '其他'], '轉帳'), 'full')}${field('備註 / 交易末碼', area('note'), 'full')}</div>`,
    async (fd) => {
      let amount = M.cents(val(fd, 'amount'));
      if (amount <= 0 || amount > M.balance(o)) throw Error('收款金額須大於零且不超過尚欠金額');
      await commit((s, w) =>
        find(w.orders, id).payments.push({
          id: M.uid(),
          date: val(fd, 'date'),
          amount,
          method: val(fd, 'method'),
          note: val(fd, 'note'),
        }),
      );
      orderDetail(id);
    },
    '登記收款',
  );
}
function expenseModal(id) {
  let x = writable(),
    e = find(x.expenses, id) || {
      id: M.uid(),
      date: freshDate(),
      name: '',
      category: '其他',
      amount: 0,
      note: '',
    };
  modal(
    id ? '編輯費用' : '新增營業費用',
    `<div class="form-grid">${field('日期', textInput('date', e.date, 'date', `min="${x.start}" max="${x.end}" required`))}${field('類別', select('category', ['運營', '行銷', '包裝耗材', '交通', '其他'], e.category))}${field('費用名稱', textInput('name', e.name, 'text', 'required maxlength="100"'), 'full')}${field('金額', money('amount', e.amount), 'full')}${field('備註', area('note', e.note), 'full')}</div><p class="muted">請勿重複登錄已算入商品成本或訂單出貨成本之支出。</p>`,
    async (fd) => {
      let obj = {
        id: e.id,
        date: val(fd, 'date'),
        name: req(fd, 'name', '名稱'),
        category: val(fd, 'category'),
        amount: M.cents(val(fd, 'amount')),
        note: val(fd, 'note'),
      };
      if (!obj.amount) throw Error('費用須大於零');
      await commit((s, w) => {
        let i = w.expenses.findIndex((r) => r.id === e.id);
        if (i < 0) w.expenses.push(obj);
        else w.expenses[i] = obj;
      });
    },
  );
}
function exportCSV(kind) {
  let x = requireCycle(),
    s = M.summary(x),
    a = M.activeOrders(x),
    p = M.productReport(x),
    u = M.customerReport(x),
    d = (n) => (n == null ? '' : n / 100);
  const rr = {
    catalog: [
      [
        'SKU',
        '商品',
        '規格',
        '單件商品成本',
        '包裝成本',
        '單件總成本',
        ...x.tiers,
        '總可供數量',
        '剩餘庫存',
        '備註',
      ],
      ...x.products.map((p) => [
        p.sku,
        p.name,
        p.unit,
        d(p.cost),
        d(p.pack),
        d(M.cost(p)),
        ...x.tiers.map((t) => d(p.prices[t])),
        p.stock,
        M.stock(x, p),
        p.note,
      ]),
    ],
    summary: [
      ['週期', x.name],
      ['日期', x.start, x.end],
      ['指標', 'TWD'],
      ['銷售營收', d(s.revenue)],
      ['已知商品成本', d(s.knownCost)],
      ['成本未設定件數', s.unknown],
      ['實際出貨成本', d(s.shippingCost)],
      ['毛利', d(s.gross)],
      ['其他費用', d(s.expenses)],
      ['營業淨利', d(s.net)],
      ['已收款', d(s.receipts)],
      ['應收帳款', d(s.receivable)],
      ['有效訂單數', s.orders],
      ['售出數量', s.units],
    ],
    products: [
      ['商品', '件數', '品項銷售額', '已知成本', '成本未設定件數', '品項毛利（未扣整單折扣／運費）'],
      ...p.map((r) => [
        r.name,
        r.qty,
        d(r.revenue),
        d(r.knownCost),
        r.unknown,
        d(r.unknown ? null : r.revenue - r.knownCost),
      ]),
    ],
    customers: [
      ['客戶', '訂單數', '營收', '已收款', '應收帳款'],
      ...u.map((r) => [r.name, r.orders, d(r.total), d(r.paid), d(r.unpaid)]),
    ],
    orders: [
      [
        '訂單ID',
        '日期',
        '客戶',
        '價格類別',
        '品項',
        '商品銷售額',
        '折扣',
        '收取運費',
        '出貨成本',
        '訂單金額',
        '已收',
        '未收',
        '收款狀態',
        '出貨',
        '備註',
        '是否取消',
      ],
      ...x.orders.map((o) => [
        o.id,
        o.date,
        o.customerName,
        o.tier,
        o.lines.map((l) => l.name + ' x ' + l.qty).join(' / '),
        d(M.linesSum(o)),
        d(o.discount),
        d(o.shipping),
        d(o.shippingCost),
        d(M.total(o)),
        d(M.received(o)),
        d(M.balance(o)),
        M.status(o),
        o.fulfillment,
        o.note,
        o.canceled ? '是' : '否',
      ]),
    ],
    lines: [
      ['訂單ID', '日期', '客戶', '商品', '規格', '數量', '成交單價', '成交成本', '金額'],
      ...a.flatMap((o) =>
        o.lines.map((l) => [
          o.id,
          o.date,
          o.customerName,
          l.name,
          l.unit,
          l.qty,
          d(l.price),
          d(l.cost),
          d(M.lineRevenue(l)),
        ]),
      ),
    ],
    payments: [
      ['訂單ID', '收款日期', '客戶', '方式', '金額', '備註'],
      ...a.flatMap((o) =>
        o.payments.map((p) => [o.id, p.date, o.customerName, p.method, d(p.amount), p.note]),
      ),
    ],
    expenses: [
      ['日期', '類別', '費用名稱', '金額', '備註'],
      ...x.expenses.map((e) => [e.date, e.category, e.name, d(e.amount), e.note]),
    ],
  };
  if (kind === 'filtered-orders') {
    let ids = new Set(
      x.orders
        .filter((o) =>
          M.orderMatch(o, { query, payment: orderFilter, shipping: shippingFilter, dateFrom, dateTo }),
        )
        .map((o) => o.id),
    );
    rr[kind] = [rr.orders[0], ...rr.orders.slice(1).filter((r) => ids.has(r[0]))];
  }
  S.download(
    'ROBBIT_' + x.name.replace(/[\\/:*?"<>|]/g, '_') + '_' + kind + '.csv',
    M.csv(rr[kind]),
    'text/csv;charset=utf-8',
  );
}
async function localBackup() {
  const record = cloud ? await cloud.rpc('rb_open') : await S.load();
  if (record.meta.revision !== meta.revision) throw Error('其他裝置或頁籤已更新帳本，請重新整理再備份');
  S.download('ROBBIT_backup_' + M.today() + '.json', JSON.stringify(record.state, null, 2));
}
async function restoreData(data, source) {
  M.validate(data);
  if (cloud) {
    if (data.cycles.length && data.cycles.every((q) => q.demo))
      throw Error('備份只有示範資料，無法用來還原正式帳本。');
    data = formal(data);
  }
  const target = cloud
    ? '雲端所有正式週期並撤銷全部客戶分享，同時建立還原前快照'
    : '本機所有週期，並保留還原前快照';
  if (!confirm('使用 ' + source + ' 還原 ' + data.cycles.length + ' 個週期？將替換' + target + '。'))
    return;
  if (busy) throw Error('正在儲存，請稍候');
  busy = true;
  try {
    await store(structuredClone(data), true);
    go('settings');
    notify('還原完成');
    if (cloud) {
      cloudRows = await cloud.list();
      render();
    }
  } finally {
    busy = false;
  }
}
async function runAction(a, id) {
  if (config && !cloud) throw Error('請先登入管理者帳號');
  if (busy && a !== 'close') throw Error('正在處理，請稍候');
  let x = c();
  switch (a) {
    case 'share':
      shareWindow(id);
      break;
    case 'copy-field':
      await copyField(id);
      break;
    case 'order-for':
      orderModal('', id);
      break;
    case 'link-revoke':
      if (confirm('撤銷這份分享？客戶下次查詢時會被拒絕。')) {
        links = await cloud.revoke(id);
        dialog.close();
        render();
        notify('已撤銷分享');
      }
      break;
    case 'refresh':
      await refreshBook();
      break;
    case 'legacy': {
      const old = formal((await S.load()).state);
      if (!old.cycles.length) throw Error('沒有可下載的舊資料');
      S.download('ROBBIT_backup_legacy_' + M.today() + '.json', JSON.stringify(old, null, 2));
      break;
    }
    case 'nav':
      go(id);
      break;
    case 'close':
      if (dialog.querySelector('#modal-form')?.dataset.busy) throw Error('正在儲存，請稍候');
      dialog.close();
      break;
    case 'more':
      modal(
        '更多功能',
        `<div class="more-grid">${pages
          .filter(([id]) => ['customers', 'cycles', 'settings'].includes(id))
          .map(([id, g, name]) => btn(icon(g) + ' ' + name, 'nav', id, 'more-item'))
          .join('')}</div>`,
        null,
      );
      break;
    case 'clear-filters':
      query = '';
      orderFilter = shippingFilter = 'all';
      dateFrom = dateTo = '';
      productFilter = 'all';
      render();
      break;
    case 'task-orders':
      go('orders');
      if (id === 'collect') orderFilter = 'collect';
      else shippingFilter = '未出貨';
      render();
      break;
    case 'task-products':
      go('products');
      productFilter = id;
      render();
      break;
    case 'demo-new': {
      let old = state.cycles.find((w) => w.demo);
      if (old) {
        await setActive(old.id);
        go('home');
        break;
      }
      if (confirm('建立獨立示範週期？資料皆為虛構，雲端模式下只保留到登出或重載。')) {
        let demo = M.demoCycle();
        await commit((s) => {
          s.cycles.push(demo);
          s.active = demo.id;
        });
        go('home');
      }
      break;
    }
    case 'demo-delete': {
      let demo = find(state.cycles, id);
      if (!demo?.demo) throw Error('不是示範週期');
      if (confirm('移除這個示範週期及其示範資料？正式週期不受影響。'))
        await commit((s) => {
          s.cycles = s.cycles.filter((q) => q.id !== id);
          if (s.active === id) s.active = s.cycles.find((q) => !q.demo)?.id || null;
        });
      break;
    }
    case 'reload':
      if (confirm('重新讀取目前已儲存的本機資料？未儲存的表單將消失。')) location.reload();
      break;
    case 'cycle-new':
      cycleModal();
      break;
    case 'cycle-edit':
      cycleModal(id);
      break;
    case 'cycle-switch':
      await setActive(id);
      go('home');
      break;
    case 'cycle-toggle': {
      let w = find(state.cycles, id);
      if (confirm(w.closed ? '重新開啟週期？' : '封存週期後將禁止新增及修改營運資料，仍可查看與匯出。'))
        await commit((s) => {
          find(s.cycles, id).closed = !w.closed;
        });
      break;
    }
    case 'cycle-delete': {
      let w = find(state.cycles, id);
      if (prompt('刪除此週期及所有帳務？此週期的分享也會失效。請輸入完整週期名稱：') === w.name) {
        await commit((s) => {
          s.cycles = s.cycles.filter((q) => q.id !== id);
          if (s.active === id) s.active = s.cycles[0]?.id || null;
        });
      }
      break;
    }
    case 'product-new':
      productModal();
      break;
    case 'product-edit':
      productModal(id);
      break;
    case 'tier-edit':
      tierModal();
      break;
    case 'product-delete':
      writable();
      if (x.orders.some((o) => o.lines.some((l) => l.productId === id)))
        throw Error('此商品已有歷史訂單，不可刪除');
      if (confirm('刪除此商品？'))
        await commit((s, w) => (w.products = w.products.filter((p) => p.id !== id)));
      break;
    case 'template':
      writable();
      if (confirm('新增七項參考商品；同名或相同 SKU 略過。商品成本留空，請自行確認。'))
        await commit((s, w) => {
          w.products.push(
            ...M.template(w).filter(
              (p) => !w.products.some((q) => q.name === p.name || q.sku === p.sku),
            ),
          );
        });
      break;
    case 'customer-new':
      customerModal();
      break;
    case 'customer-edit':
      customerModal(id);
      break;
    case 'customer-detail':
      customerDetail(id);
      break;
    case 'customer-delete':
      writable();
      if (x.orders.some((o) => o.customerId === id)) throw Error('有歷史訂單的客戶不可刪除');
      if (confirm('刪除此客戶？'))
        await commit((s, w) => (w.customers = w.customers.filter((u) => u.id !== id)));
      break;
    case 'order-new':
      orderModal();
      break;
    case 'order-edit':
      orderModal(id);
      break;
    case 'order-detail':
      orderDetail(id);
      break;
    case 'order-cancel':
      writable();
      if (find(x.orders, id).payments.length)
        throw Error('已有收款記錄，請先確認退款／修正並移除收款紀錄');
      if (confirm('取消此訂單？將排除在營收及庫存計算之外，仍保留紀錄。'))
        await commit((s, w) => {
          find(w.orders, id).canceled = true;
        });
      break;
    case 'order-reactivate':
      writable();
      if (confirm('恢復已取消訂單，金額及品項將重新列入報表？'))
        await commit((s, w) => (find(w.orders, id).canceled = false));
      break;
    case 'fulfillment': {
      writable();
      let o = find(x.orders, id);
      modal(
        '更新出貨狀態',
        field('狀態', select('fulfillment', ['未出貨', '已出貨', '已交付'], o.fulfillment)),
        async (fd) => {
          await commit((s, w) => (find(w.orders, id).fulfillment = val(fd, 'fulfillment')));
          orderDetail(id);
        },
      );
      break;
    }
    case 'payment-new':
      paymentModal(id);
      break;
    case 'payment-delete': {
      writable();
      let [oid, pid] = id.split('|');
      if (confirm('確認移除收款記錄？此操作只更正帳務，不代表實際退還款項。')) {
        await commit((s, w) => {
          let o = find(w.orders, oid);
          o.payments = o.payments.filter((p) => p.id !== pid);
        });
        orderDetail(oid);
      }
      break;
    }
    case 'expense-new':
      expenseModal();
      break;
    case 'expense-edit':
      expenseModal(id);
      break;
    case 'expense-delete':
      writable();
      if (confirm('刪除此費用？'))
        await commit((s, w) => (w.expenses = w.expenses.filter((e) => e.id !== id)));
      break;
    case 'print':
      window.print();
      break;
    case 'export':
      exportCSV(id);
      break;
    case 'backup':
      await localBackup();
      break;
    case 'restore':
      $('#restore-input').click();
      break;
    case 'undo-restore': {
      let p = await S.previous();
      if (!p) throw Error('沒有還原前快照');
      await restoreData(p, '還原前快照');
      break;
    }
    case 'cloud-logout':
      signOut();
      break;
    case 'cloud-backup': {
      let label = prompt('輸入雲端備份名稱：', 'ROBBIT ' + M.today());
      if (label && label.trim()) {
        await cloud.backup(label.trim().slice(0, 120), meta.revision);
        cloudRows = await cloud.list();
        render();
        notify('雲端備份完成');
      }
      break;
    }
    case 'cloud-restore':
      await restoreData(await cloud.restore(id), '雲端快照');
      break;
    case 'install':
      if (promptInstall) {
        await promptInstall.prompt();
        promptInstall = null;
      } else notify('請使用瀏覽器分享／選單的「加入主畫面」');
      break;
    case 'update': {
      if (!('serviceWorker' in navigator)) throw Error('目前瀏覽器不支援 PWA 更新');
      let reg = await navigator.serviceWorker.getRegistration();
      if (!reg) throw Error('尚未安裝離線服務');
      await reg.update();
      if (reg.waiting) {
        reg.waiting.postMessage('SKIP_WAITING');
        notify('已套用更新，即將重新載入');
      } else notify('已檢查更新；若有新版，重新開啟 App 即可');
      break;
    }
  }
}
document.addEventListener('click', (e) => {
  let b = e.target.closest('[data-act]');
  if (!b || b.dataset.act === 'photo-clear') return;
  e.preventDefault();
  if (b.disabled) return;
  let a = b.dataset.act,
    id = b.dataset.id;
  b.disabled = true;
  Promise.resolve(runAction(a, id))
    .catch(err)
    .finally(() => {
      b.disabled = false;
    });
});
dialog.addEventListener('close', () => {
  if (!dialog.open) dialog.replaceChildren();
});
for (const event of ['keydown', 'pointerdown', 'touchstart', 'scroll'])
  document.addEventListener(event, userActivity, { passive: true });
window.addEventListener('pagehide', () => {
  if (cloud) signOut('請重新登入。');
});
dialog.addEventListener('cancel', (e) => {
  if (dialog.querySelector('#modal-form')?.dataset.busy) e.preventDefault();
});
window.addEventListener('online', () => {
  if (!dialog.open && (!config || cloud)) render();
});
window.addEventListener('offline', () => {
  if (!dialog.open && (!config || cloud)) render();
});
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  promptInstall = e;
});
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  let initial = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (initial) location.reload();
    initial = true;
  });
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('離線安裝未完成', e));
}
if (config || !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) loginScreen();
else
  try {
    ({ state, meta } = await S.load());
    if (!state.active && state.cycles.length) state.active = state.cycles[0].id;
    render();
  } catch (e) {
    app.textContent = '無法讀取本機資料。請勿清除瀏覽器資料，建議聯絡管理員：' + e.message;
  }

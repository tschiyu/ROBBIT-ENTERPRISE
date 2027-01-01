import * as Device from './session.js';
import * as A from './accounts.js';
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
  shield: '<path d="M12 3 4 6v5c0 5 3 8 8 10 5-2 8-5 8-10V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  save: '<path d="M5 3h12l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M7 3v6h9V3M7 21v-8h10v8M13 6h.01"/>',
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
  zoom: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5M7.5 10.5h6m-3-3v6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
};
const icon = (n) =>
  `<svg class="glyph" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyphs[n] || glyphs.box}</svg>`;
const c = () => state.cycles.find((x) => x.id === state.active);
const find = (arr, id) => arr.find((x) => x.id === id);
const help = `<a class="help" aria-label="操作手冊" title="開啟操作手冊 PDF" target="_blank" rel="noopener noreferrer" href="./UserManual.pdf">?</a>`;
let links = [],
  legacyAvailable = false;
const stamp = (s) =>
  new Date(s).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false });
const linkFor = (cycleId, customerId) =>
  links.find(
    (r) =>
      r.cycleId === cycleId && r.customerId === customerId && Date.parse(r.expiresAt) > Date.now(),
  );
function signOut(message = '已登出。', good = false) {
  clearInterval(accessTimer);
  clearInterval(presenceTimer);
  clearInterval(presenceRefreshTimer);
  resetPresenceView();
  pendingInvite='';editingScope='';
  const departing = cloud;
  const departingSession = presenceSession;
  presenceSession = null;
  presence = null;
  roster = null;
  rosterVersion++;
  const old = cloud;
  cloud = null;
  cloudUser = '';
  cloudRows = [];
  links = [];
  legacyAvailable = false;
  if (old) {
    // Best-effort leave for this tab only. The server expires lost requests.
    if (departingSession && departing?.session?.token) departing.request('/rest/v1/rpc/rb_presence', {p_session:departingSession,p_online:false},departing.session.token).catch(()=>{});
    Device.forget(old);
    old.onExpired = null;
    old.logout();
  }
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
  loginScreen(message, 'login', '', good);
}
let resetClient = null,
  resetTimer,
  accessTimer, presenceTimer, presenceRefreshTimer, presenceSession = null, presence = null;
const presenceIntervals = [10, 15, 30, 60];
const presencePreferenceKey = 'robbit.presence.refreshSeconds';
function readPresenceInterval() {
  try {
    const value = Number(localStorage.getItem(presencePreferenceKey));
    if (presenceIntervals.includes(value)) return value;
  } catch {}
  return 30;
}
const hotRankPreferenceKey='robbit.sales.rankLimit';
function readHotRankLimit(){
  try {return M.hotRankLimit(localStorage.getItem(hotRankPreferenceKey))??M.DEFAULT_HOT_RANK_LIMIT;} catch {return M.DEFAULT_HOT_RANK_LIMIT;}
}
let hotRankCount=readHotRankLimit();
function setHotRankCount(value){
  const normalized=M.hotRankLimit(value);
  if(normalized===null) {
    const input=$('#hot-rank-limit');
    if(input) input.value=hotRankCount==='all'?'':String(hotRankCount);
    notify('請輸入 1–100000 的整數，或選擇全部。');
    return;
  }
  hotRankCount=normalized;
  try {localStorage.setItem(hotRankPreferenceKey,String(hotRankCount));} catch {}
  const x=c(),input=$('#hot-rank-limit'),list=$('#hot-rank-list'),status=$('#hot-rank-status'),all=$('#hot-rank-all');
  if(x&&list) list.innerHTML=hotRankRows(x);
  if(x&&status) status.textContent=hotRankStatus(x);
  if(input) input.value=hotRankCount==='all'?'':String(hotRankCount);
  if(all) all.setAttribute('aria-pressed',String(hotRankCount==='all'));
}
let presenceRefreshSeconds = readPresenceInterval(), presenceEpoch = 0, presenceViewRequest = null;
function resetPresenceView() {
  presenceEpoch++;
  presenceViewRequest = null;
  presence = null;
}
function endReset() {
  clearTimeout(resetTimer);
  const old = resetClient;
  resetClient = null;
  old?.logout();
}
const isManager = (cl) => ['manager', 'owner'].includes(cl?.role);
const roleName = () => (cloud?.role === 'owner' ? '主管理者' : '共同管理者');
const passInput = (name, label, autofill = 'new-password') =>
  field(label, textInput(name, '', 'password', `autocomplete="${autofill}" required`));
const newFields = () =>
  passInput('password', '新密碼') +
  passInput('again', '確認新密碼') +
  '<small class="password-rule">至少 10 個字元，最多 72 個 UTF-8 位元組。</small>';
const authJump = (label, view) => `<button type="button" data-view="${view}">${label}</button>`;
function loginScreen(message = '', view = 'login', email = '', good = false) {
  if (view !== 'reset') endReset();
  const flows = {
    login: [
      '管理者登入',
      '登入後會保留這台裝置的登入狀態。共用裝置用完請按「登出」。',
      '登入管理後台',
    ],
    register: [
      '申請共同管理者',
      '驗證信箱後，主管理者會在 App 收到申請。核准後即可登入。',
      '註冊並寄送驗證信',
    ],
    forgot: [
      '忘記密碼',
      '輸入註冊信箱。請在這台裝置的同一個瀏覽器開啟最新的重設連結。',
      '寄送重設連結',
    ],
    resend: ['重寄驗證信', '適用於已註冊、尚未完成信箱驗證的申請人。', '重寄驗證信'],
    reset: ['設定新密碼', '更新後請用新密碼登入。重設密碼不會改變管理權限。', '更新密碼'],
  };
  const [title, sub, submit] = flows[view];
  const address = field(
    '電子郵件',
    textInput(
      'email',
      email,
      'email',
      'required maxlength="254" autocomplete="username" autocapitalize="none" placeholder="name@example.com"',
    ),
  );
  const form = `<form id="login-form">
    ${view === 'register' ? field('姓名', textInput('displayName', '', 'text', 'required maxlength="40" autocomplete="name" placeholder="供管理者核對身分"')) : ''}
    ${view === 'reset' ? `<strong>${E(resetClient?.session?.email)}</strong>` : address}
    ${view === 'login' ? passInput('password', '密碼', 'current-password') : ['register', 'reset'].includes(view) ? newFields() : ''}
    <button class="primary" type="submit">${submit} ${icon('arrow')}</button></form>`;
  app.innerHTML = `<div class="auth-top"><strong>ROBBIT <span>ENTERPRISE</span></strong>${help}</div>
  <main class="login-layout auth-${view}"><section class="login-art">
  <div class="kicker">ROBBIT　/　ENTERPRISE</div><img src="assets/logo.webp" alt="ROBBIT">
  <h2>從接單到收款</h2><p>管理預購、商品與客戶帳款</p></section>
  <section class="login-body"><div class="kicker">TEAM ACCESS　 /　 V${M.VERSION}</div>
  <h1>${title}</h1><p>${sub}</p>
  ${pendingInvite?'<div class="notice good">已收到週期邀請，請以共同管理者帳號登入後送出申請。</div>':''}
  ${config ? form : ''}
  <div role="status" aria-live="polite" id="login-info" class="${good ? 'positive' : ''}">${E(config ? message : '本站尚未完成雲端部署。請依操作手冊設定 GitHub Actions。')}</div>
  ${
    config
      ? `<div class="auth-links">${view === 'login' ? authJump('申請共同管理者', 'register') + authJump('忘記密碼？', 'forgot') : authJump('返回登入', 'login')}
  ${['register', 'login'].includes(view) ? authJump('重寄驗證信', 'resend') : ''}</div>`
      : ''
  }
  <p class="login-hint">客戶查帳請使用店家提供的專屬連結與查閱碼。</p></section></main>`;
  const f = $('#login-form');
  if (!f) return;
  window.scrollTo(0, 0);
  for (const b of app.querySelectorAll('[data-view]'))
    b.onclick = () => {
      if (!f.dataset.busy) loginScreen('', b.dataset.view, f.elements.email?.value.trim() || '');
    };
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (f.dataset.busy) return;
    const info = $('#login-info'),
      buttons = app.querySelectorAll('.login-body button');
    const fd = new FormData(f),
      address = val(fd, 'email');
    f.dataset.busy = '1';
    for (const button of buttons) button.disabled = true;
    info.className = '';
    info.textContent = '處理中…';
    let cl;
    try {
      cl = view === 'reset' ? resetClient : new Cloud(config.url, config.key);
      if (view === 'login') {
        const book = await cl.login(address, fd.get('password'));
        await enterBook(cl, book, false, () => f.isConnected);
        return;
      }
      let notice;
      if (view === 'register') {
        await A.register(
          cl,
          address,
          A.validatePassword(fd.get('password'), fd.get('again')),
          val(fd, 'displayName'),
        );
        notice =
          '若此信箱可註冊，請到信箱完成驗證，再等候管理者核准。已有帳號請直接登入或使用「忘記密碼」。';
      } else if (view === 'resend') {
        await A.resend(cl, address);
        notice = '若帳號尚待驗證，請至信箱查看最新的驗證信。';
      } else if (view === 'forgot') {
        await A.recover(cl, address);
        notice = '若此信箱已註冊，將收到重設連結。請在本瀏覽器開啟最新一封信，並檢查垃圾郵件。';
      } else {
        notice = await A.finishPassword(
          cl,
          A.validatePassword(fd.get('password'), fd.get('again')),
        );
      }
      if (f.isConnected) loginScreen(notice, 'login', address, true);
    } catch (e) {
      if (view === 'login') {
        Device.forget(cl);
        cl?.logout();
      }
      if (f.isConnected) {
        for (const el of f.querySelectorAll('input[type=password]')) el.value = '';
        info.textContent = e.message;
      }
    } finally {
      delete f.dataset.busy;
      for (const button of buttons) button.disabled = false;
    }
  };
}

let waitingForCloud = false;
async function enterBook(cl, book, restore = false, guard = () => true) {
  const rows = cl.role==='owner' ? await cl.list() : [];
  M.validate(book.state);
  let legacy = false;
  try {
    legacy = cl.role==='owner' && (await S.load()).state.cycles.some((w) => !w.demo);
  } catch {}
  if (!guard() || !Device.current(cl))
    throw Object.assign(Error('登入狀態已變更。'), { expired: true });
  const kept = restore || (await Device.remember(cl));
  if (!guard() || !Device.current(cl)) {
    Device.forget(cl);
    throw Object.assign(Error('登入狀態已變更。'), { expired: true });
  }
  legacyAvailable = legacy;
  cloud = cl;
  cl.onExpired = (why) => {
    if (cloud === cl) signOut(why || '登入已失效，請重新登入。');
  };
  cloudUser = cl.session.email;
  cloudRows = rows;
  links = book.links;
  state = book.state;
  meta = book.meta;
  if (!state.active && state.cycles.length) state.active = state.cycles[0].id;
  clearInterval(accessTimer);
  accessTimer = setInterval(checkAccess, 60000);
  presenceSession = M.uid();
  resetPresenceView();
  clearInterval(presenceTimer);
  // Keep the original server heartbeat independent of the roster display frequency.
  presenceTimer = setInterval(() => pollPresence(false), 30000);
  go('home');
  pollPresence(false);
  if(pendingInvite) showInviteRequest();
  if (!kept) notify('瀏覽器無法保留登入。請允許網站儲存資料，並使用一般瀏覽模式。');
}
async function reopen() {
  if (!config || cloud || resetClient) return;
  const cl = new Cloud(config.url, config.key);
  const tag = Device.deviceTag(cl);
  waitingForCloud = false;
  if (!tag) return loginScreen();
  app.innerHTML = '<div class="loading" role="status">正在確認管理權限並讀取帳本…</div>';
  const screen = app.firstElementChild;
  try {
    const book = await Device.resume(cl, tag);
    await enterBook(cl, book, true, () => screen.isConnected);
  } catch (e) {
    if (!screen.isConnected) return;
    if (e.expired || !Device.current(cl)) {
      Device.forget(cl, tag);
      return loginScreen(e.message);
    }
    waitingForCloud = true;
    app.innerHTML = `<div class="auth-top"><strong>ROBBIT <span>ENTERPRISE</span></strong>${help}</div><section class="panel reconnect">
    <h1>暫時無法讀取雲端帳本</h1><p>已保留這台裝置的登入。請確認連線後再試，無須重新輸入密碼。</p>
    <div class="actions"><button id="reconnect" class="primary">重新連線</button><button id="leave">登出</button></div></section>`;
    $('#reconnect').onclick = reopen;
    $('#leave').onclick = () => {
      waitingForCloud = false;
      Device.forget(cl, tag);
      cl.logout();
      loginScreen('已登出。', 'login', '', true);
    };
  }
}
function syncDevice() {
  if (cloud && !Device.current(cloud)) signOut('這台裝置已登出或切換帳號。');
  else if (waitingForCloud && config && !Device.deviceTag(new Cloud(config.url, config.key))) {
    waitingForCloud = false;
    loginScreen('這台裝置已登出。');
  }
}

async function startAccount() {
  if (!config) return loginScreen();
  let cl;
  try {
    cl = new Cloud(config.url, config.key);
    const flow = await A.handleReturn(cl);
    if (flow === 'reset') {
      resetClient = cl;
      resetTimer = setTimeout(() => {
        if (resetClient === cl) loginScreen('重設頁面已逾時，請重新申請。', 'forgot');
      }, 10 * 60000);
      loginScreen('', 'reset');
    } else if (flow === 'verified')
      loginScreen('信箱已驗證。新申請須由管理者核准後才能登入。', 'login', '', true);
    else await reopen();
  } catch (e) {
    cl?.logout();
    loginScreen(e.message);
  }
}

async function checkAccess() {
  syncDevice();
  const cl = cloud;
  if (!cl || document.hidden || !navigator.onLine) return;
  try {
    const { role } = await cl.rpc('rb_access');
    if (cl === cloud && role !== cl.role) return signOut('管理權限已變更，請聯絡主管理者或重新登入。');
    if(cl===cloud && role==='manager'){
      const info=await scopeCall(cl,'list');
      if(cl!==cloud||busy)return;
      const ids=new Set(info.grants.map(g=>g.cycle)), current=formal(state).cycles;
      if(current.some(x=>!ids.has(x.id))||(!dialog.open&&current.length!==ids.size)) {
        await refreshBook();
        notify('可存取的週期已更新。');
      }
    }
  } catch {
    // An HTTP permission denial is handled by onExpired. A transport error is retried.
  }
}
let roster = null,
  rosterVersion = 0;
const teamPages = () => (cloud ? [...pages, ['team', 'shield', '管理者']] : pages);
const reviewActions = { approve: '核准', reject: '拒絕', revoke: '停用', restore: '恢復權限' };
function presenceStatus() {
  if (!navigator.onLine || !presence || Date.now()-presence.received>90000)
    return '<p class="muted">在線狀態暫未確認，請確認連線或手動更新。</p>';
  const rows=presence.members, online=rows.filter(m=>m.online).length;
  return `<div class="presence-summary">${badge(online+' 人在線')}</div>
    ${online>1?'<div class="notice">目前有多位管理者在線。修改前建議先協調並重新整理帳本。</div>':''}
    <div class="presence-list">${rows.map(m=>`<div class="presence-row"><div class="presence-who"><strong>${E(m.name)}${m.self?'（你）':''}</strong><bdi class="muted">${E(m.email)}</bdi></div><span class="presence-status ${m.online?'is-online':'is-offline'}"><i></i>${m.online?'在線':'離線'}</span></div>`).join('')}</div>
    <p class="muted presence-help">最近確認：${E(stamp(presence.asOf))}</p>`;
}
function presencePanel() {
  return `<div class="panel-top"><h2>管理者在線狀態</h2></div>
    <div class="presence-controls">
      <label>自動更新間隔<select id="presence-interval">${presenceIntervals.map(n=>opt(n,n+' 秒'+(n===30?'（預設）':''),n===presenceRefreshSeconds)).join('')}</select></label>
      <button type="button" id="presence-refresh" data-act="presence-refresh" ${presenceViewRequest || !navigator.onLine?'disabled':''}>${presenceViewRequest?'更新中…':'立即更新'}</button>
    </div>
    <div id="presence-status-body" aria-live="polite" aria-busy="${!!presenceViewRequest}">${presenceStatus()}</div>
    <p class="muted presence-help">此裝置會記住更新間隔；管理者頁面開啟時自動更新。前景 App 每 30 秒送出在線訊號，90 秒未收到訊號即視為離線（背景頁籤可能離線）。在線不代表正在編輯。</p>`;
}
function updatePresencePanel() {
  const body=$('#presence-status-body'), button=$('#presence-refresh');
  if(body) {
    body.innerHTML=presenceStatus();
    body.setAttribute('aria-busy', String(!!presenceViewRequest));
  }
  if(button) {
    button.disabled=!!presenceViewRequest || !navigator.onLine;
    button.textContent=presenceViewRequest?'更新中…':'立即更新';
  }
}
function schedulePresenceRefresh() {
  clearInterval(presenceRefreshTimer);
  if(cloud && page==='team')
    presenceRefreshTimer=setInterval(()=>pollPresence(true),presenceRefreshSeconds*1000);
}
function setPresenceInterval(value) {
  const seconds=Number(value);
  if(!presenceIntervals.includes(seconds)) return;
  presenceRefreshSeconds=seconds;
  try {localStorage.setItem(presencePreferenceKey,String(seconds));} catch {}
  schedulePresenceRefresh();
  pollPresence(true);
}
async function refreshPresenceNow() {
  if(!cloud || page!=='team') return;
  schedulePresenceRefresh();
  await pollPresence(true);
}
async function pollPresence(publish = true) {
  const cl=cloud, session=presenceSession, epoch=presenceEpoch;
  if(!cl||!session||document.hidden||!navigator.onLine) return;
  publish=publish && page==='team';
  const valid=()=>cl===cloud && session===presenceSession && epoch===presenceEpoch && navigator.onLine;
  // Manual refresh, auto-refresh and heartbeat may share a single in-flight RPC.
  let request=cl.presencePending;
  if(!request || request.session!==session || request.epoch!==epoch) {
    request={session,epoch};
    cl.presencePending=request;
    request.promise=(async()=>{
      try {
        const result=await cl.rpc('rb_presence',{p_session:session,p_online:true});
        if(!Array.isArray(result.members) || !Number.isFinite(Date.parse(result.asOf))) throw Error('在線狀態格式錯誤');
        return {...result,received:Date.now()};
      } catch {return null;}
    })();
    request.promise.finally(()=>{if(cl.presencePending===request) cl.presencePending=null;});
  }
  if(!publish) return request.promise;
  presenceViewRequest=request;
  updatePresencePanel();
  const result=await request.promise;
  if(valid() && presenceViewRequest===request) {
    presenceViewRequest=null;
    presence=result;
    updatePresencePanel();
  }
}
function resumePresence() {
  if(document.hidden || !navigator.onLine) return;
  schedulePresenceRefresh();
  pollPresence(page==='team');
}
// Member handles are issued by rb_team. PostgreSQL checks every action and identity.
let pendingInvite='',editingScope='';
function scopeCall(client,action,params={}) {
  return client.rpc('rb_scope',{p_action:action,p_cycle:null,p_member:null,p_ticket:null,p_code:null,...params});
}
function inviteCode(value) {
  let raw=String(value).trim();
  if(raw.includes('#')){
    try {raw=new URLSearchParams(new URL(raw).hash.slice(1)).get('invite')||'';}
    catch {return '';}
  }
  raw=raw.replace(/[-\s]/g,'').toLowerCase();
  return /^[a-f0-9]{32}$/.test(raw)?raw:'';
}
function takeInvite(){
  if(!config||!location.hash.startsWith('#invite='))return false;
  pendingInvite=inviteCode(location.href);
  history.replaceState(null,'',location.pathname+location.search);
  if(!pendingInvite)notify('邀請格式錯誤，請重新開啟完整連結。');
  else if(cloud)showInviteRequest();
  else if($('#login-info'))$('#login-info').textContent='已收到週期邀請，請以共同管理者帳號登入後送出申請。';
  return true;
}
function showInviteRequest(){
  const cl=cloud,code=pendingInvite;
  pendingInvite='';
  if(cl?.role!=='manager')return notify('主管理者已可存取全部週期。');
  modal('申請存取權限','<p>申請帳號　<bdi>'+E(cloudUser)+'</bdi></p>'+
    field('邀請碼或專屬連結',textInput('invitation',code,'text','required autocomplete="off" autocapitalize="off"'))+
    '<p class="muted">送出後由主管理者審核，核准前不會顯示週期資料。</p>',async fd=>{
      const code=inviteCode(fd.get('invitation'));
      if(!code)throw Error('請輸入完整的 32 碼邀請碼或邀請連結。');
      const answer=await scopeCall(cl,'apply',{p_code:code});
      if(cloud!==cl)return;
      dialog.close();
      if(answer.state==='granted'){await refreshBook();notify('已擁有此週期權限。');return;}
      go('team');notify('申請已送出，請等待主管理者核准。');
    },'送出申請');
}
const grantSource={created:'自行建立',assigned:'直接指派',approved:'申請核准'};
function accessPanel(){
  const info=roster.scope, xs=state.cycles.filter(x=>!x.demo);
  if(cloud.role==='manager'){
    return `<section class="panel team-panel" id="scope-panel"><div class="panel-top"><h2>我的週期</h2>${btn('申請存取權限','scope-apply','','primary')}</div>
      ${xs.map(x=>`<div class="rowline"><strong>${E(x.name)}</strong>${badge(grantSource[info.grants.find(g=>g.cycle===x.id)?.origin]||'可編輯')}</div>`).join('')||'<p>尚無正式週期。可自行建立或向主管理者申請。</p>'}
      <h3>待審核的週期申請（${info.pending.length}）</h3>
      ${info.pending.map(r=>`<div class="rowline"><span>${E(stamp(r.sent))} 送出</span>${badge('等待核准','warn')}</div>`).join('')}
      <p class="muted">核准後按「重新整理」即可查看。已拒絕或邀請失效的申請會移除。</p></section>`;
  }
  return `<section class="panel" id="scope-panel"><div class="panel-top"><h2>週期權限</h2>${badge(info.pending.length+' 件待審核',info.pending.length?'warn':'')}</div>
    ${info.pending.map(r=>`<div class="rowline scope-review"><div><strong>${E(find(xs,r.cycle)?.name||'請重新整理帳本')}</strong><br>${E(r.name)} · <bdi>${E(r.email)}</bdi><div class="muted">${E(stamp(r.sent))}</div></div><div class="actions">${btn('拒絕申請','scope-reject',r.ticket,'small danger')}${btn('核准存取','scope-approve',r.ticket,'small primary')}</div></div>`).join('')}
    ${xs.map(x=>`<div class="rowline"><div><strong>${E(x.name)}</strong><div class="muted">${E(x.start)} ～ ${E(x.end)} · ${info.grants.filter(g=>g.cycle===x.id).length} 位成員</div></div>${btn('管理權限','scope-edit',x.id,'small')}</div>`).join('')||'<p>請先建立正式週期。</p>'}
    <p class="muted">核准帳號後，再指定可編輯的週期。升級前建立的週期請逐一指派。</p></section>`;
}
function scopeEditor(id){
  const info=roster.scope,x=find(state.cycles,id);
  if(!x||x.demo||cloud.role!=='owner')throw Error('請重新整理後再試。');
  const inv=info.invites.find(i=>i.cycle===id);
  const rows=roster.members.filter(m=>m.state==='approved'||info.grants.some(g=>g.member===m.request&&g.cycle===id));
  editingScope=id;
  modal('管理週期權限',`<div id="scope-editor"><h3>${E(x.name)}</h3><p class="muted">${E(x.start)} ～ ${E(x.end)} · 主管理者永遠可存取</p>
    <h3>邀請申請</h3><p>${inv?'邀請有效至 '+E(stamp(inv.expires)):'新邀請 7 天內有效，可供多位成員申請。'} 核准後才可存取。</p>
    <div class="actions">${btn(inv?'重新產生邀請':'產生邀請','scope-invite',id,'primary')}${inv?btn('停用邀請','scope-close',id,'danger'):''}</div>
    <h3>共同管理者</h3>
    ${rows.map(m=>{
      const grant=info.grants.find(g=>g.cycle===id&&g.member===m.request);
      const label=m.state!=='approved'?'帳號停用':!m.valid?'身分待確認':grant?grantSource[grant.origin]:'尚未授權';
      return `<div class="rowline"><div><strong>${E(m.name)}</strong> ${badge(label)}<br><bdi>${E(m.email)}</bdi></div>${grant?btn('撤銷權限','scope-remove',m.request,'small danger'):m.valid?btn('指派編輯權','scope-assign',m.request,'small'):''}</div>`;
    }).join('')||'<p>尚無已核准成員。</p>'}
    <p class="muted">編輯權包含客戶、訂單、財務、匯出及客戶分享。只有主管理者與有權限的建立者可刪除整個週期。</p></div>`);
}
async function changeScope(action,id){
  const cl=cloud;
  if(cl?.role!=='owner')throw Error('只有主管理者可管理週期權限。');
  const info=roster.scope;
  if(action==='edit')return scopeEditor(id);
  const request=['approve','reject'].includes(action)?info.pending.find(r=>r.ticket===id):null;
  const member=['assign','remove'].includes(action)?roster.members.find(m=>m.request===id):null;
  const cy=request?.cycle||(member?editingScope:id);
  const x=find(state.cycles,cy);
  if(!x||x.demo)throw Error('請先重新整理帳本。');
  const params=request?{p_ticket:id}:member?{p_cycle:cy,p_member:id}:{p_cycle:cy};
  const who=request?.email||member?.email||'';
  const prompts={approve:'核准存取',reject:'拒絕申請',assign:'指派編輯權',remove:'撤銷編輯權並停用此成員在本週期發出的新版客戶分享',close:'停用邀請並取消待審申請',invite:'重新產生邀請並取消舊碼及待審申請'};
  if((action!=='invite'||info.invites.some(i=>i.cycle===cy))&&!confirm(prompts[action]+'？\n'+x.name+'\n'+who))return;
  const answer=await scopeCall(cl,action,params);
  if(cl!==cloud)return;
  dialog.close();
  if(['assign','remove','approve'].includes(action))await refreshBook();
  if(cl!==cloud||page!=='team')return;
  await loadTeam();
  if(cl!==cloud||page!=='team'||!roster)return;
  if(action==='invite'){
    const url=new URL('./',location.href);
    url.hash='invite='+answer.code;
    modal('分享週期邀請',`<div id="invitation-result"><h3>${E(x.name)}</h3><p>有效至 ${E(stamp(answer.expires))}。任選一種方式傳給共同管理者。</p>
      ${field('邀請碼',`<div class="copy-row"><input id="invite-code" readonly value="${E(answer.code)}">${btn('複製邀請碼','copy-field','invite-code')}</div>`)}
      ${field('專屬連結',`<div class="copy-row"><input id="invite-url" readonly value="${E(url.href)}">${btn('複製連結','copy-field','invite-url')}</div>`)}
      <p id="copy-status" role="status"></p><p class="muted">關閉後無法再次查看原碼。重新產生會取消舊邀請及待審申請。</p></div>`);
  }else{
    if(member||action==='close')scopeEditor(cy);
    notify('週期權限已更新');
  }
}

function team() {
  const owner = cloud.role === 'owner';
  const head = heading(
    '管理者與帳號',
    '主管理者管理帳號及週期權限。共同管理者可建立週期或申請存取。',
    btn('更新名單', 'team-refresh'),
  );
  const self = `<section class="panel account-card"><div class="account-summary"><span class="account-symbol">${icon('shield')}</span><div><div class="kicker">我的帳號　·　${roleName()}</div><strong>${E(cloudUser)}</strong></div></div>
      <div class="actions">${btn('修改密碼', 'change-password')}${btn('登出', 'cloud-logout', '', 'ghost')}</div></section>`;
  const onlinePanel = `<section class="panel" id="presence-panel">${presencePanel()}</section>`;
  if (!roster)
    return (
      head +
      self + onlinePanel +
      '<div class="panel" role="status" id="team-loading">正在讀取申請與成員名單…</div>'
    );
  if(!owner)return head+self+accessPanel()+onlinePanel;
  const entry = (m) => {
    const action = (key, cl = '') =>
      btn(reviewActions[key], 'team-' + key, m.request, 'small ' + cl);
    const labels = {
      approved: '共同管理者',
      rejected: '未通過',
      revoked: '已停用',
      pending: '待審核',
    };
    const title = m.state === 'pending' ? '申請' : '審核';
    const audit = title + '於 ' + stamp(m.decidedAt || m.requestedAt);
    let actions = '';
    if (m.state === 'pending')
      actions = action('reject', 'danger') + (m.valid ? action('approve', 'primary') : '');
    else if (owner && m.state === 'approved') actions = action('revoke', 'danger');
    else if (owner && m.valid) actions = action('restore');
    return `<div class="team-row" data-member="${E(m.request)}">
      <div class="team-who"><div><strong dir="auto">${E(m.name)}</strong> ${badge(m.valid ? labels[m.state] : '請核對身分', m.valid && m.state === 'approved' ? '' : 'warn')}${m.self ? '　（你）' : ''}</div>
      <bdi>${E(m.email)}</bdi><small>${E(audit)}${m.reviewer ? '　·　' + E(m.reviewer) : ''}</small></div>
      <div class="actions">${m.self ? '' : actions}</div></div>`;
  };
  const rows = roster.members;
  const pending = rows.filter((m) => m.state === 'pending'),
    active = rows.filter((m) => m.state === 'approved'),
    closed = rows.filter((m) => ['revoked', 'rejected'].includes(m.state));
  return (
    head +
    self + accessPanel() + onlinePanel +
    `<section class="panel team-panel"><div class="panel-top"><h2>待審核 ${badge(String(pending.length), 'warn')}</h2><span class="muted">僅列出已驗證信箱的申請</span></div>
    ${pending.length ? '<p class="review-note">請透過其他管道核對完整信箱。姓名由申請人填寫，核准帳號後仍需另外授權週期。</p>' + pending.map(entry).join('') : '<p class="muted">目前沒有待審核申請。</p>'}</section>
    <section class="panel team-panel"><div class="panel-top"><h2>管理成員 ${badge(String(active.length + 1))}</h2><span class="muted">主管理者可停用或恢復共同管理者</span></div>
      <div class="team-row"><div class="team-who"><div>${badge('主管理者')}${owner ? '　（你）' : ''}</div><bdi>${E(roster.owner)}</bdi></div></div>
      ${active.map(entry).join('')}</section>
    ${closed.length ? `<section class="panel team-panel"><h2>未通過與已停用</h2>${closed.map(entry).join('')}</section>` : ''}`
  );
}
async function loadTeam() {
  const cl = cloud,
    ticket = ++rosterVersion;
  if (!isManager(cl)) return;
  try {
    const [result,scope] = await Promise.all([cl.rpc('rb_team'),scopeCall(cl,'list')]);
    if (cloud !== cl || ticket !== rosterVersion || page !== 'team') return;
    roster = {...result,scope};
    $('#content').innerHTML = team();
    pollPresence();
  } catch (e) {
    if (cloud === cl && ticket === rosterVersion && page === 'team') {
      roster = null;
      $('#content').innerHTML = team();
      $('#team-loading').textContent = e.message + ' 請按「更新名單」重試。';
    }
  }
}
function decideMember(action, id) {
  const cl = cloud,
    m = roster?.members.find((x) => x.request === id);
  if (!m || m.self || !Object.hasOwn(reviewActions, action)) throw Error('請先更新名單。');
  const positive = ['restore', 'approve'].includes(action);
  const word = reviewActions[action];
  const notice = positive
    ? '可自行建立週期。新帳號須另行指派週期，恢復帳號會重新啟用原有週期權限。'
    : action === 'revoke'
      ? '停用後，系統會拒絕這個帳號的後續帳本請求。此帳號在新版發行的客戶分享會失效，原週期權限保留至恢復。'
      : '對方將無法登入帳本。若日後要開放權限，須由主管理者恢復。';
  modal(
    word + '管理權限',
    `<div class="team-confirm"><div class="kicker">請核對申請人</div><h3 dir="auto">${E(m.name)}</h3><bdi>${E(m.email)}</bdi></div>
    <p class="review-note">${notice}</p>`,
    async () => {
      await cl.rpc('rb_review', { p_request: id, p_action: action });
      if (cloud !== cl) return;
      dialog.close();
      await loadTeam();
      if (cloud === cl) notify('已' + word);
    },
    '確認' + word,
  );
}
function changeMyPassword() {
  const cl = cloud;
  modal(
    '修改密碼',
    `<div class="password-edit"><div class="muted">${E(cloudUser)}　·　僅修改自己的密碼</div>
  ${passInput('current', '目前密碼', 'current-password')}${newFields()}
  <div class="muted">更新後本機會自動重新驗證。若忘記目前密碼，請登出後使用「忘記密碼」。</div></div>`,
    async (fd) => {
      const current = fd.get('current'),
        next = A.validatePassword(fd.get('password'), fd.get('again'), current);
      try {
        const email = cl.session.email;
        const result = await A.changePassword(cl, current, next);
        if (cloud !== cl) return;
        const fresh = new Cloud(config.url, config.key);
        try {
          const book = await fresh.login(email, next);
          if (cloud !== cl) {
            fresh.logout();
            return;
          }
          await enterBook(fresh, book, false, () => cloud === cl);
          cl.onExpired = null;
          Device.forget(cl);
          cl.logout();
          notify(
            result.includes('未能')
              ? '密碼已更新。請在其他裝置確認登入狀態。'
              : '密碼已更新，本機已重新驗證。',
          );
        } catch {
          fresh.logout();
          if (cloud === cl) signOut('密碼已更新，請用新密碼重新登入。', true);
        }
      } catch (e) {
        if (cloud === cl) dialog.querySelector('input[name=current]').value = '';
        throw e;
      }
    },
    '更新密碼',
  );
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
    const [fresh, rows] = await Promise.all([cl.rpc('rb_open'), cl.role==='owner'?cl.list():[]]);
    if (cl !== cloud) return;
    const data = M.validate(fresh.state);
    data.cycles.push(
      ...state.cycles.filter((x) => x.demo && !data.cycles.some((z) => z.id === x.id)),
    );
    if (data.cycles.some((x) => x.id === active)) data.active = active;
    if (!data.active) data.active = data.cycles[0]?.id || null;
    state = data;
    links = fresh.links;
    meta = fresh.meta;
    cloudRows = rows;
    roster=null;rosterVersion++;
    if (dialog.open) dialog.close();
    render();
    notify('已重新讀取雲端帳本');
  } finally {
    busy = false;
  }
}
function authorizationPanel() {
  const rows = links.filter((l) => Date.parse(l.expiresAt) > Date.now());
  return `<section class="panel"><div class="panel-top"><h2>有效分享 · 可見週期</h2>${badge(rows.length + ' 份')}</div>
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
    <p class="muted">僅顯示本人訂單、成交單價、折扣、運費、出貨狀態及還款。支出、其他客戶、電話、定價類別與內部備註均不提供。</p>`,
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
    $('#copy-status').textContent = id==='invite-code'?'已複製邀請碼':id === 'share-code' ? '已複製查閱碼' : '已複製專屬連結';
  } catch {
    if ($('#copy-status')) $('#copy-status').textContent = '請長按或按 Ctrl+C 複製已選取文字。';
  }
}
function accountSettings() {
  if(cloud.role==='manager')return heading('我的備份與分享','僅包含有權存取的正式週期',btn('登出','cloud-logout'))+
    `<section class="panel"><h2>${E(cloudUser)}</h2><p>編輯時自動儲存至雲端。整本快照與還原由主管理者操作。</p>
    <div class="actions">${btn('下載可見週期備份','backup','','primary')}${btn('申請存取權限','scope-apply')}${btn('修改密碼','change-password')}</div></section>`+authorizationPanel()+appSettings();
  return (
    heading(
      '雲端帳本與備份',
      '管理登入、客戶授權及資料還原',
      btn('登出', 'cloud-logout', '', 'danger'),
    ) +
    `<section class="panel"><div class="panel-top"><h2>${E(cloudUser)}</h2>${badge(roleName())}</div><div class="actions">${btn('管理者與審核', 'nav', 'team')}${btn('修改密碼', 'change-password')}</div>
    <p class="muted">帳本版本 ${meta.revision}　·　${E(stamp(meta.updatedAt))}　·　正式週期儲存成功後，客戶即可重新整理查閱。</p>
    <div class="actions">${btn('下載完整備份', 'backup', '', 'primary')}${btn('選擇 JSON 還原', 'restore')}${legacyAvailable ? btn('下載此裝置舊資料', 'legacy') : ''}</div>
    <input type="file" id="restore-input" accept=".json,application/json" hidden>
    <p class="muted">雲端與下載備份均排除示範週期。還原將替換全部正式週期、建立還原前快照並清除週期授權、邀請及分享。</p></section>
    ${authorizationPanel()}
    <section class="panel"><div class="panel-top"><h2>雲端快照</h2>${btn('建立雲端備份', 'cloud-backup', '', 'primary')}</div>
    <p class="muted">顯示最近 100 筆，含主管理者先前的備份。快照可還原至雲端帳本。</p>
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
  if (p === 'team' && !cloud) return;
  if (p !== page || p === 'team') {
    roster = null;
    rosterVersion++;
  }
  page = p;
  query = '';
  orderFilter = 'all';
  shippingFilter = 'all';
  dateFrom = '';
  dateTo = '';
  productFilter = 'all';
  render();
  schedulePresenceRefresh();
  if(page==='team') pollPresence(true);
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
    : teamPages();
  return (
    selected
      .map(
        ([id, g, name]) =>
          `<button type="button" data-act="nav" data-id="${id}" class="${page === id ? 'active' : ''}" ${page === id ? 'aria-current="page"' : ''}><span class="nav-icon">${icon(g)}</span><span>${name}</span></button>`,
      )
      .join('') +
    (mobile
      ? `<button type="button" data-act="more" class="${['customers', 'cycles', 'settings', 'team'].includes(page) ? 'active' : ''}"><span class="nav-icon">${icon('more')}</span><span>更多</span></button>`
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
function quickSaveIcon() {
  const label = cloud?.role==='manager' ? '下載可見週期 JSON' : cloud ? '保存至雲端' : '保存至本機';
  const tip = cloud?.role==='manager' ? '雲端自動儲存，下載可見週期 JSON' : cloud ? '建立全部正式週期的雲端快照' : '下載全部本機週期的 JSON 備份';
  return `<button type="button" class="save-quick" data-act="quick-save" aria-label="${label}" title="${label} · ${tip}">${icon('save')}</button>`;
}
async function saveNow() {
  if (busy) throw Error('正在保存，請稍候。');
  busy = true;
  const cl = cloud;
  try {
    if (!cl) {
      if (config) throw Error('請先登入管理者帳號。');
      await localBackup();
      notify('已送出本機備份下載，請到下載項目確認 JSON 檔。');
      return;
    }
    if (!navigator.onLine) throw Error('目前離線，連線後才能保存雲端快照。');
    if(cl.role==='manager'){await localBackup();if(cl===cloud)notify('已下載可存取週期的 JSON 備份。');return;}
    const count = formal(state).cycles.length;
    if (!count && c()?.demo) throw Error('目前只有示範週期，雲端快照只保存正式資料。');
    const label = '整本保存 · ' + stamp(new Date()) + ' · 版本 ' + meta.revision;
    const id = await cl.backup(label, meta.revision);
    if (cl !== cloud) return;
    cloudRows = [{ id, label, created_at: new Date().toISOString() }, ...cloudRows].slice(0, 100);
    if (page === 'settings') render();
    notify('已保存至雲端 · ' + count + ' 個正式週期，可在「備份 → 雲端快照」查看。');
  } finally {
    busy = false;
  }
}

function render() {
  if (!cloud && (config || !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)))
    return;
  let x = c();
  app.innerHTML = `<div class="app-shell"><aside class="sidebar"><div class="brand"><img src="assets/logo.webp" alt="ROBBIT Logo"><div><strong>ROBBIT<br>ENTERPRISE</strong><small>${cloud ? roleName() : '本機版'}</small></div></div><nav class="nav">${nav()}</nav><div class="side-foot"><div class="local-status"><i></i> ${cloud ? '雲端帳本 · ' + meta.revision : '本機資料庫'}</div><div>V${M.VERSION} · ${navigator.onLine ? '連線中' : '離線模式'}</div>${cloud ? btn('登出', 'cloud-logout', '', 'small ghost') : btn('檢查更新', 'update', '', 'small ghost')}</div></aside><main class="main"><div class="mobile-brand"><img src="assets/logo.webp" alt=""><strong>ROBBIT ENTERPRISE</strong><span class="local-status"><i></i>${navigator.onLine ? (cloud ? '雲端' : '本機') : '離線'}</span>${quickSaveIcon()}${help}</div><header class="top"><div class="cycle-control"><span class="eyebrow">目前營運週期</span><select id="cycle-picker" aria-label="切換週期">${state.cycles.length ? '' : opt('', '尚未建立週期', true)}${state.cycles.map((q) => opt(q.id, (q.demo ? '[示範] ' : '') + q.name + (q.closed ? '（封存）' : ''), q.id === state.active)).join('')}</select></div><div class="top-actions">${x ? cycleBadge(x) : ''}${btn('+ 週期', 'cycle-new', '', 'small')}${cloud ? btn('重新整理', 'refresh', '', 'small refresh-top') : ''}${quickSaveIcon()}${btn(icon('settings') + '<span class="sr-only">備份設定</span>', 'nav', 'settings', 'icon-btn')}${help}</div></header>${x?.demo ? `<div class="demo-banner"><span><strong>示範模式</strong> · 以下皆為虛構測試資料，與正式週期分開。</span>${btn('移除示範', 'demo-delete', x.id, 'small')}</div>` : ''}${cloud && !navigator.onLine ? '<div class="notice">目前離線，無法寫入雲端。連線後請重新整理。</div>' : ''}<div id="content"></div></main><nav class="mobile-nav" aria-label="主選單">${nav(true)}</nav></div>`;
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
  content.innerHTML = { home, products, orders, customers, finance, cycles, settings, team }[
    page
  ]();
  if (page === 'team' && !roster) loadTeam();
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
    if (page === 'products' && productFilter !== 'all') fits = fits && (productFilter==='bundle'?el.dataset.kind==='bundle':el.dataset.inventory === productFilter);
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
function hotRankStatus(x){
  return '顯示 '+M.hotRank(x,hotRankCount).length+' / '+M.productReport(x).length+' 項有銷售商品 · 依品項銷售額排序';
}
function hotRankRows(x){
  const rows=M.hotRank(x,hotRankCount);
  return rows.length?rows.map((t,i)=>`<div class="rowline hot-rank-row"><div class="rank">${i+1}</div><div class="hot-rank-name"><strong>${E(t.name)}</strong><div class="muted">${t.qty} 件</div><div class="bar"><span style="width:${rows[0].revenue?(t.revenue/rows[0].revenue)*100:0}%"></span></div></div><strong>${F(t.revenue)}</strong></div>`).join(''):empty('尚無銷售紀錄','新增訂單後即可查看熱銷排名。');
}
function hotRankPanel(x){
  return `<section class="panel hot-rank-panel"><div class="panel-top"><h2>熱銷商品</h2>${btn('商品管理','nav','products','small ghost')}</div><div class="hot-rank-controls"><label for="hot-rank-limit">顯示前幾名</label><input id="hot-rank-limit" type="number" min="1" max="100000" step="1" inputmode="numeric" value="${hotRankCount==='all'?'':hotRankCount}" placeholder="全部"><button type="button" id="hot-rank-all" class="small" data-act="hot-rank-all" aria-pressed="${hotRankCount==='all'}">全部</button></div><p class="muted" id="hot-rank-status" aria-live="polite">${hotRankStatus(x)}</p><div id="hot-rank-list">${hotRankRows(x)}</div></section>`;
}
function home() {
  let x = c();
  if (!x)
    return (
      heading('營運總覽', '建立週期，即可開始營運管理',cloud?.role==='manager'?btn('申請存取權限','scope-apply','','primary'):'') +
      `<section class="hero onboarding"><div><span class="eyebrow">ROBBIT ENTERPRISE</span><h2>開始你的第一個銷售活動</h2><p>建立週期、商品與價格，接著登記訂單及收款。</p><div class="actions">${btn(icon('plus') + ' 建立第一個週期', 'cycle-new', '', 'primary')}${btn('體驗示範週期', 'demo-new', '', 'outline')}</div></div><img src="assets/logo.webp" alt="ROBBIT 品牌 Logo"></section><div class="grid2"><section class="panel"><h2>第一次使用</h2><ol class="setup-list"><li>建立營運週期及期間</li><li>載入參考商品或自行建立商品</li><li>輸入價格、庫存與客戶</li><li>建立訂單並登記收款</li></ol></section><section class="panel"><h2>資料備份</h2><p class="muted">${cloud ? '可還原原有 JSON 或雲端快照。此操作會取代全部正式週期。' : '本機自動儲存，請定期下載 JSON。正式雲端版可分享對帳單。'}</p>${btn('前往備份管理', 'nav', 'settings')} ${cloud && legacyAvailable ? btn('下載此裝置舊資料', 'legacy') : ''}</section></div>`
    );
  let s = M.summary(x),
    u = M.customerReport(x).filter((t) => t.unpaid > 0),
    ratio = s.revenue ? Math.min(100, (s.receipts / s.revenue) * 100) : 0,
    t = M.tasks(x);
  return (
    heading(
      '營運總覽',
      E(x.start) + ' ～ ' + E(x.end) + '　·　' + s.orders + ' 筆訂單　·　' + s.units + ' 件商品',
      btn('客戶對帳', 'nav', 'customers') + btn('匯出商品訂購量', 'export', 'product-quantities') +
        (x.closed ? '' : btn(icon('plus') + ' 新增訂單', 'order-new', '', 'primary')),
    ) +
    `<div class="hero summary-strip"><div><span>${E(x.name)}</span><strong>${x.closed ? '週期已封存' : t.collect === 0 && t.ship === 0 ? '目前沒有待收款或待出貨訂單' : '待收款 ' + t.collect + ' 筆，待出貨 ' + t.ship + ' 筆'}</strong></div><div class="actions">${btn('查看全部訂單 ' + icon('arrow'), 'nav', 'orders', 'hero-btn')}${x.closed ? '' : btn('建立商品', 'product-new', '', 'hero-secondary')}</div></div>` +
    `<div class="metrics">${metric('銷售營收', F(s.revenue), '含運費、扣除折扣', '', 'chart')}${metric('已收款', F(s.receipts), '實收款項', 'green', 'wallet')}${metric('應收帳款', F(s.receivable), u.length + ' 位客戶待收', 'red', 'clock')}${metric('收支結餘', F(s.net), '銷售收入 − 已登記支出', s.net < 0 ? 'red' : 'green', 'chart')}</div>` +
    `<section class="panel task-panel"><div class="panel-top"><h2>營運待辦</h2></div><div class="task-grid">${actionTile('待收款', t.collect, '未收／部分收款', 'wallet', 'task-orders', 'collect', 'warm')}${actionTile('待出貨', t.ship, '未出貨／部分交付', 'truck', 'task-orders', 'ship')}</div></section>` +
    inventoryOverview(x) +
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
    `<div class="grid2 bottom-grid">${hotRankPanel(x)}<section class="panel"><div class="panel-top"><h2>近期訂單</h2>${btn('全部訂單', 'nav', 'orders', 'small ghost')}</div>${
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
function componentText(x,parts) {
  return (parts||[]).map(r=>(find(x.products,r.productId)?.name||'商品')+' × '+r.qty).join('、');
}
function stockText(n) { return n===null?'不限':String(n); }
function inventoryOverview(x) {
  const tracked = x.products.filter(p=>M.stockManaged(x,p));
  return `<section class="panel inventory-overview"><div class="panel-top"><div><h2>庫存追蹤</h2><p class="muted">單品扣除單售＋組合用量；組合依成分在庫計算可組合數</p></div>${btn('商品管理','task-products','tracked','small ghost')}</div>
    ${tracked.length ? `<div class="inventory-grid">${tracked.map(p => {
      const bundle=M.isBundle(p);
      return `<div class="inventory-item"><div class="inventory-title"><strong>${E(p.name)}</strong><span class="muted">${E(p.unit || '')}</span></div><div class="inventory-count"><span>${bundle?'可組合':'在庫'}</span><strong>${M.stock(x,p)}</strong><span>${bundle?'組':'件'}</span></div><div class="muted inventory-sub">${bundle?'依成分庫存 · 已售 '+M.soldQty(x,p)+' 組':'總庫存 '+M.totalStock(x,p)+'　已用 '+M.orderedQty(x,p)+'（組合 '+M.componentQty(x,p)+'）'}</div>${bundle?btn('查看組成','bundle-detail',p.id,'small ghost'):btn(x.closed?'庫存紀錄':'維護庫存','inventory-manage',p.id,'small ghost')}</div>`;
    }).join('')}</div>` : empty('目前沒有需要庫存管理的商品','可在商品編輯中啟用庫存管理。')}</section>`;
}
function bundleDetail(id) {
  const x=requireCycle(),p=find(x.products,id);
  if(!p||!M.isBundle(p)) throw Error('商品未設定組成');
  const limits=M.bundleLimits(x,p);
  modal('組合商品 · '+E(p.name),
    `<div class="inventory-stats"><div><span>目前可組合</span><strong>${stockText(M.stock(x,p))}</strong></div><div><span>已售組數</span><strong>${M.soldQty(x,p)}</strong></div></div><p class="muted">每組消耗下列成分；所有組合與單售共用成分庫存。可組合數不是預留量，其他訂單會連動更新。</p>${table(['組成商品','每組用量','目前在庫','可供組數'],limits.map(r=>tr(td(E(r.name)),td(r.qty),td(stockText(r.available)),td(stockText(r.sets)))))}<p class="muted">未管理庫存的成分不限制組數。請到成分商品維護庫存。</p>`,
    null);
}
function inventoryModal(id) {
  const x = requireCycle(), p = find(x.products,id);
  if (!p || M.isBundle(p) || !M.tracksStock(p)) throw Error('此商品未啟用單品庫存管理');
  const receipts = M.inventory(x,p).receipts.sort((a,b)=>b.date.localeCompare(a.date));
  const sold = M.orderedQty(x,p), readonly = x.closed;
  const row = (r) => `<div class="inventory-entry" data-receipt-id="${E(r.id)}">
    ${field('進貨日期',textInput('receiptDate',r.date,'date',readonly?'disabled':'required'))}
    ${field('數量',textInput('receiptQty',r.qty,'number',readonly?'disabled':'required min="1" max="1000000" step="1"'))}
    ${field('備註',textInput('receiptNote',r.note,'text',readonly?'disabled':'maxlength="2000"'),'inventory-note')}
    ${readonly?'':'<button type="button" class="small danger ghost receipt-remove">移除</button>'}
  </div>`;
  const form = modal('庫存紀錄 · '+E(p.name),
    `<div class="inventory-stats"><div><span>總庫存</span><strong id="inv-total">${M.totalStock(x,p)}</strong></div><div><span>已使用（單售＋組合）</span><strong>${sold}</strong></div><div><span>在庫</span><strong id="inv-available">${M.stock(x,p)}</strong></div></div>
     <p class="muted">單售 ${M.directQty(x,p)} 件 · 組合用量 ${M.componentQty(x,p)} 件。</p><p class="muted">扣除所有未取消訂單（含未付款及未出貨）的單售及組合用量。僅登記實際已收貨數量；進貨數量不會自動產生財務支出。</p>
     <div class="panel-top"><h3>分批進貨紀錄</h3>${readonly?'':'<button type="button" class="small primary" id="receipt-add">＋ 新增進貨</button>'}</div>
     <div id="inventory-receipts">${receipts.map(row).join('')}</div><p class="muted" id="receipt-empty" ${receipts.length?'hidden':''}>尚無進貨紀錄。</p>`,
    readonly?null:async(fd,form)=>{
      const rows=[...form.querySelectorAll('.inventory-entry')].map(el=>({
        id:el.dataset.receiptId,date:el.querySelector('[name=receiptDate]').value,
        qty:M.quantity(el.querySelector('[name=receiptQty]').value),
        note:el.querySelector('[name=receiptNote]').value.trim()
      }));
      const fields=M.inventoryFields(true,rows);
      await commit((s,w)=>Object.assign(find(w.products,id),fields));
    });
  if (readonly) return;
  const list=form.querySelector('#inventory-receipts');
  function calculate() {
    const rows=[...list.querySelectorAll('.inventory-entry')];
    const total=rows.reduce((sum,el)=>sum+(Number(el.querySelector('[name=receiptQty]').value)||0),0);
    form.querySelector('#inv-total').textContent=total;
    form.querySelector('#inv-available').textContent=total-sold;
    form.querySelector('#receipt-empty').hidden=rows.length!==0;
  }
  form.querySelector('#receipt-add').onclick=()=>{
    list.insertAdjacentHTML('afterbegin',row({id:M.uid(),date:M.today(),qty:'',note:''}));
    list.querySelector('[name=receiptQty]').focus(); calculate();
  };
  list.addEventListener('input',calculate);
  list.addEventListener('click',e=>{
    const button=e.target.closest('.receipt-remove');
    if(button && confirm('移除此筆進貨紀錄？按儲存後才會生效。')) {button.closest('.inventory-entry').remove();calculate();}
  });
}
function photoStyle(frame) {
  // Values come from the validated model or from bounded native controls.
  return `--photo-zoom:${frame.zoom / 100};--photo-x:${frame.x}%;--photo-y:${frame.y}%`;
}
function productPhoto(p, n) {
  const frame = M.photoFrame(p);
  return `<div class="photo ${p.image ? 'has-image photo-' + frame.mode : ''}" style="${photoStyle(frame)}">${p.image ? `<button type="button" class="photo-open" data-act="photo-view" data-id="${E(p.id)}" aria-label="放大查看 ${E(p.name)}" title="放大查看"><img loading="lazy" decoding="async" src="${E(p.image)}" alt="${E(p.name)}"><span class="photo-zoom-icon">${icon('zoom')}</span></button>` : icon('box')}<span class="photo-badge">${'在庫：' + (n === null ? '不限' : n)}</span></div>`;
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
      x.products.length + ' 項商品 · 售價與庫存',
      x.closed
        ? ''
        : btn('價格類別', 'tier-edit', '', '') +
            btn(icon('plus') + ' 新增商品', 'product-new', '', 'primary'),
    ) +
    `<section class="panel filter-panel"><div class="filter"><div class="search-box">${icon('search')}<input id="search" placeholder="搜尋品名、規格或 SKU" aria-label="搜尋商品"></div><select id="product-filter" aria-label="商品篩選">${[
      ['all', '全部商品'],
      ['tracked', '需庫存管理'],
      ['unlimited', '在庫不限'],
      ['bundle', '組合商品'],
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
      )}</select></div><div class="filter-bottom"><span id="result-count"></span><div class="actions">${x.closed ? '' : btn('載入商品範本', 'template', '', 'small ghost')}${btn('匯出商品訂購量', 'export', 'product-quantities', 'small')}${btn('匯出商品資料', 'export', 'catalog', 'small ghost')}${btn('匯出進貨紀錄','export','inventory','small ghost')}</div></div></section><div class="product-grid">${ps
      .map((p) => {
        const n = M.stock(x, p),
          price = p.prices[x.tiers[0]];
        return `<article class="product" data-search="${E([p.name, p.sku, p.unit].join(' '))}" data-inventory="${n === null ? 'unlimited' : 'tracked'}" data-kind="${M.isBundle(p)?'bundle':'single'}">${productPhoto(p, n)}<div class="product-body"><div class="product-title"><h3>${E(p.name)}</h3>${M.isBundle(p)?'<span class="bundle-label">組合商品</span>':''}<div class="muted">${E(p.unit || '無規格')} · ${E(p.sku || '無 SKU')}</div></div><div class="product-primary"><span>${E(x.tiers[0])}</span><strong>${F(price)}</strong></div><div class="prices">${x.tiers
          .slice(1)
          .map((t) => `<div><span>${E(t)}</span><strong>${F(p.prices[t])}</strong></div>`)
          .join(
            '',
          )}</div>${M.isBundle(p)?`<div class="bundle-card"><strong>可組合：${stockText(n)}${n===null?'':' 組'}</strong><div class="muted">${E(componentText(x,p.components))}</div></div>${btn('查看組成','bundle-detail',p.id,'inventory-manage small')}`:n === null ? '' : `<div class="inventory-card-info"><span>總庫存 ${M.totalStock(x,p)} 件</span><span>已用 ${M.orderedQty(x,p)} 件</span></div>${btn(x.closed ? '庫存紀錄' : '維護庫存', 'inventory-manage', p.id, 'inventory-manage small')}`}${x.closed ? '' : `<div class="actions product-actions">${btn('編輯', 'product-edit', p.id, 'small')}${btn('刪除', 'product-delete', p.id, 'small danger ghost')}</div>`}</div></article>`;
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
        `<tr data-order-id="${E(o.id)}" data-search="${E([o.customerName, o.date, o.note, ...o.lines.map((l) => l.name)].join(' '))}" data-status="${E(M.status(o))}">${td(E(o.date) + '<div class="order-number">#' + E(o.id.slice(0, 8).toUpperCase()) + '</div>', 'order-date', '日期')}${td('<strong>' + E(o.customerName) + '</strong><div class="muted order-items">' + E(o.lines.map((l) => l.name + ' × ' + l.qty).join('、')) + '</div>', 'order-person', '客戶')}${td(F(M.total(o)), 'num order-amount', '總額')}${td(F(M.received(o)), 'num order-paid', '已收')}${td(o.canceled ? '—' : F(M.balance(o)), o.canceled ? 'num order-balance' : 'num red order-balance', '未收')}${td(stat(o) + ' <span class="ship-status">' + (o.canceled ? '' : E(M.deliveryStatus(o))) + '</span>' + (o.canceled ? '' : '<div class="muted delivery-list-progress">'+E(deliverySummary(o))+'</div>'), 'order-status', '狀態')}${td(btn('詳細', 'order-detail', o.id, 'small') + (full && !c().closed && !o.canceled && M.balance(o) > 0 ? btn('收款', 'payment-new', o.id, 'small primary') : '') + (full && !c().closed && !o.canceled && M.deliveryProgress(o).remaining > 0 ? btn('登記交付', 'delivery-new', o.id, 'small') : ''), 'order-actions')}</tr>`,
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
      )}</select><select id="shipping-filter" aria-label="出貨狀態">${['all', 'pending', '未出貨', '部分交付', '已出貨', '已交付'].map((t) => opt(t, t === 'all' ? '所有出貨／交付狀態' : t === 'pending' ? '待出貨／部分交付' : t)).join('')}</select></div><div class="filter dates"><label>起日<input type="date" id="from-date" aria-label="訂單開始日期"></label><label>迄日<input type="date" id="to-date" aria-label="訂單結束日期"></label>${btn('清除篩選', 'clear-filters', '', 'small ghost')}</div><div class="filter-bottom"><span id="result-count"></span><div class="actions">${btn('匯出篩選結果 CSV', 'export', 'filtered-orders', 'small')}${btn('匯出全部訂單 CSV', 'export', 'orders', 'small ghost')}${btn('匯出商品訂購量', 'export', 'product-quantities', 'small')}${btn('匯出交付紀錄 CSV', 'export', 'deliveries', 'small ghost')}</div></div></section><section class="panel list-panel">${x.orders.length ? orderTable([...x.orders].sort((a, b) => b.date.localeCompare(a.date))) : empty('尚無訂單', '建立第一筆銷售紀錄。', x.closed ? '' : btn('＋ 新增訂單', 'order-new', '', 'primary'))}<div id="filter-empty" hidden>${x.orders.length ? empty('沒有符合條件的訂單', '請調整搜尋、日期或收款狀態。', btn('清除篩選', 'clear-filters', '', 'small')) : ''}</div></section>`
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
    os = M.activeOrders(x),
    er = M.expenseReport(x);
  return (
    heading(
      '財務報表',
      E(x.name) + ' ｜ ' + E(x.start) + ' ～ ' + E(x.end),
      (x.closed ? '' : btn('＋ 新增支出', 'expense-new', '', 'primary')) +
        btn('列印／PDF', 'print', '', ''),
    ) +
    `<div class="metrics balance-metrics">${metric('銷售收入', F(s.revenue), '含收取運費、扣除折扣')}${metric('總支出', F(s.totalExpense), '登記支出 ＋ 訂單運費', 'red')}${metric('收支結餘', F(s.net), '銷售收入 − 總支出', s.net < 0 ? 'red' : 'green')}</div>
 <div class="grid2"><section class="panel"><h2>週期收支表</h2>${[
   ['商品銷售額', os.reduce((a, o) => a + M.linesSum(o), 0)],
   ['折扣', -os.reduce((a, o) => a + o.discount, 0)],
   ['向客戶收取運費', s.shippingCollected],
   ['銷售收入', s.revenue],
   ['登記支出', -s.expenses],
   ['客人自付運費支出', -s.shippingCollected],
   ['免運支出', -s.freeShippingExpense],
   ['總支出', -s.totalExpense],
   ['收支結餘', s.net],
 ]
   .map(
     ([k, v], i) =>
       `<div class="rowline ${i === 8 ? 'report-total' : ''}"><span>${k}</span><strong>${F(v)}</strong></div>`,
   )
   .join('')}</section><section class="panel"><h2>收款與應收</h2>${[
   ['訂單營收', s.revenue],
   ['已收款', s.receipts],
   ['應收帳款', s.receivable],
   ['實收扣支出', s.cashBalance],
 ]
   .map(([k, v]) => `<div class="rowline"><span>${k}</span><strong>${F(v)}</strong></div>`)
   .join(
     '',
   )}<p class="muted">收支結餘包含尚未收款的訂單。實收扣支出則以已收款減總支出，包含週期後收款。</p><h3>報表匯出</h3><div class="actions">${['summary', 'products', 'product-quantities', 'customers', 'orders', 'lines', 'payments', 'deliveries', 'expenses'].map((id, i) => btn(['收支表 CSV', '商品銷售 CSV', '匯出商品訂購量', '客戶帳款 CSV', '訂單 CSV', '品項 CSV', '收款 CSV', '交付紀錄 CSV', '支出 CSV'][i], 'export', id, 'small')).join('')}</div></section></div>
 <section class="panel"><h2>商品銷售分析</h2><p class="muted">以下品項收入不分攤整單折扣及運費。</p>${
   pr.length
     ? table(
         ['商品', '售出數量', '品項收入'],
         pr.map((r) => tr(td(E(r.name)), td(r.qty), td(F(r.revenue)))),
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
 <section class="panel"><div class="panel-top"><h2>支出明細</h2>${x.closed ? '' : btn('新增支出', 'expense-new', '', 'small')}</div>
 <p class="muted">進貨、耗材、廣告等支出請在此登記。客人自付與免運的訂單運費皆會自動列支，請勿重複登記。取消後仍已支付的運費請另登一筆支出。</p>${
   er.length
     ? table(
         ['日期', '類別', '名稱', '金額', '來源／操作'],
         er.map((e) =>
           tr(
             td(E(e.date)),
             td(E(e.category)),
             td(E(e.name)),
             td(F(e.amount)),
             td(
               e.source === 'order'
                 ? btn('查看訂單', 'order-detail', e.id, 'small')
                 : x.closed
                   ? '—'
                   : btn('編輯', 'expense-edit', e.id, 'small') +
                     btn('刪除', 'expense-delete', e.id, 'small danger'),
             ),
           ),
         ),
       )
     : empty('尚無支出', '新增實際支付的進貨、運費、包裝耗材等支出。')
 }</section>`
  );
}
function cycles() {
  return (
    heading(
      '週期管理',
      '建立、切換、複製商品或封存銷售活動',
      (cloud?.role==='manager'?btn('申請存取權限','scope-apply'):cloud?btn('週期權限','nav','team'):'')+btn('體驗示範', 'demo-new', '', '') + btn('＋ 建立週期', 'cycle-new', '', 'primary'),
    ) +
    `<section class="panel">${
      state.cycles.length
        ? state.cycles
            .map((x) => {
              let s = M.summary(x);
              return `<div class="rowline" style="flex-wrap:wrap"><div><strong style="font-size:17px">${E(x.name)}</strong> ${cycleBadge(x)} ${x.id === state.active ? badge('目前使用') : ''}<div class="muted">${E(x.start)} ～ ${E(x.end)} · ${x.products.length} 項商品 · ${s.orders} 筆訂單</div><div class="muted">營收 ${F(s.revenue)}　應收 ${F(s.receivable)}</div></div><div class="actions">${btn('切換', 'cycle-switch', x.id, 'small')}${btn('編輯', 'cycle-edit', x.id, 'small')}${btn(x.closed ? '重新開啟' : '封存', 'cycle-toggle', x.id, 'small')}${cloud?.role==='manager'&&!x.demo&&!meta.created?.includes(x.id)?'':btn('刪除', x.demo ? 'demo-delete' : 'cycle-delete', x.id, 'small danger')}</div></div>`;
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
            `<select name="copy">${opt('', '不載入商品')}${opt('template', '年節限定參考商品')}${state.cycles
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
              x.products = M.copyProducts(src);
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
// Viewing always uses the whole stored photo, independently of a cropped card.
function photoViewer(id) {
  const p = find(requireCycle().products, id);
  if (!p?.image) throw Error('沒有商品照片');
  const form = modal(
    E(p.name),
    `<div class="photo-viewer"><div id="photo-view-stage" class="photo-view-stage" aria-busy="true" tabindex="0" aria-label="商品完整照片，可拖曳或使用方向鍵移動"><div id="photo-view-canvas" class="photo-view-canvas"><img id="photo-view-img" src="${E(p.image)}" alt="${E(p.name)}" draggable="false"></div></div><div class="photo-view-tools"><button id="photo-minus" type="button" aria-label="縮小">−</button><label class="sr-only" for="photo-view-zoom">檢視縮放</label><input id="photo-view-zoom" type="range" min="100" max="400" step="1" value="100"><button id="photo-plus" type="button" aria-label="放大">＋</button><output id="photo-view-percent">100%</output><button id="photo-view-reset" type="button" class="small">完整圖片</button></div><p class="muted photo-tip">拖曳、滑鼠滾輪或雙指縮放；100% 為完整圖片。</p><p id="photo-view-error" class="notice" hidden>無法顯示此照片，請重新上傳。</p></div>`,
    null,
  );
  const stage = form.querySelector('#photo-view-stage'),
    canvas = form.querySelector('#photo-view-canvas'),
    img = form.querySelector('#photo-view-img'),
    slider = form.querySelector('#photo-view-zoom'),
    percent = form.querySelector('#photo-view-percent');
  let zoom = 100, painted = false;
  function layout(next = zoom, ax = stage.clientWidth / 2, ay = stage.clientHeight / 2) {
    // Keep intent and controls in sync even before image decoding/layout.
    // A subsequent load/resize must apply the latest requested zoom, not 100%.
    zoom = Math.max(100, Math.min(400, Math.round(next)));
    slider.value = zoom;
    percent.textContent = zoom + '%';
    form.querySelector('#photo-minus').disabled = zoom === 100;
    form.querySelector('#photo-plus').disabled = zoom === 400;
    if (!img.naturalWidth || !img.naturalHeight || !stage.clientWidth || !stage.clientHeight) return;
    const w = stage.clientWidth, h = stage.clientHeight;
    const oldW = img.clientWidth, oldH = img.clientHeight;
    const oldX = (canvas.clientWidth - oldW) / 2, oldY = (canvas.clientHeight - oldH) / 2;
    const u = painted && oldW ? Math.max(0, Math.min(1, (stage.scrollLeft + ax - oldX) / oldW)) : .5;
    const v = painted && oldH ? Math.max(0, Math.min(1, (stage.scrollTop + ay - oldY) / oldH)) : .5;
    const scale = Math.min(w / img.naturalWidth, h / img.naturalHeight) * zoom / 100;
    const iw = Math.max(1, Math.floor(img.naturalWidth * scale)),
      ih = Math.max(1, Math.floor(img.naturalHeight * scale));
    const cw = Math.max(w, iw), ch = Math.max(h, ih);
    Object.assign(img.style, {width: iw + 'px', height: ih + 'px'});
    Object.assign(canvas.style, {width: cw + 'px', height: ch + 'px'});
    stage.scrollLeft = (cw - iw) / 2 + iw * u - ax;
    stage.scrollTop = (ch - ih) / 2 + ih * v - ay;
    painted = true;
    stage.setAttribute('aria-busy', 'false');
  }
  slider.oninput = () => layout(Number(slider.value));
  form.querySelector('#photo-minus').onclick = () => layout(zoom - 25);
  form.querySelector('#photo-plus').onclick = () => layout(zoom + 25);
  form.querySelector('#photo-view-reset').onclick = () => layout(100);
  img.onload = () => {
    form.querySelector('#photo-view-error').hidden = true;
    layout();
  };
  img.onerror = () => {
    stage.setAttribute('aria-busy', 'false');
    form.querySelector('#photo-view-error').hidden = false;
  };
  // Initialize button state while decoding; request the layout again on load.
  layout();
  if (img.complete && !img.naturalWidth) img.onerror();
  const observer = new ResizeObserver(() => form.isConnected ? layout() : observer.disconnect());
  observer.observe(stage);
  dialog.addEventListener('close', () => observer.disconnect(), {once:true});
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    layout(zoom + (e.deltaY < 0 ? 20 : -20), e.clientX - r.left, e.clientY - r.top);
  }, {passive:false});
  stage.addEventListener('keydown', (e) => {
    const arrows = {ArrowLeft:[-40,0],ArrowRight:[40,0],ArrowUp:[0,-40],ArrowDown:[0,40]};
    if (arrows[e.key]) {
      e.preventDefault();
      stage.scrollLeft += arrows[e.key][0];
      stage.scrollTop += arrows[e.key][1];
    } else if (['+','=','-','0'].includes(e.key)) {
      e.preventDefault();
      layout(e.key === '0' ? 100 : zoom + (e.key === '-' ? -25 : 25));
    }
  });
  stage.addEventListener('dblclick', (e) => {
    const r = stage.getBoundingClientRect();
    layout(zoom === 100 ? 200 : 100, e.clientX - r.left, e.clientY - r.top);
  });
  const points = new Map();
  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    stage.setPointerCapture(e.pointerId);
    points.set(e.pointerId, {x:e.clientX,y:e.clientY});
    stage.classList.add('dragging');
  });
  stage.addEventListener('pointermove', (e) => {
    const last = points.get(e.pointerId);
    if (!last) return;
    const current = {x:e.clientX,y:e.clientY};
    if (points.size === 1) {
      stage.scrollLeft -= current.x - last.x;
      stage.scrollTop -= current.y - last.y;
    } else if (points.size === 2) {
      const other = [...points.entries()].find(([id]) => id !== e.pointerId)[1];
      const before = Math.hypot(last.x - other.x,last.y - other.y);
      const after = Math.hypot(current.x - other.x,current.y - other.y);
      if (before > 0) {
        const r = stage.getBoundingClientRect();
        layout(zoom * after / before, (current.x + other.x) / 2 - r.left, (current.y + other.y) / 2 - r.top);
        stage.scrollLeft -= (current.x - last.x) / 2;
        stage.scrollTop -= (current.y - last.y) / 2;
      }
    }
    points.set(e.pointerId,current);
  });
  for (const event of ['pointerup','pointercancel','lostpointercapture']) stage.addEventListener(event,(e) => {
    points.delete(e.pointerId);
    if (!points.size) stage.classList.remove('dragging');
  });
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
  let img = p.image, frame = M.photoFrame(p), photoTicket = 0;
  const candidates=x.products.filter(q=>q.id!==p.id&&!M.isBundle(q));
  const preset=M.presetComponents(x,p), priorBundle=M.isBundle(p);
  const history=M.bundleHistory(x,p.id,M.components(p));
  const compRow=(r={productId:'',qty:1})=>`<div class="bundle-entry">${field('組成商品',`<select name="componentProduct">${opt('','請選擇商品',!r.productId)}${candidates.map(q=>opt(q.id,q.name+(q.unit?' · '+q.unit:'')+(q.sku?' · '+q.sku:''),q.id===r.productId)).join('')}</select>`)}${field('每組數量',textInput('componentQty',r.qty,'number','min="1" max="1000000" step="1"'))}<button type="button" class="small danger ghost component-remove">移除</button></div>`;
  let form = modal(
    id ? '編輯商品' : '新增商品',
    `<div class="form-grid">${field('商品名稱', textInput('name', p.name, 'text', 'required maxlength="100"'), 'full')}${field('SKU / 商品編號', textInput('sku', p.sku, 'text', 'maxlength="50"'))}${field('規格 / 單位', textInput('unit', p.unit, 'text', 'placeholder="300g / 1組"'))}${x.tiers.map((t, i) => field(E(t), money('price' + i, p.prices[t], true))).join('')}${field('商品類型',`<select name="productKind">${opt('single','單一商品',!priorBundle)}${opt('bundle','組合商品',priorBundle)}</select>`,'full')}<div class="full bundle-editor" id="bundle-editor" ${priorBundle?'':'hidden'}><div class="panel-top"><h3>組合商品組成</h3><button type="button" id="component-add" class="small">＋ 加入商品</button></div>${preset?`<button type="button" id="component-preset" class="small">套用${E(p.name)}組成</button>`:''}<div id="component-rows">${M.components(p).map(compRow).join('')}</div><p class="muted">由既有單一商品組成；每售出一組即按每組用量扣除成分庫存。不需另外登記禮盒庫存。</p> ${history.entries.lines?'<div class="bundle-history-settings"><h3>套用至既有訂單</h3><p class="muted">修正填錯的組成時，選擇「全部既有訂單」即可重新計算。即使目前組成已正確，仍可修正舊訂單。</p>'+field('套用範圍','<select name="historyMode">'+opt('future','僅新訂單（保留既有組成）',priorBundle)+opt('missing','僅未設定組成的既有訂單',!priorBundle)+opt('all','全部既有訂單（含已設定組成）')+'</select>')+'<div id="history-preview" aria-live="polite"></div></div>':''}<div id="bundle-preview" class="bundle-preview" aria-live="polite"></div></div><div class="full" id="single-inventory" ${priorBundle?'hidden':''}>${field('庫存管理', `<select name="inventoryEnabled">${opt('no','不需要（在庫不限）',!M.tracksStock(p))}${opt('yes','需要（依進貨紀錄計算）',M.tracksStock(p))}</select>`)}<p class="muted inventory-hint">需要庫存管理時，儲存商品後可按「維護庫存」登記每批進貨。停用追蹤會保留既有進貨紀錄。</p></div><div class="full photo-editor"><h3>商品照片</h3><div class="photo-file-row"><label for="photo-file" class="sr-only">選擇商品照片</label><input id="photo-file" type="file" accept="image/*">${btn('移除照片', 'photo-clear', '', 'small')}</div><div id="photo-controls" ${img ? '' : 'hidden'}><div class="photo-editor-preview" id="photo-frame"><img class="photo-preview" id="photo-preview" ${img ? 'src="' + E(img) + '"' : ''} alt="商品照片構圖預覽" draggable="false"></div>${field('圖片版型', `<select id="photo-layout">${opt('auto','自動滿寬（完整比例）')}${opt('cover','固定 4:3 滿版（可裁切）')}</select>`)}<label>構圖縮放 <output id="photo-scale-text">100%</output><input id="photo-scale" type="range" min="100" max="300" step="1"></label><div id="photo-position" class="photo-position"><label>左右位置<input id="photo-x" type="range" min="0" max="100" step="1"></label><label>上下位置<input id="photo-y" type="range" min="0" max="100" step="1"></label></div><button type="button" id="photo-reset" class="small">恢復自動滿寬</button><p class="muted photo-tip">預設依原始比例滿寬、不裁切。放大或採固定比例時，可調整構圖位置；不改變已儲存照片。</p></div></div>${field('備註', area('note', p.note), 'full')}</div>`,
    async (fd) => {
      let products = x.products,
        sku = val(fd, 'sku');
      if (sku && products.some((q) => q.id !== p.id && q.sku === sku)) throw Error('SKU 已存在');
      const bundle=val(fd,'productKind')==='bundle';
      const parts=bundle?readComponents():[];
      if(bundle&&!M.validComponents(x,p.id,parts)) throw Error('組合需至少一項既有單一商品；不可重複、組合套組合或設定不存在的商品，且每組數量須大於零');
      if(bundle&&M.referencedAsComponent(x,p.id)) throw Error('此商品已被其他組合或歷史組合訂單使用，不可改為組合商品');
      if(bundle&&!priorBundle&&M.tracksStock(p)&&!confirm('組合改由成分庫存計算，將停止此商品自身庫存管理，原進貨紀錄仍保留。確認？')) throw Error('已取消轉換');
      const historyMode=bundle?(val(fd,'historyMode')||'future'):'future';
      const plan=bundle?M.bundleHistoryPreview(x,p.id,parts,historyMode):null;
      if(plan?.changed.lines) {
        const a=plan.changed;
        const warnings=plan.delta.filter(r=>r.remaining!==null&&r.next>r.old&&r.remaining<0).map(r=>r.name+'：套用後在庫 '+r.remaining);
        const message='確認套用「'+p.name+'」組成至 '+a.orders+' 筆既有訂單（'+a.lines+' 筆品項；有效 '+a.active+' 組、已取消 '+a.canceled+' 組）？\n'+
          '僅更新此商品的組成快照，其他商品、數量、售價、收款及出貨狀態不變。'+
          (warnings.length?'\n注意：套用後庫存不足：\n'+warnings.join('\n'):'');
        if(!confirm(message)) throw Error('已取消儲存，未改動商品或訂單');
      }
      let newP = {
        id: p.id,
        name: req(fd, 'name', '商品名稱'),
        sku,
        unit: val(fd, 'unit'),
        // Keep legacy values intact for existing records and backups.
        cost: p.cost ?? null,
        pack: p.pack ?? 0,
        prices: Object.fromEntries(x.tiers.map((t, i) => [t, M.cents(val(fd, 'price' + i), true)])),
        ...M.inventoryFields(!bundle&&val(fd, 'inventoryEnabled') === 'yes', M.inventory(x,p).receipts),
        ...(bundle?{components:parts}:{}),
        image: img,
        ...(img && !M.isDefaultPhotoFrame(frame) ? {photoFrame: {...frame}} : {}),
        note: val(fd, 'note'),
      };
      await commit((s, w) => {
        let i = w.products.findIndex((q) => q.id === p.id);
        if (i < 0) w.products.push(newP);
        else w.products[i] = newP;
        if(bundle&&historyMode!=='future') M.applyBundleHistory(w,p.id,parts,historyMode);
      });
    },
  );
  const kind=form.elements.productKind, editor=form.querySelector('#bundle-editor'),
    rows=form.querySelector('#component-rows'), single=form.querySelector('#single-inventory');
  function readComponents() {
    return [...rows.querySelectorAll('.bundle-entry')].map(row=>({
      productId:row.querySelector('[name=componentProduct]').value,
      qty:M.quantity(row.querySelector('[name=componentQty]').value)
    }));
  }
  function previewBundle() {
    const box=form.querySelector('#bundle-preview');
    try {
      const parts=readComponents();
      if(!M.validComponents(x,p.id,parts)) throw Error('請選擇不同商品及正整數用量');
      const historyMode=form.elements.historyMode?.value||'future';
      const plan=M.bundleHistoryPreview(x,p.id,parts,historyMode);
      const trial=plan.trial, target=find(trial.products,p.id);
      const draft={...structuredClone(p),components:parts,...M.inventoryFields(false,M.inventory(x,p).receipts)};
      if(target) Object.assign(target,draft);else trial.products.push(draft);
      const hp=form.querySelector('#history-preview');
      if(hp) {
        const {entries,different,missing,changed,delta}=plan;
        const n=changed, stockCell=(v)=>v===null?'不限':String(v);
        hp.innerHTML='<p>本期共 '+entries.orders+' 筆相關訂單（有效 '+entries.active+' 組、取消 '+entries.canceled+' 組）。<br>與目前編輯組成不同：有效 '+different.active+' 組、取消 '+different.canceled+' 組（其中未設定組成：'+missing.lines+' 筆品項）。</p>'+
          (different.lines&&historyMode==='future'?'<p class="notice">既有訂單組成與目前設定不同，若需修正錯誤請選「全部既有訂單」。</p>':'')+
          '<strong>此次將修正 '+n.orders+' 筆訂單、'+n.lines+' 筆品項（有效 '+n.active+' 組、取消 '+n.canceled+' 組）</strong>'+
          (delta.length?'<div class="history-deltas">'+delta.map(r=>'<div class="history-delta"><strong>'+E(r.name)+'</strong><span>總用量：'+r.old+' → '+r.next+'</span><span>在庫：'+stockCell(r.available)+' → '+stockCell(r.remaining)+'</span></div>').join('')+'</div>':'<p class="muted">有效訂單的成分用量無變動。</p>')+
          '<p class="muted">已取消訂單不扣庫存，恢復時採修正後組成。價格、付款及出貨不變。</p>';
      }
      const limits=M.bundleLimits(trial,draft);
      box.innerHTML=`<strong>儲存後可組合：${stockText(M.stock(trial,draft))}${M.stock(trial,draft)===null?'':' 組'}</strong><div class="bundle-preview-list">${limits.map(r=>`<div><span>${E(r.name)} × ${r.qty}</span><span>在庫：${stockText(r.available)}</span></div>`).join('')}</div>`;
    } catch(e) {box.textContent='請選擇不同商品並填寫每組正整數用量。';const hp=form.querySelector('#history-preview');if(hp) hp.textContent='請先確認組成。';}
  }
  function toggleKind() {
    const bundle=kind.value==='bundle';
    editor.hidden=!bundle;single.hidden=bundle;
    form.elements.inventoryEnabled.disabled=bundle;
    for(const el of rows.querySelectorAll('select,input')) el.disabled=!bundle;
    if(bundle&&rows.children.length===0) rows.innerHTML=(preset||[{productId:'',qty:1}]).map(compRow).join('');
    if(bundle) {for(const el of rows.querySelectorAll('select,input')) el.disabled=false;previewBundle();}
  }
  kind.onchange=toggleKind;
  form.querySelector('#component-add').onclick=()=>{
    if(rows.children.length>=100) return notify('最多 100 項組成商品');
    rows.insertAdjacentHTML('beforeend',compRow());previewBundle();
  };
  const presetButton=form.querySelector('#component-preset');
  if(presetButton) presetButton.onclick=()=>{rows.innerHTML=preset.map(compRow).join('');previewBundle();};
  rows.addEventListener('click',e=>{const b=e.target.closest('.component-remove');if(b){b.closest('.bundle-entry').remove();previewBundle();}});
  rows.addEventListener('input',previewBundle);
  rows.addEventListener('change',previewBundle);
  if(form.elements.historyMode) form.elements.historyMode.onchange=previewBundle;
  toggleKind();
  const file = form.querySelector('#photo-file'),
    preview = form.querySelector('#photo-preview'),
    container = form.querySelector('#photo-frame'),
    controls = form.querySelector('#photo-controls'),
    clear = form.querySelector('[data-act="photo-clear"]'),
    mode = form.querySelector('#photo-layout'),
    scale = form.querySelector('#photo-scale'),
    xPos = form.querySelector('#photo-x'),
    yPos = form.querySelector('#photo-y'),
    submit = form.querySelector('[type=submit]');
  function updateFrame() {
    controls.hidden = !img;
    clear.disabled = !img && !submit.disabled;
    mode.value = frame.mode;
    scale.value = frame.zoom;
    xPos.value = frame.x;
    yPos.value = frame.y;
    form.querySelector('#photo-scale-text').textContent = frame.zoom + '%';
    container.className = 'photo-editor-preview photo-' + frame.mode;
    container.style.cssText = photoStyle(frame);
    form.querySelector('#photo-position').hidden = frame.mode === 'auto' && frame.zoom === 100;
  }
  function readFrame() {
    frame = {mode:mode.value,zoom:Number(scale.value),x:Number(xPos.value),y:Number(yPos.value)};
    updateFrame();
  }
  mode.onchange = readFrame;
  for (const el of [scale,xPos,yPos]) el.oninput = readFrame;
  form.querySelector('#photo-reset').onclick = () => { frame = M.defaultPhotoFrame(); updateFrame(); };
  updateFrame();
  file.onchange = async () => {
    if (!file.files[0]) return;
    const ticket = ++photoTicket;
    submit.disabled = true;
    clear.disabled = false;
    try {
      const result = await S.photo(file.files[0]);
      if (!form.isConnected || ticket !== photoTicket) return;
      img = result;
      frame = M.defaultPhotoFrame();
      preview.src = img;
    } catch (e) {
      if (form.isConnected && ticket === photoTicket) err(e);
    } finally {
      if (form.isConnected && ticket === photoTicket) {
        submit.disabled = false;
        updateFrame();
      }
    }
  };
  clear.onclick = () => {
    ++photoTicket;
    img = '';
    frame = M.defaultPhotoFrame();
    file.value = '';
    submit.disabled = false;
    preview.removeAttribute('src');
    updateFrame();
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
        for (let p of w.products)
          for (let t of tt) if (!Object.hasOwn(p.prices, t)) p.prices[t] = null;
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
function legacyShippingNote(o) {
  return o.shipping > 0 && o.shippingCost !== o.shipping
    ? `<p class="muted shipping-legacy">舊單原登記實際運費 ${F(o.shippingCost)}；依本版規則，客人自付運費 ${F(o.shipping)} 同額列支。舊值保留供核對。</p>`
    : '';
}
function confirmStock(x,lines,previous=[]) {
  const warnings=M.shortages(x,lines,previous);
  if(warnings.length&&!confirm('以下成分或單品庫存不足：\n'+warnings.map(r=>r.name+'：可用 '+r.available+'，需求 '+r.required).join('\n')+'\n仍要以超量訂單儲存？')) throw Error('已取消儲存');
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
    `<div class="form-grid">${field('訂單日期', textInput('date', draft.date, 'date', `min="${x.start}" max="${x.end}" required`))}${field('客戶', `<select name="customerId" required>${opt('', '請選擇客戶', !draft.customerId)}${x.customers.map((u) => opt(u.id, u.name + ' · ' + (u.phone || u.id.slice(0, 8)), u.id === draft.customerId)).join('')}${opt('__new', '＋ 快速新增客戶')}</select>`)}<div class="full" id="new-client" hidden>${field('新客戶名稱', textInput('customerName', '', 'text', 'maxlength="100"'))}${field('電話／LINE', textInput('phone', '', 'text', 'maxlength="100"'))}</div>${field('價格類別', select('tier', x.tiers, draft.tier))}${M.hasDeliveries(draft) ? field('出貨／交付狀態', '<input value="'+E(M.deliveryStatus(draft))+'（由交付紀錄計算）" readonly>') : field('出貨狀態', select('fulfillment', ['未出貨', '已出貨', '已交付'], draft.fulfillment))}<div class="full"><div class="panel-top"><h3>銷售品項</h3><button type="button" id="add-line" class="small">＋ 加入商品</button></div><div id="lines"></div><div class="muted">成交單價與組合組成會保留快照；單價可手動調整。</div><div id="stock-warning" class="notice stock-warning" hidden aria-live="polite"></div></div>${field('整單折扣', money('discount', draft.discount))}<div class="full shipping-box"><h3>訂單運費</h3><div class="form-grid">${field('運費方式', `<select name="shippingMode">${opt('none', '無運費／自取', M.shippingMode(draft) === 'none')}${opt('buyer', '客人自付運費', M.shippingMode(draft) === 'buyer')}${opt('free', '免運（賣方負擔）', M.shippingMode(draft) === 'free')}</select>`)}<label id="shipping-amount-box"><span id="shipping-amount-label">運費金額</span>${money('shippingAmount', M.shippingExpense(draft))}</label></div><p id="shipping-help" class="muted"></p><div id="shipping-preview" class="shipping-preview" aria-live="polite"></div>${legacyShippingNote(draft)}</div>${!old ? `<div class="full payment-box"><h3>初次收款（選填）</h3><div class="form-grid">${field('本次已收金額', money('initialPaid', 0))}${field('付款方式', select('initialMethod', ['現金', '轉帳', 'LINE Pay', '信用卡', '其他'], '轉帳'))}</div><p class="muted">填 0 表示稍後收款；此筆收款日期為今天。</p></div>` : ''}${field('備註', area('note', draft.note), 'full')}<div class="full totals" id="order-total"></div></div>`,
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
        ...readShipping(true),
        fulfillment: M.hasDeliveries(draft) ? draft.fulfillment : val(fd, 'fulfillment'),
        note: val(fd, 'note'),
      };
      if (
        old &&
        old.customerId !== obj.customerId &&
        !confirm('變更客戶後，新客戶有效分享會顯示本訂單、歷次收款及交付紀錄。確認移轉？')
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
      obj=M.reconcileDeliveries(obj);
      if (obj.discount > M.linesSum(obj)) throw Error('折扣不得大於品項銷售額');
      if (M.received(obj) > M.total(obj)) throw Error('修改後金額不得低於已收款；請先調整收款');
      confirmStock(x,lines,old?.lines||[]);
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
  function readShipping(strict = false) {
    const mode = form.elements.shippingMode.value;
    const amount = mode === 'none' ? 0 : M.cents(form.elements.shippingAmount.value);
    if (strict && mode !== 'none' && amount === 0) throw Error('請填寫大於 0 的運費；無運費請選無運費／自取');
    return M.shippingFields(mode, amount, old);
  }
  function updateShipping() {
    const mode = form.elements.shippingMode.value;
    const amount = form.elements.shippingAmount;
    $('#shipping-amount-box').hidden = mode === 'none';
    amount.disabled = mode === 'none';
    $('#shipping-amount-label').textContent = mode === 'buyer' ? '收取運費' : '實際運費支出';
    $('#shipping-help').textContent = ({
      buyer: '客人支付的運費加入訂單應收，同額自動列入支出，不必再登記。',
      free: '不向客人收費，填寫賣方實際支付的運費，只列入支出。',
      none: '不收取運費，也不列入運費支出。',
    })[mode];
    try {
      const fees = readShipping();
      $('#shipping-preview').textContent = '運費收入 ' + F(fees.shipping) + '　／　運費支出 ' + F(M.shippingExpense(fees));
    } catch {
      $('#shipping-preview').textContent = '請填寫正確運費金額';
    }
  }
  function addLine(l = null) {
    let p = l ? find(x.products, l.productId) : x.products[0];
    if (!p) throw Error('商品已不存在');
    let div = document.createElement('div');
    div.className = 'order-line';
    div.innerHTML = `<div class="line-head"><select class="line-product" aria-label="商品">${x.products.map((q) => opt(q.id, q.name + ' ' + q.unit, q.id === (l?.productId || p.id))).join('')}</select><button type="button" class="small danger remove-line">移除</button></div><div class="line-grid">${field('數量', textInput('qty', l?.qty ?? 1, 'number', 'required min="1" step="1" max="1000000"'))}${field('銷售單價', money('price', l ? l.price : (p.prices[tier.value] ?? null)))}</div>`;
    div.insertAdjacentHTML('beforeend','<div class="muted line-components" hidden></div>');
    $('#lines').append(div);
    // Explicitly preserve the selected product in new and historical lines.
    div.querySelector('.line-product').value = l?.productId || p.id;
    div.legacyCost = l?.cost ?? null;
    // Old single lines may omit the field. Never silently apply today's recipe.
    div.bundleSnapshot = l ? structuredClone(l.components||[]) : M.components(p);
    const updateComponents=()=>{
      const el=div.querySelector('.line-components');
      el.hidden=!div.bundleSnapshot.length;
      el.textContent='每組：'+componentText(x,div.bundleSnapshot);
    };
    updateComponents();
    div.dataset.snapshotName = l?.name || p.name;
    div.dataset.snapshotUnit = l?.unit || p.unit;
    div.querySelector('.line-product').onchange = () => {
      let product = find(x.products, div.querySelector('.line-product').value);
      div.querySelector('[name=price]').value = D(product.prices[tier.value] ?? null);
      div.legacyCost = null;
      div.bundleSnapshot=M.components(product);updateComponents();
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
        price = M.cents(div.querySelector('[name=price]').value);
      if (!q) throw Error('數量須大於零');
      return {
        productId: p.id,
        name: div.dataset.snapshotName,
        unit: div.dataset.snapshotUnit,
        qty: q,
        price,
        cost: div.legacyCost,
        ...(div.bundleSnapshot.length?{components:structuredClone(div.bundleSnapshot)}:{}),
      };
    });
    if (strict && !l.length) throw Error('至少新增一個商品');
    return l;
  }
  function recalc() {
    updateShipping();
    try {
      let o = {
        ...draft,
        lines: readLines(false),
        discount: M.cents(form.elements.discount.value),
        ...readShipping(),
      };
      const warnings=M.shortages(x,o.lines,old?.lines||[]), warning=form.querySelector('#stock-warning');
      warning.hidden=!warnings.length;
      warning.textContent=warnings.length?'庫存不足：'+warnings.slice(0,8).map(r=>r.name+'（可用 '+r.available+'，需求 '+r.required+'）').join('、')+(warnings.length>8?' 等 '+warnings.length+' 項':'')+'。儲存前須確認。':'';
      let t = M.total(o),
        paid = M.received(o) + (old ? 0 : M.cents(form.elements.initialPaid.value));
      $('#order-total').innerHTML =
        `<span>訂單合計 ${F(t)}</span><span>已收 ${F(paid)} · 尚欠 ${F(t - paid)}</span>`;
    } catch {
      form.querySelector('#stock-warning').hidden=true;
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
  form.elements.shippingMode.onchange = () => {
    if (form.elements.shippingMode.value === 'none') form.elements.shippingAmount.value = '0';
    recalc();
  };
  for (const k of ['discount', 'shippingAmount', 'initialPaid'])
    if (form.elements[k]) form.elements[k].oninput = recalc;
  if (draft.lines.length) draft.lines.forEach(addLine);
  else addLine();
  recalc();
}
function deliverySummary(o) {
  const p=M.deliveryProgress(o);
  return '已交付 '+p.delivered+' / '+p.ordered+' · 未交付 '+p.remaining;
}
function deliverySection(o, closed) {
  const p=M.deliveryProgress(o), rows=M.deliveryProducts(o), canEdit=!closed&&!o.canceled;
  const list=(o.deliveries||[]).slice().sort((a,b)=>a.date.localeCompare(b.date));
  const itemLabel=productId=>{
    const r=rows.find(r=>r.productId===productId);
    return r ? r.name+' '+r.unit : '商品';
  };
  return `<section class="delivery-section"><div class="panel-top"><h3>分批取貨／交付</h3>${badge(M.deliveryStatus(o),M.deliveryStatus(o)==='部分交付'?'warn':'')}</div>
    <div class="delivery-totals"><div><span>訂購數量</span><strong>${p.ordered}</strong></div><div><span>已交付</span><strong>${p.delivered}</strong></div><div><span>未交付</span><strong>${p.remaining}</strong></div></div>
    <progress class="delivery-progress" value="${p.delivered}" max="${p.ordered}" aria-label="交付進度"></progress>
    <div class="delivery-products">${rows.map(r=>`<div class="delivery-product"><div><strong>${E(r.name)}</strong><small>${E(r.unit)}</small></div><span>已交付 <b>${r.delivered} / ${r.ordered}</b><br>未交付 <b>${r.remaining}</b></span></div>`).join('')}</div>
    ${o.canceled?'<p class="muted">已取消訂單不接受交付登記。</p>':!M.hasDeliveries(o)&&o.fulfillment==='已交付'?'<p class="muted">整單已交付（未登記分批日期）。保留原狀態；如狀態有誤，請先更改出貨狀態再補登。</p>':''}
    <div class="panel-top"><h4>歷次交付紀錄</h4>${canEdit&&p.remaining>0?btn('＋ 登記交付','delivery-new',o.id,'primary small'):''}</div>
    ${list.length?list.map(b=>`<div class="delivery-batch"><div><strong>${E(b.date)}</strong><div>${b.items.map(i=>E(itemLabel(i.productId))+' × '+i.qty).join('、')}</div>${b.note?`<small class="muted">${E(b.note)}</small>`:''}</div>${canEdit?`<div class="actions">${btn('編輯','delivery-edit',o.id+'|'+b.id,'small')}${btn('移除','delivery-delete',o.id+'|'+b.id,'small danger ghost')}</div>`:''}</div>`).join(''):'<p class="muted">尚無分批交付紀錄。</p>'}
    <p class="muted">按實際交付日期登記；此處不會重複扣庫存，也不會變更訂單或收款金額。</p></section>`;
}
function deliveryModal(id,batchId='') {
  const x=writable(),o=find(x.orders,id);
  if(!o||o.canceled) throw Error('此訂單不可登記交付');
  const old=batchId?(o.deliveries||[]).find(b=>b.id===batchId):null;
  if(batchId&&!old) throw Error('交付紀錄不存在');
  if(!old&&M.deliveryProgress(o).remaining<=0) throw Error('此訂單已全部交付');
  const rows=M.deliveryProducts(o,old?.id||null);
  const qtyFor=r=>old?.items.find(i=>i.productId===r.productId)?.qty||0;
  modal(old?'編輯交付紀錄':'登記交付',
    `<p class="notice">${E(o.customerName)} · ${E(deliverySummary(o))}</p>
    <div class="form-grid">${field('實際交付日期',textInput('date',old?.date||M.today(),'date',`required min="${E(o.date)}" max="${M.today()}"`),'full')}
    <div class="full delivery-entry-grid">${rows.map((r,i)=>`<div class="delivery-entry"><div><strong>${E(r.name)} ${E(r.unit)}</strong><div class="muted">其他批次已交付 ${r.delivered} / ${r.ordered} · 本批最多 ${r.remaining}</div></div>${field('本次交付數量',textInput('deliveryQty'+i,qtyFor(r),'number',`min="0" max="${Math.min(r.remaining,1000000)}" step="1" inputmode="numeric"`))}</div>`).join('')}</div>
    ${field('內部備註（選填）',area('note',old?.note||''),'full')}</div>
    <p class="muted">未交付的商品填 0。至少登記一項，交付日可在營運週期結束後。</p>`,
    async fd=>{
      const date=val(fd,'date');
      if(!date||date<o.date||date>M.today()) throw Error('請輸入訂單日期至今天之間的實際交付日期');
      const items=rows.map((r,i)=>{
        const raw=val(fd,'deliveryQty'+i),qty=raw===''?0:M.quantity(raw);
        if(qty>r.remaining) throw Error(r.name+' 本次交付不可超過 '+r.remaining);
        return {productId:r.productId,qty};
      }).filter(i=>i.qty>0);
      if(!items.length) throw Error('至少一項商品的交付數量須大於 0');
      const batch={id:old?.id||M.uid(),date,items,note:val(fd,'note')};
      await commit((s,w)=>{
        const i=w.orders.findIndex(a=>a.id===id);
        w.orders[i]=M.saveDelivery(w.orders[i],batch);
      });
      orderDetail(id);
    },old?'儲存交付紀錄':'登記交付');
}
function orderDetail(id) {
  let x = requireCycle(),
    o = find(x.orders, id);
  if (!o) throw Error('訂單不存在');
  modal(
    '訂單詳細 · #' + E(o.id.slice(0, 8).toUpperCase()),
    `<div class="rowline"><div><strong>${E(o.customerName)}</strong><div class="muted">${E(o.date)} · ${E(o.tier)} · ${E(M.deliveryStatus(o))}</div></div>${stat(o)}</div>${table(
      ['商品', '數量', '成交單價', '小計'],
      o.lines.map((l) => tr(td(E(l.name)+(l.components?.length?'<div class="muted line-components">每組：'+E(componentText(x,l.components))+'</div>':'')), td(l.qty), td(F(l.price)), td(F(M.lineRevenue(l))))),
    )}<div class="rowline"><span>折扣</span><strong>${F(o.discount)}</strong></div><div class="rowline"><span>運費方式</span><strong>${E(M.shippingLabel(o))}</strong></div><div class="rowline"><span>收取運費／運費支出</span><strong>${F(o.shipping)}／${F(M.shippingExpense(o))}</strong></div>${legacyShippingNote(o)}<div class="totals"><span>應收 ${F(M.total(o))}</span><span>已收 ${F(M.received(o))}</span><span>未收 ${F(M.balance(o))}</span></div><p class="muted">備註：${E(o.note || '—')}</p>${deliverySection(o,x.closed)}<h3>收款記錄</h3>${
      o.payments.length
        ? table(
            ['日期', '方式', '金額', '備註', '操作'],
            o.payments.map((p) =>
              tr(
                td(E(p.date)),
                td(E(p.method)),
                td(F(p.amount)),
                td(E(p.note)),
                td(
                  x.closed ? '—' : btn('移除', 'payment-delete', o.id + '|' + p.id, 'small danger'),
                ),
              ),
            ),
          )
        : empty('尚未登記收款')
    }${x.closed ? '' : !o.canceled ? `<div class="actions">${btn('編輯訂單', 'order-edit', id)}${M.balance(o) > 0 ? btn('新增收款', 'payment-new', id, 'primary') : ''}${M.hasDeliveries(o)?'':btn('更改出貨狀態', 'fulfillment', id)}${btn('取消訂單', 'order-cancel', id, 'danger')}</div>` : btn('恢復訂單', 'order-reactivate', id)}`,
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
    id ? '編輯支出' : '新增支出',
    `<div class="form-grid">${field('日期', textInput('date', e.date, 'date', `min="${x.start}" max="${x.end}" required`))}${field('類別', select('category', [...new Set(['商品進貨', '出貨運費', '包裝耗材', '運營', '行銷', '交通', '其他', e.category])], e.category))}${field('支出名稱', textInput('name', e.name, 'text', 'required maxlength="100"'), 'full')}${field('金額', money('amount', e.amount), 'full')}${field('備註', area('note', e.note), 'full')}</div><p class="muted">請登記實際支出的金額。已在有效訂單填寫的實際運費會自動計入，請勿重複登記。</p>`,
    async (fd) => {
      let obj = {
        id: e.id,
        date: val(fd, 'date'),
        name: req(fd, 'name', '名稱'),
        category: val(fd, 'category'),
        amount: M.cents(val(fd, 'amount')),
        note: val(fd, 'note'),
      };
      if (!obj.amount) throw Error('支出須大於零');
      await commit((s, w) => {
        let i = w.expenses.findIndex((r) => r.id === e.id);
        if (i < 0) w.expenses.push(obj);
        else w.expenses[i] = obj;
      });
    },
  );
}
function exportCSV(kind) {
  const x = requireCycle();
  const downloadReport = rows => S.download(
    'ROBBIT_' + x.name.replace(/[\\/:*?"<>|]/g, '_') + '_' + kind + '.csv',
    M.csv(rows), 'text/csv;charset=utf-8',
  );
  if(kind==='product-quantities') {
    downloadReport(M.productOrderQuantityRows(x));
    return;
  }
  let s = M.summary(x),
    a = M.activeOrders(x),
    p = M.productReport(x),
    u = M.customerReport(x),
    d = (n) => (n == null ? '' : n / 100);
  const rr = {
    catalog: [
      ['SKU', '商品', '規格', ...x.tiers, '商品類型','組成（每組）','庫存管理', '總庫存', '已訂購數量', '單售用量','組合用量','在庫數量', '備註'],
      ...x.products.map((p) => [
        p.sku,
        p.name,
        p.unit,
        ...x.tiers.map((t) => d(p.prices[t])),
        M.isBundle(p)?'組合商品':'單一商品',
        componentText(x,p.components),
        M.isBundle(p)?'依成分':M.tracksStock(p) ? '需要' : '不需要',
        M.totalStock(x,p) ?? '',
        M.orderedQty(x,p),
        M.isBundle(p)?'':M.directQty(x,p),
        M.isBundle(p)?'':M.componentQty(x,p),
        M.stock(x, p) ?? '不限',
        p.note,
      ]),
    ],
    inventory: [['SKU','商品','庫存管理','進貨日期','進貨數量','備註'], ...x.products.flatMap(p => M.inventory(x,p).receipts.map(r => [p.sku,p.name,M.tracksStock(p)?'需要':'不需要',r.date,r.qty,r.note]))],
    summary: [
      ['週期', x.name],
      ['日期', x.start, x.end],
      ['指標', 'TWD'],
      ['商品銷售額', d(a.reduce((n, o) => n + M.linesSum(o), 0))],
      ['折扣', d(-a.reduce((n, o) => n + o.discount, 0))],
      ['向客戶收取運費', d(s.shippingCollected)],
      ['銷售收入', d(s.revenue)],
      ['登記支出', d(s.expenses)],
      ['客人自付運費支出', d(s.shippingCollected)],
      ['免運支出', d(s.freeShippingExpense)],
      ['總支出', d(s.totalExpense)],
      ['收支結餘', d(s.net)],
      ['實收扣支出', d(s.cashBalance)],
      ['已收款', d(s.receipts)],
      ['應收帳款', d(s.receivable)],
      ['有效訂單數', s.orders],
      ['售出數量', s.units],
    ],
    products: [['商品', '件數', '品項銷售額'], ...p.map((r) => [r.name, r.qty, d(r.revenue)])],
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
        '運費方式',
        '收取運費',
        '運費支出',
        '訂單金額',
        '已收',
        '未收',
        '收款狀態',
        '出貨',
        '訂購數量','已交付數量','未交付數量',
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
        M.shippingLabel(o),
        d(o.shipping),
        d(M.shippingExpense(o)),
        d(M.total(o)),
        d(M.received(o)),
        d(M.balance(o)),
        M.status(o),
        M.deliveryStatus(o),
        M.deliveryProgress(o).ordered,
        o.canceled?'':M.deliveryProgress(o).delivered,
        o.canceled?'':M.deliveryProgress(o).remaining,
        o.note,
        o.canceled ? '是' : '否',
      ]),
    ],
    lines: [
      ['訂單ID', '日期', '客戶', '商品', '規格', '數量', '成交單價', '金額','組成快照（每組）'],
      ...a.flatMap((o) =>
        o.lines.map((l) => [
          o.id,
          o.date,
          o.customerName,
          l.name,
          l.unit,
          l.qty,
          d(l.price),
          d(M.lineRevenue(l)),
          componentText(x,l.components),
        ]),
      ),
    ],
    deliveries: [
      ['訂單ID','客戶','交付紀錄ID','實際交付日期','商品','規格','交付數量','內部備註'],
      ...a.flatMap(o=>(o.deliveries||[]).flatMap(b=>b.items.map(i=>{
        const l=o.lines.find(l=>l.productId===i.productId);
        return [o.id,o.customerName,b.id,b.date,l.name,l.unit,i.qty,b.note];
      }))),
    ],
    payments: [
      ['訂單ID', '收款日期', '客戶', '方式', '金額', '備註'],
      ...a.flatMap((o) =>
        o.payments.map((p) => [o.id, p.date, o.customerName, p.method, d(p.amount), p.note]),
      ),
    ],
    expenses: [
      ['日期', '類別', '支出名稱', '金額', '來源', '訂單ID', '備註'],
      ...M.expenseReport(x).map((e) => [
        e.date,
        e.category,
        e.name,
        d(e.amount),
        e.source === 'order' ? '訂單運費' : '手動登記',
        e.source === 'order' ? e.id : '',
        e.note,
      ]),
    ],
  };
  if (kind === 'filtered-orders') {
    let ids = new Set(
      x.orders
        .filter((o) =>
          M.orderMatch(o, {
            query,
            payment: orderFilter,
            shipping: shippingFilter,
            dateFrom,
            dateTo,
          }),
        )
        .map((o) => o.id),
    );
    rr[kind] = [rr.orders[0], ...rr.orders.slice(1).filter((r) => ids.has(r[0]))];
  }
  downloadReport(rr[kind]);
}
async function localBackup() {
  const client=cloud;
  const record = client ? await client.rpc('rb_open') : await S.load();
  if(client!==cloud)return;
  if (record.meta.revision !== meta.revision)
    throw Error('其他裝置或頁籤已更新帳本，請重新整理再備份');
  S.download((cloud?.role==='manager'?'ROBBIT_visible_':'ROBBIT_backup_') + M.today() + '.json', JSON.stringify(record.state, null, 2));
}
async function restoreData(data, source) {
  M.validate(data);
  if (cloud) {
    if (data.cycles.length && data.cycles.every((q) => q.demo))
      throw Error('備份只有示範資料，無法用來還原正式帳本。');
    data = formal(data);
  }
  const target = cloud
    ? '雲端所有正式週期並清除全部週期授權、邀請、待審申請與客戶分享，同時建立還原前快照。還原後須重新指派權限'
    : '本機所有週期，並保留還原前快照';
  if (
    !confirm('使用 ' + source + ' 還原 ' + data.cycles.length + ' 個週期？將替換' + target + '。')
  )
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
  if(cloud?.role==='manager' && a==='export'){
    const cl=cloud, info=await scopeCall(cl,'list');
    if(cloud!==cl)return;
    if(c()&&!c().demo&&!info.grants.some(g=>g.cycle===c().id)){
      await refreshBook();throw Error('權限已變更，無法匯出此週期。');
    }
  }
  if(cloud?.role==='manager'&&['legacy','restore','undo-restore','cloud-restore','cloud-backup'].includes(a))
    throw Error('只有主管理者可操作完整備份。');
  if (busy && a !== 'close') throw Error('正在處理，請稍候');
  let x = c();
  switch (a) {
    case 'scope-apply':return showInviteRequest();
    case 'scope-invite':case 'scope-close':case 'scope-edit':
    case 'scope-approve':case 'scope-reject':case 'scope-assign':case 'scope-remove':
      return changeScope(a.slice(6),id);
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
    case 'change-password':
      if (cloud) changeMyPassword();
      break;
    case 'team-refresh':
      await refreshBook();
      break;
    case 'hot-rank-all':
      if(page==='home'&&c()) setHotRankCount('all');
      break;
    case 'presence-refresh':
      await refreshPresenceNow();
      break;
    case 'team-approve':
    case 'team-reject':
    case 'team-revoke':
    case 'team-restore':
      decideMember(a.slice(5), id);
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
        `<div class="more-grid">${teamPages()
          .filter(([id]) => ['customers', 'cycles', 'settings', 'team'].includes(id))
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
      else shippingFilter = 'pending';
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
      if (
        confirm(
          w.closed ? '重新開啟週期？' : '封存週期後將禁止新增及修改營運資料，仍可查看與匯出。',
        )
      )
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
    case 'photo-view':
      photoViewer(id);
      break;
    case 'bundle-detail':
      bundleDetail(id);
      break;
    case 'inventory-manage':
      inventoryModal(id);
      break;
    case 'tier-edit':
      tierModal();
      break;
    case 'product-delete':
      writable();
      if (M.referencedAsComponent(x,id)) throw Error('此商品已被組合商品或歷史組合訂單使用，不可刪除');
      if (x.orders.some((o) => o.lines.some((l) => l.productId === id)))
        throw Error('此商品已有歷史訂單，不可刪除');
      if (confirm('刪除此商品？'))
        await commit((s, w) => (w.products = w.products.filter((p) => p.id !== id)));
      break;
    case 'template':
      writable();
      if (confirm('新增七項參考商品；同名或相同 SKU 略過。請核對各類別售價。'))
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
      if (M.hasDeliveries(find(x.orders,id))) throw Error('已有實際交付紀錄，請先確認退回或修正交付紀錄');
      if (find(x.orders, id).payments.length)
        throw Error('已有收款記錄，請先確認退款／修正並移除收款紀錄');
      if (confirm('取消此訂單？將排除在營收及庫存計算之外，仍保留紀錄。'))
        await commit((s, w) => {
          find(w.orders, id).canceled = true;
        });
      break;
    case 'order-reactivate':
      writable();
      if (confirm('恢復已取消訂單，金額及品項將重新列入報表？')) {
        confirmStock(x,find(x.orders,id).lines);
        await commit((s, w) => (find(w.orders, id).canceled = false));
      }
      break;
    case 'fulfillment': {
      writable();
      let o = find(x.orders, id);
      if(!o||o.canceled||M.hasDeliveries(o)) throw Error('分批交付狀態由交付紀錄自動計算，請修正交付紀錄');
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
    case 'delivery-new':
      deliveryModal(id);
      break;
    case 'delivery-edit': {
      const [oid,bid]=id.split('|');
      deliveryModal(oid,bid);
      break;
    }
    case 'delivery-delete': {
      writable();
      const [oid,bid]=id.split('|');
      if(confirm('移除此筆交付紀錄？僅更正交付進度，不代表實際退貨，亦不變更庫存或收款。')) {
        await commit((s,w)=>{
          const i=w.orders.findIndex(o=>o.id===oid);
          w.orders[i]=M.removeDelivery(w.orders[i],bid);
        });
        orderDetail(oid);
      }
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
      if (confirm('刪除此支出？'))
        await commit((s, w) => (w.expenses = w.expenses.filter((e) => e.id !== id)));
      break;
    case 'print':
      window.print();
      break;
    case 'export':
      exportCSV(id);
      break;
    case 'quick-save':
      await saveNow();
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
// The team and dashboard panels may be rendered repeatedly. Register once at app boot,
// independent of any product/photo dialog.
document.addEventListener('change', (e) => {
  if (e.target.id === 'presence-interval' && cloud && page === 'team')
    setPresenceInterval(e.target.value);
  if(e.target.id==='hot-rank-limit' && page==='home' && c())
    setHotRankCount(e.target.value);
});
dialog.addEventListener('close', () => {
  if (!dialog.open) dialog.replaceChildren();
});
window.addEventListener('storage', syncDevice);
window.addEventListener('pageshow', (event) => {
  if (event.persisted) {checkAccess();resumePresence();}
});
document.addEventListener('visibilitychange', () => {checkAccess();resumePresence();});
window.addEventListener('hashchange', () => {
  if(takeInvite())return;
  if (!config || !/(?:^#|&)(access_token|refresh_token|type|error|error_code)=/.test(location.hash))
    return;
  if (cloud || resetClient) history.replaceState(null, '', location.pathname);
  else startAccount();
});
window.addEventListener('pagehide', () => {
  if (resetClient) loginScreen('重設程序已關閉，請重新申請。');
});
dialog.addEventListener('cancel', (e) => {
  if (dialog.querySelector('#modal-form')?.dataset.busy) e.preventDefault();
});
window.addEventListener('online', () => {
  if (waitingForCloud) {
    reopen();
    return;
  }
  checkAccess();resumePresence();
  if (!dialog.open && (!config || cloud)) render();
});
window.addEventListener('offline', () => {
  resetPresenceView();updatePresencePanel();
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
if (config || !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname))
  {takeInvite();await startAccount();}
else
  try {
    ({ state, meta } = await S.load());
    if (!state.active && state.cycles.length) state.active = state.cycles[0].id;
    render();
  } catch (e) {
    app.textContent = '無法讀取本機資料。請勿清除瀏覽器資料，建議聯絡管理員：' + e.message;
  }

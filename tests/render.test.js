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

test('V2.6.1 product editor preview, confirm, cancellation and idempotent correction via DOM double',async()=>{
  const ctx=context();
  const code=funcs+`
  (async()=>{
    const x=M.demoCycle(),[candy,peanut,spicy,peas,beans,b1,b2]=x.products;
    b1.components=M.presetComponents(x,b1);b2.components=M.presetComponents(x,b2);
    for(const p of [b1,b2]) Object.assign(p,M.inventoryFields(false,[]));
    const wrong=x.orders.flatMap(o=>o.lines).filter(l=>l.productId===b2.id);
    for(const l of wrong) l.components=M.components(b1);
    state={schema:1,active:x.id,cycles:[x]};
    const snapshot=JSON.stringify(state);
    const make=()=>({value:'',style:{},children:[],addEventListener(){},querySelectorAll(){return []}});
    const els=new Map();
    for(const key of ['#bundle-editor','#component-rows','#single-inventory','#bundle-preview','#history-preview','#component-add','#component-preset','#photo-file','#photo-preview','#photo-frame','#photo-controls','[data-act="photo-clear"]','#photo-layout','#photo-scale','#photo-x','#photo-y','[type=submit]','#photo-scale-text','#photo-position','#photo-reset']) els.set(key,make());
    const rows=els.get('#component-rows');
    const rowEls=b2.components.map(r=>({querySelector(sel){return {value:sel.includes('componentProduct')?r.productId:String(r.qty)}}}));
    rows.children=rowEls;rows.querySelectorAll=(s)=>s==='.bundle-entry'?rowEls:[];
    const form={elements:{productKind:{value:'bundle'},inventoryEnabled:{value:'no'},historyMode:{value:'future'}},querySelector(s){return els.get(s)}};
    let submit,html,confirmText,accept=false;
    modal=(title,body,callback)=>{html=body;submit=callback;return form};
    globalThis.confirm=(msg)=>{confirmText=msg;return accept};
    commit=async fn=>{const next=structuredClone(state);fn(next,next.cycles[0]);M.validate(next);state=next};
    productModal(b2.id);
    const box=els.get('#history-preview');
    const before=box.innerHTML;
    form.elements.historyMode.value='all';form.elements.historyMode.onchange();
    const after=box.innerHTML;
    const fields=new Map([['sku',b2.sku],['name',b2.name],['unit',b2.unit],['productKind','bundle'],['historyMode','all'],['note',b2.note],...x.tiers.map((t,i)=>['price'+i,M.decimal(b2.prices[t])])]);
    let rejected=false;
    try{await submit(fields)}catch(e){rejected=e.message.includes('未改動')}
    const unchanged=JSON.stringify(state)===snapshot;
    accept=true;await submit(fields);
    const corrected=state.cycles[0];
    const correctedParts=corrected.orders.flatMap(o=>o.lines).filter(l=>l.productId===b2.id).every(l=>M.sameComponents(l.components,b2.components));
    return {html,before,after,confirmText,rejected,unchanged,correctedParts,afterUsage:M.componentQty(corrected,peas),beforeUsage:M.componentQty(x,peas)};
  })()`;
  const r=await vm.runInContext(code,ctx);
  assert.match(r.html,/全部既有訂單（含已設定組成）/);
  assert.match(r.before,/既有訂單組成與目前設定不同/);
  assert.match(r.after,/原味豌豆酥/);
  assert.match(r.after,/總用量：6 → 8/);
  assert.match(r.confirmText,/僅更新此商品的組成快照/);
  assert.equal(r.rejected,true);assert.equal(r.unchanged,true);
  assert.equal(r.correctedParts,true);assert.equal(r.afterUsage-r.beforeUsage,2);
});

test('V2.7 presence preference, isolated display timer, manual refresh and unchanged heartbeat', async()=>{
  const ctx=context(), timers=new Map(), stored=new Map(), calls=[];
  let id=0;
  const nodes={
    '#presence-status-body':{setAttribute(k,v){this[k]=v}},
    '#presence-refresh':{},
  };
  Object.assign(ctx,{
    document:{querySelector:s=>nodes[s]||null,hidden:false},
    setInterval:(fn,ms)=>{timers.set(++id,{fn,ms});return id},
    clearInterval:i=>timers.delete(i),
    localStorage:{getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,v)},
    request:async(name,args)=>{
      calls.push({name,args});
      return {asOf:'2026-12-20T12:00:00Z',members:[{name:'測試',email:'demo@example.test',online:calls.length%2===1,self:true}]};
    },
    verify:(condition,message)=>assert.ok(condition,message),
    calls,timers,nodes,stored
  });
  await vm.runInContext(funcs+`
    (async()=>{
      cloud={role:'owner',rpc:request};presenceSession='test-session';page='team';
      verify(presenceRefreshSeconds===30,'default');
      verify(presencePanel().includes('30 秒（預設）') && presencePanel().includes('立即更新'),'controls');
      presenceTimer=setInterval(()=>pollPresence(false),30000);
      schedulePresenceRefresh();
      verify(timers.size===2 && timers.get(presenceRefreshTimer).ms===30000,'initial schedules');
      setPresenceInterval(10);
      await pollPresence(true);
      verify(timers.size===2 && timers.get(presenceRefreshTimer).ms===10000,'10-second schedule');
      verify(calls.length===1 && nodes['#presence-status-body'].innerHTML.includes('1 人在線'),'coalesced display');
      verify(stored.get(presencePreferenceKey)==='10' && readPresenceInterval()===10,'persisted preference');
      const previous=presence;
      await timers.get(presenceTimer).fn();
      verify(presence===previous && calls.length===2,'heartbeat alone does not republish roster');
      await timers.get(presenceRefreshTimer).fn();
      verify(calls.length===3,'auto refresh runs');
      const before=presenceRefreshTimer;
      await refreshPresenceNow();
      verify(calls.length===4 && presenceRefreshTimer!==before && !timers.has(before),'manual refresh resets timer');
      verify(nodes['#presence-status-body'].innerHTML.includes('0 人在線'),'manual updates result');
      for(const n of [15,30,60]) {
        setPresenceInterval(n); await pollPresence(true);
        verify(timers.get(presenceRefreshTimer).ms===n*1000 && timers.size===2, 'switch interval '+n);
      }
      setPresenceInterval(999);
      verify(presenceRefreshSeconds===60 && stored.get(presencePreferenceKey)==='60','invalid interval rejected');
      stored.set(presencePreferenceKey,'999');verify(readPresenceInterval()===30,'invalid saved interval falls back');
      page='home';schedulePresenceRefresh();
      verify(timers.size===1 && timers.has(presenceTimer),'leave page stops display timer only');
      page='team'; schedulePresenceRefresh();
      verify(timers.size===2,'reenter');
      document.hidden=true;
      const count=calls.length;
      await timers.get(presenceTimer).fn();await timers.get(presenceRefreshTimer).fn();
      verify(calls.length===count,'background pauses requests');
      document.hidden=false;resumePresence();await pollPresence(true);
      verify(calls.length===count+1,'foreground refresh');
      verify(calls.every(c=>c.name==='rb_presence' && c.args.p_online),'presence only, no ledger writes');
    })()`,ctx);
});

test('V2.7 presence coalesces requests, recovers from failure and ignores pre-offline responses',async()=>{
  const ctx=context(), status={setAttribute(){}}, button={};
  Object.assign(ctx,{
    document:{hidden:false,querySelector:s=>s==='#presence-status-body'?status:s==='#presence-refresh'?button:null},
    verify:(condition,message)=>assert.ok(condition,message), status, button
  });
  await vm.runInContext(funcs+`
    (async()=>{
      page='team';presenceSession='session';
      let resolve, calls=0;
      cloud={role:'owner',rpc:()=>{calls++;return new Promise(r=>resolve=r)}};
      const result={asOf:'2026-12-20T12:00:00Z',members:[{name:'測試',email:'demo@example.test',online:true}]};
      const heartbeat=pollPresence(false), display=pollPresence(true);
      verify(calls===1 && button.disabled && button.textContent==='更新中…','shared request and loading');
      resolve(result);await Promise.all([heartbeat,display]);
      verify(!button.disabled && status.innerHTML.includes('最近確認：'),'successful last update');
      const pending=pollPresence(true), oldResolve=resolve;
      navigator.onLine=false;resetPresenceView();updatePresencePanel();
      verify(button.disabled && status.innerHTML.includes('暫未確認'),'offline unknown');
      navigator.onLine=true;
      const newer=pollPresence(true);oldResolve(result);await pending;
      verify(presence===null && button.disabled,'discard old response');
      resolve(result);await newer;
      verify(presence.members.length===1 && !button.disabled,'online recovery');
      cloud.rpc=async()=>{throw Error('network')};await pollPresence(true);
      verify(!presence && status.innerHTML.includes('暫未確認') && !button.disabled,'failure supports retry');
      cloud.rpc=async()=>result;await pollPresence(true);
      verify(status.innerHTML.includes('1 人在線'),'retry');
      const departing=pollPresence(true);await departing;
      resetPresenceView();cloud=null;presenceSession=null;await pollPresence(true);
      verify(!presence,'logout clears roster');
    })()`,ctx);
});

test('V2.7.1 interval change is wired once at app startup, saves without opening photos, and restores on reload', async()=>{
  // Execute actual top-level startup/event registrations, stopping only before
  // the asynchronous account/book boot. No image viewer or product editor is opened.
  const start = raw.indexOf('const $ =');
  const end = raw.lastIndexOf("if (config || !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname))");
  assert.ok(end > start);
  const startup = raw.slice(start,end);
  const saved = new Map();
  const key = 'robbit.presence.refreshSeconds';
  function boot() {
    const handlers = new Map(), timers = new Map(), calls = [];
    let timerId = 0;
    const storage = {
      getItem: k => saved.get(k) ?? null,
      setItem: (k,v) => saved.set(k,v)
    };
    const status={setAttribute(){}}, button={};
    const dialog={addEventListener(){}};
    const ctx = context();
    Object.assign(ctx,{
      document:{
        hidden:false,
        querySelector:s=>({'#app':{},'#dialog':dialog,'#presence-status-body':status,'#presence-refresh':button}[s]||null),
        addEventListener(type,handler) {
          if(!handlers.has(type)) handlers.set(type,[]);
          handlers.get(type).push(handler);
        }
      },
      window:{addEventListener(){}}, navigator:{onLine:true},
      localStorage:storage,
      setInterval:(fn,ms)=>{timers.set(++timerId,{fn,ms});return timerId;},
      clearInterval:id=>timers.delete(id),
      request:async(name,args)=>{
        calls.push({name,args});
        return {asOf:new Date().toISOString(),members:[]};
      }
    });
    vm.runInContext(startup,ctx);
    assert.equal(handlers.get('change')?.length,1,'exactly one delegated change listener at app startup');
    // Enter the team page, as a manager on a fresh browser with no other modal used.
    vm.runInContext("cloud={role:'manager',rpc:request};presenceSession='fresh';page='team';schedulePresenceRefresh()",ctx);
    return {ctx,handlers,timers,calls,status,button};
  }
  const first=boot();
  const dispatch=(b,id,value)=>b.handlers.get('change').forEach(h=>h({target:{id,value}}));
  assert.equal(vm.runInContext('presenceRefreshSeconds',first.ctx),30);
  // Real UI change handler, not a direct call of the setter.
  dispatch(first,'presence-interval','15');
  await vm.runInContext('pollPresence(true)',first.ctx);
  assert.equal(saved.get(key),'15');
  assert.equal(vm.runInContext('presenceRefreshSeconds',first.ctx),15);
  assert.match(vm.runInContext('presencePanel()',first.ctx),/<option value="15" selected>/);
  assert.deepEqual([...first.timers.values()].map(t=>t.ms),[15000]);
  assert.equal(first.calls.length,1);
  dispatch(first,'unrelated','60');
  dispatch(first,'presence-interval','999');
  assert.equal(saved.get(key),'15');
  vm.runInContext("page='home';schedulePresenceRefresh()",first.ctx);
  dispatch(first,'presence-interval','10');
  assert.equal(saved.get(key),'15');
  assert.equal(first.timers.size,0);
  // Re-evaluate all startup code with the same storage, like a new page.
  const second=boot();
  assert.equal(vm.runInContext('presenceRefreshSeconds',second.ctx),15);
  assert.match(vm.runInContext('presencePanel()',second.ctx),/<option value="15" selected>/);
  assert.deepEqual([...second.timers.values()].map(t=>t.ms),[15000]);
  // A fresh app with no preference still uses the default.
  saved.clear();
  const third=boot();
  assert.equal(vm.runInContext('presenceRefreshSeconds',third.ctx),30);
});

test('V2.8.0 delivery detail, entry, customer progress and safe note exclusion', () => {
  const c=M.demoCycle(), o=c.orders[0];
  o.fulfillment='未出貨';o.lines=[{...o.lines[0],qty:30}];
  const b={id:'batch-1',date:o.date,note:'<hidden note>',items:[{productId:o.lines[0].productId,qty:4}]};
  const next=M.saveDelivery(o,b);
  const ctx=context();ctx.order=next;
  const section=vm.runInContext(funcs+'\ndeliverySection(order,false)',ctx);
  assert.match(section,/部分交付/);
  assert.match(section,/26/);
  assert.match(section,/&lt;hidden note&gt;/);
  assert.match(section,/data-act="delivery-edit"/);
  assert.doesNotMatch(vm.runInContext('deliverySection(order,true)',ctx),/data-act="delivery-new"|data-act="delivery-edit"/);
  const customer=readFileSync(new URL('../customer.js',import.meta.url),'utf8');
  const helper=customer.slice(customer.indexOf('const app ='),customer.indexOf('for (const event'));
  const view={...next,deliveryProgress:[{name:'禮盒',unit:'組',ordered:30,delivered:4}],deliveries:[{date:o.date,note:'SECRET',items:[{name:'禮盒',unit:'組',qty:4}]}]};
  ctx.view=view;
  // Customer helper has its own lexical scope.
  const receipt=vm.runInContext('(()=>{'+helper+';return handover(view)})()',ctx);
  assert.match(receipt,/歷次交付紀錄/);
  assert.match(receipt,/26/);
  assert.doesNotMatch(receipt,/SECRET|data-act=/);
});

test('V2.9.0 quantity export is available on all four manager pages even in archived periods',()=>{
  for(const p of ['home','products','orders','finance']){
    const html=evalPage(p,true,true);
    assert.match(html,/data-act="export" data-id="product-quantities"/,p);
    assert.match(html,/匯出商品訂購量/,p);
  }
});

test('V2.9.0 ranking count redraws, persists device preference, and quantity export ignores filters',()=>{
  const saved=new Map(), downloads=[], start=raw.indexOf('const $ =');
  const end=raw.lastIndexOf("if (config || !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname))");
  function boot(){
    const ctx=context(), handlers=new Map(), fields=new Map();
    for(const id of ['#hot-rank-limit','#hot-rank-list','#hot-rank-status','#hot-rank-all'])
      fields.set(id,{value:'',innerHTML:'',textContent:'',setAttribute(k,v){this[k]=v}});
    fields.set('#dialog',{addEventListener(){}});
    fields.set('#app',{});
    Object.assign(ctx,{
      document:{querySelector:k=>fields.get(k)||null,addEventListener:(kind,handler)=>handlers.set(kind,handler)},
      window:{addEventListener(){}},
      localStorage:{getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)},
      S:{download:(...args)=>downloads.push(args)}
    });
    vm.runInContext(raw.slice(start,end),ctx);
    vm.runInContext("const x=M.demoCycle();state={schema:1,active:x.id,cycles:[x]};page='home';const before=JSON.stringify(state);",ctx);
    return {ctx,fields,change:handlers.get('change')};
  }
  const first=boot(), counts=()=>first.fields.get('#hot-rank-list').innerHTML.match(/hot-rank-row/g)?.length||0;
  assert.match(vm.runInContext('hotRankPanel(x)',first.ctx),/value="5"/);
  first.change({target:{id:'hot-rank-limit',value:'2'}});
  assert.equal(counts(),2);
  assert.equal(saved.get('robbit.sales.rankLimit'),'2');
  vm.runInContext("setHotRankCount('all')",first.ctx);
  assert.equal(counts(),7);
  assert.equal(first.fields.get('#hot-rank-all')['aria-pressed'],'true');
  assert.equal(saved.get('robbit.sales.rankLimit'),'all');
  const second=boot();
  assert.match(vm.runInContext('hotRankPanel(x)',second.ctx),/aria-pressed="true"/);
  vm.runInContext("query='不存在';orderFilter='已取消';shippingFilter='已交付';exportCSV('product-quantities');",first.ctx);
  assert.equal(downloads.length,1);
  assert.ok(downloads[0][0].endsWith('_product-quantities.csv'));
  assert.equal(downloads[0][1],vm.runInContext('M.csv(M.productOrderQuantityRows(x))',first.ctx));
  assert.equal(vm.runInContext('JSON.stringify(state)===before',first.ctx),true);
});

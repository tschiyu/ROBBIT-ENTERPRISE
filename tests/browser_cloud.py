"""Exercise real browser UI and PostgreSQL. Only Supabase Auth and HTTP gateway are simulated."""

import json, os, sys, threading, base64, hashlib, secrets, tempfile
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from testdb import ADMIN, OTHER, ROOT, database, call, sample
from urllib.parse import urlsplit, parse_qs

BASE_HOST = "https://mockrobbitvtestabcde.supabase.co"
CONFIG = {"url": BASE_HOST, "key": "sb_publishable_fake_0000000000000000"}


class Site(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path == "/config.js":
            self.send_response(200)
            self.send_header("Content-Type", "text/javascript;charset=UTF-8")
            self.end_headers()
            self.wfile.write(("export const config=" + json.dumps(CONFIG) + ";").encode())
        else:
            super().do_GET()


class AuthMail:
    """In-memory Auth and inbox fixtures. Only generated example.test addresses are accepted."""

    mail = "mia@example.test"
    uid = "00000000-0000-4000-8000-000000000003"

    def __init__(self, db, url):
        self.db = db
        self.url = url
        self.confirmed = False
        self.password = None
        self.challenge = None
        self.resent = False
        self.tokens = {}
        self.refreshes = 0
        self.fail_refresh = False

    def confirm(self):
        self.db(f"update auth.users set email_confirmed_at=now() where id='{self.uid}';")
        self.confirmed = True
        return self.url + "#type=signup&access_token=" + self.uid + "&refresh_token=fixture"

    def route(self, req, reply, path, query, body, who):
        def session(uid, email):
            refresh = "fixture-only-" + secrets.token_hex(24)
            self.tokens[refresh] = (uid, email)
            return reply(
                dict(
                    access_token=uid,
                    refresh_token=refresh,
                    expires_in=3600,
                    user=dict(id=uid, email=email),
                )
            )

        if path == "/settings":
            assert req.method == "GET"
            return reply(
                {"disable_signup": False, "mailer_autoconfirm": False, "external": {"email": True}}
            )
        if path in ("/signup", "/recover", "/resend"):
            assert req.method == "POST" and query["redirect_to"] == [self.url]
            assert body["email"] == self.mail
        if path == "/signup":
            assert body["data"] == {"robbit_name": "林怡安", "robbit_application": "team-v1"}
            self.password = body["password"]
            meta = json.dumps(body["data"], ensure_ascii=False).replace("'", "''")
            self.db(f"""insert into auth.users(id,email,confirmation_sent_at,raw_user_meta_data)
             values('{self.uid}','{self.mail}',now(),'{meta}');""")
            return reply({"id": self.uid})
        if path == "/resend":
            assert body["type"] == "signup"
            self.resent = True
            return reply({})
        if path == "/recover":
            assert body["code_challenge_method"] == "s256"
            self.challenge = body["code_challenge"]
            return reply({})
        if path == "/token":
            if query["grant_type"] == ["refresh_token"]:
                if self.fail_refresh:
                    return reply(dict(message="unavailable"), 503)
                previous = self.tokens.pop(body["refresh_token"], None)
                if not previous:
                    return reply(dict(error_code="refresh_token_not_found"), 400)
                self.refreshes += 1
                return session(*previous)
            if query["grant_type"] == ["pkce"]:
                actual = (
                    base64.urlsafe_b64encode(
                        hashlib.sha256(body["code_verifier"].encode()).digest()
                    )
                    .decode()
                    .rstrip("=")
                )
                if actual != self.challenge or body["auth_code"] != "demo-reset":
                    return reply({"error_code": "flow_state_expired"}, 400)
                self.challenge = None
                return session(self.uid, self.mail)
            assert query["grant_type"] == ["password"]
            email = body["email"]
            if email == self.mail:
                if not self.confirmed:
                    return reply({"error_code": "email_not_confirmed"}, 400)
                if self.password != body["password"]:
                    return reply({"error_code": "invalid_credentials"}, 400)
                return session(self.uid, email)
            return session(ADMIN if email == "owner@example.test" else OTHER, email)
        if path == "/user":
            assert who == self.uid
            if req.method == "PUT":
                assert body.get("current_password", self.password) == self.password
                self.password = body["password"]
            else:
                assert req.method == "GET"
            return reply(
                dict(id=self.uid, email=self.mail, email_confirmed_at="2026-12-17T00:00:00Z")
            )
        if path == "/logout":
            assert query["scope"][0] in ("local", "global")
            if query["scope"] == ["global"]:
                self.tokens = {k: v for k, v in self.tokens.items() if v[0] != who}
            return reply({})
        raise AssertionError(path)


def endpoint(db, calls, auth):
    def serve(route):
        req = route.request
        path = urlsplit(req.url).path

        def reply(data, code=200):
            route.fulfill(
                status=code,
                content_type="application/json",
                body=json.dumps(data),
                headers={"Access-Control-Allow-Origin": "*", "Cache-Control": "no-store"},
            )

        if req.method == "OPTIONS":
            return reply({})
        assert req.headers.get("apikey") == CONFIG["key"]
        body = req.post_data_json if req.post_data else {}
        who = req.headers.get("authorization", "").removeprefix("Bearer ") or None
        if path.startswith("/auth/v1/"):
            return auth.route(
                req,
                reply,
                path.removeprefix("/auth/v1"),
                parse_qs(urlsplit(req.url).query),
                body,
                who,
            )
        assert req.method == "POST" and path.startswith("/rest/v1/rpc/")
        fn = path.split("/")[-1]
        calls.append(fn)
        try:
            value = call(db, fn, body, who)
            if fn == "rb_statement":
                assert not who and set(body) == {"p_proof"}
                for word in [
                    "private",
                    '"cost"',
                    '"tier"',
                    "shippingCost",
                    "photoFrame",
                    '"inventory"',
                    '"components"',
                    '"receipts"',
                    '"stock"',
                    '"image"',
                    '"expenses"',
                    '"totalExpense"',
                    '"cashBalance"',
                    '"phone"',
                    '"note"',
                    '"productId"',
                ]:
                    assert word not in json.dumps(value)
            return reply(value)
        except RuntimeError as e:
            for problem in ["ADMIN_REQUIRED", "REVISION_CONFLICT", "LINK_CHANGED", "BAD_INVITE", "OWNER_REQUIRED", "SCOPE_DENIED", "REVIEW_CHANGED"]:
                if problem in str(e):
                    return reply({"message": problem}, 403 if problem == "ADMIN_REQUIRED" else 400)
            raise

    return serve


def stored_credentials(page):
    return page.evaluate("""()=>new Promise((yes,no)=>{
      const req=indexedDB.open('robbit-device-session-v1');
      req.onsuccess=()=>{
        const db=req.result;
        const q=db.transaction('sessions').objectStore('sessions').getAll();
        q.onsuccess=()=>{
          for (const row of q.result) {
            if(row.key.extractable||row.key.algorithm.name!=='AES-GCM'||!(row.data instanceof ArrayBuffer)||row.refresh||row.token)no('unexpected credential');
          }
          db.close(); yes(q.result.length)
        }
      }
    })""")


PRESENCE_PREF = "robbit.presence.refreshSeconds"


def assert_presence_pref(page, seconds):
    assert page.evaluate("(key) => localStorage.getItem(key)", PRESENCE_PREF) == str(seconds)


def assert_only_presence_pref(page, seconds):
    # No login token/tag, identity, PKCE verifier, or other residual state is permitted.
    assert page.evaluate("Object.fromEntries(Object.entries(localStorage))") == {
        PRESENCE_PREF: str(seconds)
    }
    assert page.evaluate("sessionStorage.length") == 0


def exercise(db, browser, url, out):
    errors = []
    calls = []
    auth = AuthMail(db, url)

    def new():
        ctx = browser.new_context(
            viewport={"width": 1370, "height": 910},
            locale="zh-TW",
            timezone_id="Asia/Taipei",
            service_workers="block",
            device_scale_factor=1.25 if out else 1,
        )
        ctx.route(BASE_HOST + "/**", endpoint(db, calls, auth))
        page = ctx.new_page()
        page.set_default_timeout(6000)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("dialog", lambda d: d.accept())
        return page

    def shot(name, p, selector=None):
        if not out:
            return
        out.mkdir(exist_ok=True, parents=True)
        p.mouse.move(0, 0)
        p.evaluate("document.activeElement?.blur()")
        p.add_style_tag(content="#toast{display:none!important}")
        target = p.locator(selector) if selector else p
        target.screenshot(path=str(out / (name + ".png")), animations="disabled")

    def button(p, name):
        return p.get_by_role("button", name=name, exact=True)

    def nav(name):
        button(admin.locator(".sidebar"), name).click()

    def login(p, user="owner@example.test"):
        p.locator("[name=email]").fill(user)
        p.locator("[name=password]").fill("test-only")
        p.locator("#login-form button").click()

    def width(p, w, h=875):
        p.set_viewport_size(dict(width=w, height=h))
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), (
            p.url.split("#")[0],
            w,
        )

    def close(p):
        button(p.locator("dialog"), "關閉").click()

    if out:
        local = new()
        local.route(
            url + "config.js",
            lambda route: route.fulfill(
                status=200,
                body="export const config = null;",
                content_type="application/javascript",
            ),
        )
        local.goto(url)
        expect(local.locator(".onboarding")).to_be_visible()
        button(local, "體驗示範週期").click()
        expect(local.locator(".demo-banner")).to_be_visible()
        shot("local-save", local, ".top")
        local.close()
    admin = new()
    admin.goto(url)
    expect(admin.locator("#login-form")).to_be_visible()
    assert not calls
    shot("login", admin)
    login(admin, "unassigned@example.test")
    expect(admin.locator("#login-info")).to_contain_text("沒有管理權限")
    assert not admin.locator(".sidebar").count()
    login(admin)
    expect(admin.locator(".onboarding")).to_be_visible()
    shot("onboarding", admin)
    button(admin, "體驗示範週期").click()
    expect(admin.locator(".demo-banner")).to_be_visible()
    assert not "rb_save" in calls
    button(admin, "移除示範").click()
    expect(admin.locator(".onboarding")).to_be_visible()
    nav("備份")
    doc = sample()
    # The real prior schema includes historical unit and line costs. New UI
    # must ignore these values without corrupting the original stored data.
    sample_cycle = doc["cycles"][0]
    sample_cycle["products"][0]["cost"] = 10500
    sample_cycle["products"][0]["pack"] = 500
    sample_cycle["orders"][0]["lines"][0]["cost"] = 11000
    admin.locator("#restore-input").set_input_files(
        {"name": "demo.json", "mimeType": "application/json", "buffer": json.dumps(doc).encode()}
    )
    expect(admin.locator("#cycle-picker option")).to_have_text("冬季禮盒預購")
    expect(admin.locator("#content")).to_contain_text("還原前自動快照")
    assert call(db,"rb_open")["state"]==doc
    nav("總覽")
    expect(admin.locator("#content")).not_to_contain_text("待補成本")
    expect(admin.locator("#content")).to_contain_text("收支結餘")
    shot("dashboard", admin)
    expect(admin.locator(".top .help")).to_have_attribute("href", "./UserManual.pdf")
    assert admin.request.get(url + "UserManual.pdf").body().startswith(b"%PDF-")
    for size in (320, 360, 390, 768, 1100, 1440):
        width(admin, size)
    width(admin, 390, 844)
    shot("mobile", admin)
    expect(admin.locator(".mobile-brand .help")).to_be_visible()
    width(admin, 1370, 910)
    nav("週期")
    button(admin, "＋ 建立週期").click()
    admin.locator("input[name=name]").fill("新春預購")
    admin.locator("select[name=copy]").select_option("template")
    shot("cycle", admin, "dialog")
    close(admin)
    nav("商品")
    expect(admin.locator("#content")).not_to_contain_text("成本")
    expect(admin.locator("#content")).not_to_contain_text("價差")
    shot("products", admin)
    candy=admin.locator(".product").filter(has=admin.get_by_role("heading",name="古早味花生糖",exact=True))
    expect(candy.locator(".photo")).to_have_class("photo has-image photo-auto")
    candy.locator("[data-act=product-edit]").click()
    width(admin, 1370, 1550)
    assert not admin.locator("[name=cost],[name=pack]").count()
    shot("product", admin, "dialog")
    admin.locator("#photo-layout").select_option("cover")
    admin.locator("#photo-scale").press("Home")
    for _ in range(50): admin.locator("#photo-scale").press("ArrowRight")
    expect(admin.locator("#photo-scale-text")).to_have_text("150%")
    shot("photo-editor", admin, ".photo-editor")
    button(admin.locator("dialog"), "儲存").click()
    expect(admin.locator("dialog")).not_to_be_visible()
    live=call(db,"rb_open")["state"]["cycles"][0]["products"][0]
    assert live["image"]==sample_cycle["products"][0]["image"]
    assert live["photoFrame"]=={"mode":"cover","zoom":150,"x":50,"y":50}
    expect(candy.locator(".photo")).to_have_class("photo has-image photo-cover")
    assert live["inventory"]["enabled"] and live["stock"]==sample_cycle["products"][0]["stock"]
    assert live["inventory"]["receipts"][0]["qty"]==sample_cycle["products"][0]["stock"]
    candy.locator("[data-act=inventory-manage]").click()
    expect(admin.locator("[name=receiptQty]")).to_have_value(str(live["stock"]))
    admin.locator("[name=receiptQty]").fill("500")
    admin.locator("#receipt-add").click()
    admin.locator("[name=receiptQty]").first.fill("200")
    expect(admin.locator("#inv-total")).to_have_text("700")
    shot("inventory-edit",admin,"dialog")
    button(admin.locator("dialog"),"儲存").click()
    expect(admin.locator("dialog")).not_to_be_visible()
    live=call(db,"rb_open")["state"]["cycles"][0]["products"][0]
    assert live["stock"]==700 and sorted(r["qty"] for r in live["inventory"]["receipts"])==[200,500]
    nav("總覽")
    shot("inventory-overview",admin,".inventory-overview")
    nav("商品")
    shot("inventory-products",admin,".product-grid")

    # Existing V2.5 gift boxes are ordinary products. Explicitly adopt their
    # historical sale lines; the ledger stores per-order component snapshots.
    before=call(db,"rb_open")["state"]["cycles"][0]
    pids=[p["id"] for p in before["products"]]
    historical=lambda pid: sum(l["qty"] for o in before["orders"] if not o["canceled"] for l in o["lines"] if l["productId"]==pid)
    for j,indices in [(5,[0,1,2]),(6,[0,3,4])]:
        gift=admin.locator(".product").filter(has=admin.get_by_role("heading",name=before["products"][j]["name"],exact=True))
        gift.locator("[data-act=product-edit]").click()
        admin.locator("[name=productKind]").select_option("bundle")
        expect(admin.locator(".bundle-entry")).to_have_count(3)
        assert admin.locator("[name=componentProduct]").evaluate_all("(es)=>es.map(e=>e.value)")==[pids[i] for i in indices]
        expect(admin.locator("[name=historyMode]")).to_have_value("missing")
        if j==5:
            width(admin,1370,1510)
            shot("bundle-editor",admin,"#bundle-editor")
        button(admin.locator("dialog"),"儲存").click()
        expect(admin.locator("dialog")).not_to_be_visible()
        curr=call(db,"rb_open")["state"]["cycles"][0]
        parts=[{"productId":pids[i],"qty":1} for i in indices]
        assert curr["products"][j]["components"]==parts and curr["products"][j]["stock"] is None
        assert curr["products"][j]["inventory"]["receipts"][0]["qty"]==before["products"][j]["stock"]
        assert all(l["components"]==parts for o in curr["orders"] for l in o["lines"] if l["productId"]==pids[j])
        assert [sum(l["price"]*l["qty"] for l in o["lines"]) for o in curr["orders"]]==[sum(l["price"]*l["qty"] for l in o["lines"]) for o in before["orders"]]
    expect(candy.locator(".photo-badge")).to_have_text("在庫："+str(700-historical(pids[0])-historical(pids[5])-historical(pids[6])))
    # Simulate V2.6.0 saved wrong snapshot, then repair unchanged catalog recipe.
    stable=call(db,"rb_open")["state"]["cycles"][0]
    gift.locator("[data-act=product-edit]").click()
    admin.locator("[name=componentProduct]").nth(1).select_option(pids[1])
    admin.locator("[name=componentProduct]").nth(2).select_option(pids[2])
    admin.locator("[name=historyMode]").select_option("all")
    button(admin.locator("dialog"),"儲存").click()
    expect(admin.locator("dialog")).not_to_be_visible()
    gift.locator("[data-act=product-edit]").click()
    admin.locator("#component-preset").click()
    expect(admin.locator("[name=historyMode]")).to_have_value("future")
    button(admin.locator("dialog"),"儲存").click()
    expect(admin.locator("dialog")).not_to_be_visible()
    gift.locator("[data-act=product-edit]").click()
    admin.locator("[name=historyMode]").select_option("all")
    shot("history-correction",admin,".bundle-history-settings")
    button(admin.locator("dialog"),"儲存").click()
    expect(admin.locator("dialog")).not_to_be_visible()
    repaired=call(db,"rb_open")["state"]["cycles"][0]
    assert repaired==stable
    print("PASS V2.6.1 cloud correction of existing snapshots preserves all other ledger fields.",flush=True)

    gift.locator("[data-act=bundle-detail]").click()
    shot("bundle-detail",admin,"dialog")
    close(admin)
    admin.locator("#product-filter").select_option("bundle")
    expect(admin.locator("#result-count")).to_have_text("2 筆結果")
    width(admin,960,1050)
    shot("bundle-cards",admin,".product-grid")
    admin.locator("#product-filter").select_option("all")
    gift.locator("[data-act=product-edit]").click()
    width(admin,390,1450)
    expect(admin.locator("#bundle-editor")).to_be_visible()
    assert admin.locator("#bundle-editor").evaluate("(e)=>e.scrollWidth<=e.clientWidth+1")
    shot("bundle-mobile",admin,"#bundle-editor")
    close(admin)
    width(admin,1370,910)
    print("PASS existing gift box conversion, two presets, historical snapshots, shared component stock, persisted PostgreSQL state and mobile composition editor.",flush=True)

    width(admin, 1370, 910)
    # Deterministically delay availability of the viewer image dimensions.
    # Cached asset images may already be decoded on faster CI runners.
    # Keep the real image and browser input; simulate only the unavailable
    # intrinsic width, then restore the native getter and release the load.
    admin.evaluate("""()=>{
      const proto=HTMLImageElement.prototype;
      const native=Object.getOwnPropertyDescriptor(proto,'naturalWidth');
      const completion=Object.getOwnPropertyDescriptor(proto,'complete');
      window.releasePhotoDimensions=()=>{
        Object.defineProperty(proto,'naturalWidth',native);
        Object.defineProperty(proto,'complete',completion);
        document.querySelector('#photo-view-img').dispatchEvent(new Event('load'));
        delete window.releasePhotoDimensions;
      };
      Object.defineProperty(proto,'naturalWidth',{...native,get(){
        return this.id==='photo-view-img'?0:native.get.call(this);
      }});
      Object.defineProperty(proto,'complete',{...completion,get(){
        return this.id==='photo-view-img'?false:completion.get.call(this);
      }});
    }""")
    candy.locator("[data-act=photo-view]").click()
    expect(admin.locator("#photo-view-percent")).to_have_text("100%")
    assert admin.locator("#photo-view-img").evaluate("(e)=>e.naturalWidth")==0
    stage = admin.locator("#photo-view-stage")
    expect(stage).to_have_attribute("aria-busy", "true")
    expect(admin.locator("#photo-minus")).to_be_disabled()
    admin.locator("#photo-view-zoom").press("End")
    expect(admin.locator("#photo-view-percent")).to_have_text("400%")
    expect(admin.locator("#photo-view-zoom")).to_have_value("400")
    expect(admin.locator("#photo-plus")).to_be_disabled()
    admin.locator("#photo-minus").click()
    expect(admin.locator("#photo-view-percent")).to_have_text("375%")
    admin.locator("#photo-view-reset").click()
    expect(admin.locator("#photo-view-percent")).to_have_text("100%")
    admin.locator("#photo-plus").click()
    expect(admin.locator("#photo-view-percent")).to_have_text("125%")
    admin.locator("#photo-view-zoom").press("End")
    expect(admin.locator("#photo-view-percent")).to_have_text("400%")
    admin.evaluate("window.releasePhotoDimensions()")
    expect(stage).to_have_attribute("aria-busy", "false")
    admin.wait_for_function("""()=>{const im=document.querySelector('#photo-view-img'),s=document.querySelector('#photo-view-stage');
      if(!im.complete||!im.naturalWidth)return false;
      const scale=Math.min(s.clientWidth/im.naturalWidth,s.clientHeight/im.naturalHeight);
      return Math.abs(im.clientWidth-Math.floor(im.naturalWidth*scale*4))<=1
        && Math.abs(im.clientHeight-Math.floor(im.naturalHeight*scale*4))<=1
        && s.scrollWidth>s.clientWidth && s.scrollHeight>s.clientHeight;
    }""")
    expect(admin.locator("#photo-view-percent")).to_have_text("400%")
    expect(admin.locator("#photo-view-error")).not_to_be_visible()
    print("PASS zoom before image readiness, latest intent 400%, real dimensions and controls.",flush=True)
    admin.locator("#photo-view-reset").click()
    expect(admin.locator("#photo-view-percent")).to_have_text("100%")
    shot("photo-view",admin,"dialog")
    admin.locator("#photo-view-zoom").press("End")
    expect(admin.locator("#photo-view-percent")).to_have_text("400%")
    admin.locator("#photo-view-reset").click()
    expect(admin.locator("#photo-view-percent")).to_have_text("100%")
    close(admin)
    width(admin, 390, 844)
    candy.locator("[data-act=photo-view]").click()
    admin.locator("#photo-plus").click()
    expect(admin.locator("#photo-view-percent")).to_have_text("125%")
    expect(admin.locator("#photo-view-stage")).to_have_attribute("aria-busy", "false")
    shot("photo-mobile",admin,"dialog")
    close(admin)
    width(admin, 1370, 910)
    nav("訂單")
    admin.locator("#search").fill("森野")
    admin.locator("#order-filter").select_option("collect")
    expect(admin.locator("#result-count")).to_have_text("1 筆結果")
    shot("orders", admin, "#content")
    button(admin, "清除篩選").first.click()
    button(admin, "新增訂單").first.click()
    admin.locator("select[name=customerId]").select_option(doc["cycles"][0]["customers"][0]["id"])
    admin.locator("input[name=qty]").fill("2")
    admin.locator("input[name=initialPaid]").fill("150")
    width(admin, 1370, 1460)
    assert not admin.locator("[name=cost]").count()
    shot("create-order", admin, "dialog")
    admin.locator("select[name=shippingMode]").select_option("buyer")
    admin.locator("input[name=shippingAmount]").fill("60")
    expect(admin.locator("#order-total")).to_contain_text("$460")
    shot("shipping-buyer",admin,".shipping-box")
    admin.locator("select[name=shippingMode]").select_option("free")
    expect(admin.locator("#order-total")).to_contain_text("$400")
    shot("shipping-free",admin,".shipping-box")
    close(admin)
    width(admin, 1370, 910)
    row = (
        admin.locator(".order-table tr").filter(has_text="森野商行").filter(has_text="未出貨").first
    )
    row.locator("[data-act=order-detail]").click()
    shot("detail", admin, "dialog")
    button(admin, "編輯訂單").click()
    width(admin, 1370, 1400)
    assert not admin.locator("[name=cost]").count()
    shot("order", admin, "dialog")
    close(admin)
    width(admin, 1370, 910)
    row.locator("[data-act=payment-new]").click()
    admin.locator("input[name=amount]").fill("100")
    shot("payment", admin, "dialog")
    button(admin, "登記收款").click()
    expect(admin.locator("dialog")).to_contain_text("收款記錄")
    close(admin)
    nav("財務")
    shot("finance", admin)
    live=call(db,"rb_open")["state"]["cycles"][0]
    revenue=sum(sum(l["price"]*l["qty"] for l in o["lines"])-o["discount"]+o["shipping"] for o in live["orders"] if not o["canceled"])
    expense=sum(e["amount"] for e in live["expenses"])+sum((o["shipping"] or o["shippingCost"]) for o in live["orders"] if not o["canceled"])
    expected=admin.evaluate("(n)=>new Intl.NumberFormat('zh-TW',{style:'currency',currency:'TWD',maximumFractionDigits:2,minimumFractionDigits:0}).format(n/100)",revenue-expense)
    expect(admin.locator(".metric").filter(has_text="收支結餘")).to_contain_text(expected)
    expect(admin.locator("#content")).not_to_contain_text("毛利")
    expect(admin.locator("#content")).not_to_contain_text("成本")
    assert live["products"][0]["cost"]==10500 and live["orders"][0]["lines"][0]["cost"]==11000
    button(admin,"＋ 新增支出").click()
    admin.locator("select[name=category]").select_option("商品進貨")
    admin.locator("[name=name]").fill("本批進貨")
    admin.locator("[name=amount]").fill("1800")
    shot("expense",admin,"dialog")
    close(admin)
    width(admin,390,844)
    shot("finance-mobile",admin)
    shot("finance-mobile-metrics",admin,".balance-metrics")
    width(admin,1370,910)
    nav("客戶")
    shot("customers", admin)
    client = admin.locator(".customer-table tr").filter(has_text="森野商行")
    client.locator("[data-act=share]").click()
    shot("issue", admin, "dialog")
    button(admin, "建立分享").click()
    link = admin.locator("#share-url").input_value()
    code = admin.locator("#share-code").input_value()
    assert len(link.split("#")[1]) == 64 and code not in link
    # Use clearly invalid placeholders in the printed illustration, even in this disposable environment.
    if out:
        admin.locator("#share-url").evaluate("(e)=>e.value='https://shop.example/customer.html#…'")
        admin.locator("#share-code").evaluate("(e)=>e.value='XXXX-XXXX-XXXX-XXXX'")
    shot("share", admin, "dialog")
    close(admin)
    nav("備份")
    button(admin, "保存至雲端").click()
    expect(admin.locator("#content")).to_contain_text("整本保存")
    snap = call(db, "rb_snapshots")[0]
    assert "整本保存" in snap["label"]
    assert call(db, "rb_snapshot", {"p_id": snap["id"]}) == call(db, "rb_open")["state"]
    shot("backup", admin)
    shot("save-top", admin, ".top")
    shot("snapshots", admin, "#content .panel:has(h2:text-is('雲端快照'))")
    for w in (320, 390, 700, 701, 750, 960, 1024, 1370):
        width(admin, w, 910)
        expect(button(admin, "保存至雲端")).to_have_count(1)
    for key in ["商品", "訂單", "財務", "客戶", "週期", "備份"]:
        nav(key)
        for w in (320, 360, 390, 768):
            width(admin, w)
        width(admin, 1370, 910)
    viewer = new()
    width(viewer, 390, 844)
    viewer.goto(link)
    expect(viewer.locator("#unlock")).to_be_visible()
    assert "#" not in viewer.url
    shot("gate", viewer)

    def enter(key):
        viewer.locator("[name=code]").fill(key)
        button(viewer, "查看對帳單").click()

    enter("AAAA-BBBB-CCCC-DDDD")
    expect(viewer.locator("#viewer-error")).to_contain_text("不符")
    enter(code)
    expect(viewer.locator(".receipt")).to_have_count(2)
    expect(viewer.locator(".viewer")).to_contain_text("森野商行")
    for secret in ["星禾工作室", "海岸小舖", "private", "成本", "備註", "刪除", "編輯", "轉帳末碼"]:
        expect(viewer.locator("body")).not_to_contain_text(secret)
    assert not viewer.locator("[data-act=quick-save]").count()
    assert viewer.evaluate("localStorage.length+sessionStorage.length") == 0
    assert not viewer.evaluate("indexedDB.databases()")
    for size in (320, 360, 390, 768, 1440):
        width(viewer, size)
    width(viewer, 390, 844)
    shot("statement-mobile", viewer)
    width(viewer, 1080, 960)
    shot("statement", viewer, ".viewer")
    old = viewer.locator(".viewer-total").inner_text()
    nav("訂單")
    row.locator("[data-act=payment-new]").click()
    button(admin, "登記收款").click()
    expect(admin.locator("dialog")).to_contain_text("已收清")
    close(admin)
    button(viewer, "重新整理").click()
    expect(viewer.locator(".viewer-total")).not_to_have_text(old)
    # Record a real pickup on this existing order and verify the customer projection.
    oid=row.get_attribute("data-order-id")
    prior=next(o for o in call(db,"rb_open")["state"]["cycles"][0]["orders"] if o["id"]==oid)
    row.get_by_role("button",name="登記交付",exact=True).click()
    admin.locator("[name=deliveryQty0]").fill("1")
    admin.locator("[name=note]").fill("SECRET DELIVERY NOTE")
    admin.locator("#modal-form [type=submit]").click()
    expect(admin.locator("dialog .delivery-totals strong").nth(1)).to_have_text("1")
    saved=next(o for o in call(db,"rb_open")["state"]["cycles"][0]["orders"] if o["id"]==oid)
    assert saved["lines"]==prior["lines"] and saved["payments"]==prior["payments"]
    assert saved["deliveries"][0]["items"][0]["qty"]==1
    close(admin)
    customer_receipt=viewer.locator(".receipt").filter(has_text=oid[:8].upper())
    button(viewer,"重新整理").click()
    expect(customer_receipt.locator(".delivery-totals strong").nth(1)).to_have_text("1")
    expect(customer_receipt.locator(".delivery-section")).to_contain_text("歷次交付紀錄")
    expect(viewer.locator("body")).not_to_contain_text("SECRET DELIVERY NOTE")
    print("PASS V2.8.0 cloud pickup persists and customer receives safe progress only.")
    button(viewer, "鎖定").click()
    expect(viewer.locator(".receipt")).to_have_count(0)
    enter(code)
    expect(viewer.locator(".receipt")).to_have_count(2)
    nav("備份")
    button(admin, "撤銷").click()
    expect(admin.locator("#content")).to_contain_text("目前沒有有效分享")
    button(viewer, "重新整理").click()
    expect(viewer.locator("#viewer-error")).to_contain_text("失效")
    assert not viewer.locator(".receipt").count()
    # A stale copy of the ledger must not overwrite a concurrent save.
    fresh = call(db, "rb_open")
    call(
        db, "rb_save", dict(p_data=fresh["state"], p_rev=fresh["meta"]["revision"], p_restore=False)
    )
    button(admin, "+ 週期").click()
    admin.locator("[name=name]").fill("過期寫入")
    button(admin, "儲存").click()
    expect(admin.locator(".form-error")).to_contain_text("其他裝置")
    close(admin)
    nav("總覽")
    button(admin, "重新整理").click()
    expect(admin.locator(".side-foot")).to_contain_text("雲端帳本 · "+str(fresh["meta"]["revision"]+1))
    # New team flow. Auth and inbox are simulated, all business decisions use real PostgreSQL.
    applicant = new()
    applicant.goto(url)
    button(applicant, "申請共同管理者").click()
    for w in (320, 360, 390, 768, 1370):
        width(applicant, w, 940)
    applicant.locator("[name=displayName]").fill("林怡安")
    applicant.locator("[name=email]").fill(auth.mail)
    shot("register", applicant, ".login-body")

    def passwords(p, password, container="#login-form", again=None):
        p.locator(container + " [name=password]").fill(password)
        p.locator(container + " [name=again]").fill(again or password)
        p.locator(container + " [type=submit]").click()

    def sign_in(p, password):
        p.locator("#login-form [name=email]").fill(auth.mail)
        p.locator("#login-form [name=password]").fill(password)
        p.locator("#login-form [type=submit]").click()

    def feedback(p, text):
        expect(p.locator("#login-info")).to_contain_text(text)

    old = "Temporary-2026"
    changed = "Updated-test-123"
    reset = "Recovered-test-456"
    passwords(applicant, old, again="mismatch")
    feedback(applicant, "不一致")
    passwords(applicant, old)
    feedback(applicant, "信箱可註冊")
    sign_in(applicant, old)
    feedback(applicant, "尚未驗證")
    button(applicant, "重寄驗證信").click()
    button(applicant.locator("#login-form"), "重寄驗證信").click()
    feedback(applicant, "尚待驗證")
    assert auth.resent and call(db, "rb_team")["members"] == []
    applicant.goto(auth.confirm())
    feedback(applicant, "信箱已驗證")
    assert "#" not in applicant.url
    sign_in(applicant, old)
    feedback(applicant, "等待管理者審核")
    assert not applicant.locator(".sidebar").count()
    shot("pending", applicant, ".login-body")
    nav("管理者")
    expect(admin.locator(".team-panel").first).to_contain_text(auth.mail)
    for w in (320, 360, 390, 768, 1370):
        width(admin, w, 960)
    shot("team", admin, "#content")

    def decide(action, screenshot=False):
        button(admin.locator(".team-row").filter(has_text=auth.mail), action).click()
        if screenshot:
            shot("approve", admin, "dialog")
        button(admin.locator("dialog"), "確認" + action).click()
        expect(admin.locator("dialog")).not_to_be_visible()

    decide("核准", True)
    expect(admin.locator("[data-act=team-revoke]")).to_be_visible()
    shot("active-team", admin, "#content")
    # No cycle is granted by account approval. An invitation is a request only.
    button(admin,"管理權限").click()
    shot("scope-editor",admin,"#scope-editor")
    button(admin,"產生邀請").click()
    url_invite=admin.locator("#invite-url").input_value()
    code=admin.locator("#invite-code").input_value()
    assert len(code)==32 and url_invite.endswith("#invite="+code)
    close(admin)
    applicant.goto(url_invite)
    expect(applicant.locator(".login-body")).to_contain_text("已收到週期邀請")
    sign_in(applicant, old)
    expect(applicant.locator("#cycle-picker option")).to_have_text("尚未建立週期")
    expect(applicant.locator("[name=invitation]")).to_have_value(code)
    assert "冬季禮盒預購" not in applicant.content() and "森野商行" not in applicant.content()
    assert code not in applicant.url
    width(applicant,390,844)
    button(applicant,"送出申請").click()
    expect(applicant.locator("#scope-panel")).to_contain_text("等待核准")
    assert "冬季禮盒預購" not in applicant.content()
    button(admin,"更新名單").click()
    expect(admin.locator(".scope-review")).to_contain_text(auth.mail)
    shot("scope-review",admin,"#scope-panel")
    button(admin,"拒絕申請").click()
    expect(admin.locator(".scope-review")).to_have_count(0)
    button(applicant,"申請存取權限").click()
    shot("scope-apply",applicant,"dialog")
    applicant.locator("[name=invitation]").fill(code.upper())
    button(applicant,"送出申請").click()
    expect(applicant.locator("dialog")).not_to_be_visible()
    button(admin,"更新名單").click()
    button(admin,"核准存取").click()
    expect(admin.locator("#scope-panel")).to_contain_text("1 位成員")
    width(applicant,1370,910)
    button(applicant,"重新整理").click()
    expect(applicant.locator("#cycle-picker option")).to_have_text("冬季禮盒預購")
    expect(applicant.locator("#scope-panel")).to_contain_text("申請核准")
    button(admin,"管理權限").click()
    button(admin,"撤銷權限").click()
    expect(admin.locator("#scope-editor")).to_contain_text("尚未授權")
    button(applicant,"重新整理").click()
    expect(applicant.locator("#cycle-picker option")).to_have_text("尚未建立週期")
    assert "冬季禮盒預購" not in applicant.content()
    button(admin,"指派編輯權").click()
    expect(admin.locator("#scope-editor")).to_contain_text("直接指派")
    close(admin)
    button(applicant,"重新整理").click()
    expect(applicant.locator("#cycle-picker option")).to_have_text("冬季禮盒預購")
    button(applicant.locator(".sidebar"),"備份").click()
    assert not applicant.locator("#restore-input,[data-act=cloud-backup]").count()
    button(applicant.locator(".sidebar"),"總覽").click()
    print("PASS V3 invitation, logged-out link, code, review, revoke, direct grant and manager backup boundary.")
    expect(applicant.locator(".brand")).to_contain_text("共同管理者")
    button(admin,"更新名單").click()
    expect(admin.locator("#presence-panel")).to_contain_text("2 人在線")
    expect(admin.locator("#presence-panel")).to_contain_text(auth.mail)
    # Each browser chooses its roster interval; heartbeat remains independent.
    interval = admin.locator("#presence-interval")
    expect(interval).to_have_value("30")
    interval.select_option("10")
    expect(interval).to_have_value("10")
    assert_presence_pref(admin,10)
    expect(admin.locator("#presence-refresh")).to_be_enabled()
    confirmed = admin.locator("#presence-status-body .presence-help")
    expect(confirmed).to_contain_text("最近確認")
    old_stamp = confirmed.inner_text()
    expect(confirmed).not_to_have_text(old_stamp, timeout=16000)
    interval.select_option("60")
    expect(interval).to_have_value("60")
    assert_presence_pref(admin,60)
    expect(admin.locator("#presence-refresh")).to_be_enabled()
    with admin.expect_request(lambda req: req.url.endswith("/rpc/rb_presence")):
        button(admin, "立即更新").click()
    expect(admin.locator("#presence-refresh")).to_be_enabled()
    expect(admin.locator("#presence-panel")).to_contain_text("2 人在線")
    expect(interval).to_have_value("60")
    nav("總覽")
    nav("管理者")
    expect(admin.locator("#presence-interval")).to_have_value("60")
    expect(admin.locator("#presence-panel")).to_contain_text("2 人在線")
    shot("presence",admin,"#presence-panel")
    width(applicant, 390, 844)
    button(applicant, "更多").click()
    button(applicant.locator("dialog"), "管理者").click()
    expect(applicant.locator(".team-panel").first).to_be_visible()
    assert not applicant.locator("[data-act=team-revoke]").count()
    expect(applicant.locator("#presence-panel")).to_contain_text("2 人在線")
    expect(applicant.locator("#presence-interval")).to_have_value("30")
    # A newly approved manager has never opened the photo viewer.
    applicant.locator("#presence-interval").select_option("15")
    expect(applicant.locator("#presence-interval")).to_have_value("15")
    assert_presence_pref(applicant,15)
    assert_presence_pref(admin,60)
    expect(applicant.locator("#presence-refresh")).to_be_enabled()
    assert applicant.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    shot("presence-mobile",applicant,"#presence-panel")
    shot("team-mobile", applicant)
    width(applicant, 1370, 910)
    button(applicant, "修改密碼").click()
    shot("change", applicant, "dialog")
    applicant.locator("[name=current]").fill("incorrect-password")
    passwords(applicant, changed, "#modal-form")
    expect(applicant.locator(".form-error")).to_contain_text("密碼錯誤")
    applicant.locator("[name=current]").fill(old)
    passwords(applicant, changed, "#modal-form")
    expect(applicant.locator("#toast")).to_contain_text("密碼已更新")
    expect(applicant.locator(".sidebar")).to_be_visible()
    assert_presence_pref(applicant,15)
    applicant.reload()
    expect(applicant.locator(".brand")).to_contain_text("共同管理者")
    button(applicant.locator(".sidebar"), "管理者").click()
    expect(applicant.locator("#presence-interval")).to_have_value("15")
    assert_presence_pref(applicant,15)
    button(applicant.locator(".sidebar"), "登出").click()
    expect(applicant.locator("#login-form")).to_be_visible()
    assert_only_presence_pref(applicant,15)
    sign_in(applicant, old)
    feedback(applicant, "密碼錯誤")
    sign_in(applicant, changed)
    expect(applicant.locator(".sidebar")).to_be_visible()
    button(applicant.locator(".sidebar"), "管理者").click()
    expect(applicant.locator("#presence-interval")).to_have_value("15")
    decide("停用")
    expect(admin.locator("[data-act=team-restore]")).to_be_visible()
    button(admin,"更新名單").click()
    expect(admin.locator("#presence-panel")).to_contain_text("1 人在線")
    expect(admin.locator("#presence-panel")).not_to_contain_text(auth.mail)
    button(applicant, "重新整理").click()
    feedback(applicant, "沒有管理權限")
    assert "森野商行" not in applicant.content()
    sign_in(applicant, changed)
    feedback(applicant, "已停用")
    button(applicant, "忘記密碼？").click()
    shot("forgot", applicant, ".login-body")
    button(applicant, "寄送重設連結").click()
    feedback(applicant, "將收到重設連結")
    assert auth.challenge
    assert auth.mail not in applicant.evaluate("JSON.stringify(localStorage)")
    other = new()
    other.goto(url + "?code=demo-reset")
    feedback(other, "瀏覽器不同")
    assert "?" not in other.url and not other.locator("[name=again]").count()
    resetter = applicant.context.new_page()
    resetter.goto(url + "?code=demo-reset")
    expect(resetter.locator(".auth-reset")).to_be_visible()
    assert resetter.url == url
    shot("reset", resetter, ".login-body")
    passwords(resetter, reset)
    feedback(resetter, "密碼已更新")
    assert_only_presence_pref(resetter,15)
    assert stored_credentials(resetter) == 0
    resetter.goto(url + "?code=demo-reset")
    feedback(resetter, "連結已失效")
    sign_in(resetter, reset)
    feedback(resetter, "已停用")
    decide("恢復權限")
    expect(admin.locator("[data-act=team-revoke]")).to_be_visible()
    sign_in(resetter, reset)
    expect(resetter.locator("#cycle-picker option")).to_have_text("冬季禮盒預購")
    button(resetter.locator(".sidebar"), "登出").click()
    assert auth.password == reset
    print(
        "PASS registration, resend, verification, pending, approval, mobile, current password, forced logout, suspension, PKCE email reset in new tab, invalid browser, replay rejection, restore."
    )

    # A suspended session must not revive on a subsequent reload.
    assert auth.refreshes > 0
    assert "fixture-only-" not in admin.evaluate("JSON.stringify(localStorage)")
    assert "owner@example.test" not in admin.evaluate("JSON.stringify(localStorage)")
    assert stored_credentials(admin) == 1
    auth.fail_refresh = True
    admin.reload()
    expect(admin.locator("#reconnect")).to_be_visible()
    assert "森野商行" not in admin.content()
    auth.fail_refresh = False
    button(admin, "重新連線").click()
    expect(admin.locator(".sidebar")).to_be_visible()
    sibling = admin.context.new_page()
    sibling.goto(url)
    expect(sibling.locator("#cycle-picker option")).to_have_text("冬季禮盒預購")
    button(admin.locator(".sidebar"), "登出").click()
    expect(sibling.locator("#login-form")).to_be_visible()
    sibling.reload()
    expect(sibling.locator("#login-form")).to_be_visible()
    assert stored_credentials(admin) == 0
    print(
        "PASS encrypted device credential, network retry, same-device logout and verified whole-book cloud snapshot."
    )
    expect(admin.locator("#login-form")).to_be_visible()
    assert "森野商行" not in admin.content()
    assert_only_presence_pref(admin,60)
    assert not errors, errors
    print(
        "PASS Chromium + PostgreSQL: owner gate, demo, restore, sales, access code, refresh, revoke, conflict, logout, phone and desktop."
    )


def restart_checks(pw, db, url):
    # Close the browser process entirely, preserving only the on-disk browser profile.
    auth = AuthMail(db, url)
    calls = []
    with tempfile.TemporaryDirectory() as profile:

        def boot():
            ctx = pw.chromium.launch_persistent_context(
                profile,
                executable_path=os.environ.get("ROBBIT_CHROMIUM"),
                args=["--no-sandbox", "--disable-gpu"],
                locale="zh-TW",
                service_workers="block",
            )
            ctx.route(BASE_HOST + "/**", endpoint(db, calls, auth))
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            page.goto(url)
            return ctx, page

        ctx, page = boot()
        page.locator("[name=email]").fill("owner@example.test")
        page.locator("[name=password]").fill("test-only")
        page.locator("#login-form button").click()
        expect(page.locator(".sidebar")).to_be_visible()
        assert stored_credentials(page) == 1
        page.locator(".sidebar").get_by_role("button",name="管理者",exact=True).click()
        expect(page.locator(".team-panel").first).to_be_visible()
        expect(page.locator("#presence-interval")).to_have_value("30")
        page.locator("#presence-interval").select_option("15")
        assert_presence_pref(page,15)
        expect(page.locator("#presence-refresh")).to_be_enabled()
        ctx.close()
        ctx, page = boot()
        expect(page.locator(".sidebar")).to_be_visible()
        assert auth.refreshes == 1
        assert page.locator("#login-form").count() == 0
        page.locator(".sidebar").get_by_role("button",name="管理者",exact=True).click()
        expect(page.locator("#presence-interval")).to_have_value("15")
        assert_presence_pref(page,15)
        ctx.close()
        ctx, page = boot()
        expect(page.locator(".sidebar")).to_be_visible()
        assert auth.refreshes == 2
        page.locator(".sidebar").get_by_role("button", name="登出").click()
        expect(page.locator("#login-form")).to_be_visible()
        ctx.close()
        ctx, page = boot()
        expect(page.locator("#login-form")).to_be_visible()
        assert auth.refreshes == 2
        assert "森野商行" not in page.content()
        assert_only_presence_pref(page,15)
        ctx.close()
        print(
            "PASS Chromium process restarts preserve interval and login, refresh rotation, explicit sign-out and preference-only storage."
        )


if __name__ == "__main__":
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    with database() as db, sync_playwright() as pw, ThreadingHTTPServer(
        ("127.0.0.1", 0), Site
    ) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.environ.get("ROBBIT_CHROMIUM"),
            args=["--no-sandbox", "--disable-gpu"],
        )
        try:
            exercise(db, browser, "http://127.0.0.1:" + str(server.server_port) + "/", path)
        finally:
            browser.close()
        try:
            restart_checks(pw, db, "http://127.0.0.1:" + str(server.server_port) + "/")
        finally:
            server.shutdown()

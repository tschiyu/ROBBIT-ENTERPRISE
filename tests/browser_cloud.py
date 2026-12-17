"""Exercise real browser UI and PostgreSQL. Only Supabase Auth and HTTP gateway are simulated."""

import json, os, sys, threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from testdb import ADMIN, OTHER, ROOT, database, call, sample
from urllib.parse import urlsplit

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


def endpoint(db, calls):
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
        assert req.method == "POST" and req.headers.get("apikey") == CONFIG["key"]
        body = req.post_data_json
        if path == "/auth/v1/token":
            uid = ADMIN if body.get("email") == "owner@example.test" else OTHER
            return reply(dict(access_token=uid, expires_in=3600, user=dict(id=uid, email=body["email"])))
        if path == "/auth/v1/logout":
            return reply({})
        assert path.startswith("/rest/v1/rpc/")
        fn = path.split("/")[-1]
        who = req.headers.get("authorization", "").replace("Bearer ", "") or None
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
                    '"phone"',
                    '"note"',
                    '"productId"',
                ]:
                    assert word not in json.dumps(value)
            return reply(value)
        except RuntimeError as e:
            for problem in ["ADMIN_REQUIRED", "REVISION_CONFLICT", "LINK_CHANGED"]:
                if problem in str(e):
                    return reply({"message": problem}, 403 if problem == "ADMIN_REQUIRED" else 400)
            raise

    return serve


def exercise(db, browser, url, out):
    errors = []
    calls = []

    def new():
        ctx = browser.new_context(
            viewport={"width": 1370, "height": 910},
            locale="zh-TW",
            timezone_id="Asia/Taipei",
            service_workers="block",
            device_scale_factor=1.25 if out else 1,
        )
        ctx.route(BASE_HOST + "/**", endpoint(db, calls))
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
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), (p.url.split("#")[0], w)

    def close(p):
        button(p.locator("dialog"), "關閉").click()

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
    admin.locator("#restore-input").set_input_files(
        {"name": "demo.json", "mimeType": "application/json", "buffer": json.dumps(doc).encode()}
    )
    expect(admin.locator("#cycle-picker option")).to_have_text("冬季禮盒預購")
    expect(admin.locator("#content")).to_contain_text("還原前自動快照")
    nav("總覽")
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
    shot("products", admin)
    admin.locator(".product").filter(has_text="古早味花生糖").locator("[data-act=product-edit]").click()
    width(admin, 1370, 1320)
    shot("product", admin, "dialog")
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
    shot("create-order", admin, "dialog")
    close(admin)
    width(admin, 1370, 910)
    row = admin.locator(".order-table tr").filter(has_text="森野商行").filter(has_text="未出貨").first
    row.locator("[data-act=order-detail]").click()
    shot("detail", admin, "dialog")
    button(admin, "編輯訂單").click()
    width(admin, 1370, 1400)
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
    shot("backup", admin)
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
    call(db, "rb_save", dict(p_data=fresh["state"], p_rev=fresh["meta"]["revision"], p_restore=False))
    button(admin, "+ 週期").click()
    admin.locator("[name=name]").fill("過期寫入")
    button(admin, "儲存").click()
    expect(admin.locator(".form-error")).to_contain_text("其他裝置")
    close(admin)
    nav("總覽")
    button(admin, "重新整理").click()
    expect(admin.locator(".side-foot")).to_contain_text("雲端帳本 · 4")
    button(admin.locator(".sidebar"), "登出").click()
    expect(admin.locator("#login-form")).to_be_visible()
    assert "森野商行" not in admin.content()
    assert admin.evaluate("localStorage.length+sessionStorage.length") == 0
    assert not errors, errors
    print(
        "PASS Chromium + PostgreSQL: owner gate, demo, restore, sales, access code, refresh, revoke, conflict, logout, phone and desktop."
    )


if __name__ == "__main__":
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    with database() as db, sync_playwright() as pw, ThreadingHTTPServer(
        ("127.0.0.1", 0), Site
    ) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.environ.get("ROBBIT_CHROMIUM"), args=["--no-sandbox", "--disable-gpu"]
        )
        try:
            exercise(db, browser, "http://127.0.0.1:" + str(server.server_port) + "/", path)
        finally:
            browser.close()
            server.shutdown()

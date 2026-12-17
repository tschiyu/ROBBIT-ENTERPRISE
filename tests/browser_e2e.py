"""Run against a local HTTP server with a disposable Chromium profile only."""

from pathlib import Path
import os, tempfile, json, csv, io
from datetime import date, timedelta
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
base = os.environ.get("ROBBIT_TEST_URL", "http://127.0.0.1:8080/")
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=os.environ.get("ROBBIT_CHROMIUM"), args=["--no-sandbox", "--disable-gpu"]
    )
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())

    def nav(name):
        page.locator(".sidebar").get_by_role("button", name=name, exact=True).click()

    def modal_save():
        page.locator("#dialog").get_by_role("button", name="儲存", exact=True).click()
        expect(page.locator("#dialog")).not_to_be_visible()

    page.goto(base)
    expect(page.get_by_role("heading", name="開始你的第一個銷售活動")).to_be_visible()
    page.get_by_role("button", name="體驗示範週期", exact=True).click()
    expect(page.locator(".demo-banner")).to_be_visible()
    expect(page.get_by_role("heading", name="每日銷售")).to_be_visible()
    page.get_by_role("button", name="待收款", exact=False).first.click()
    expect(page.locator("#order-filter")).to_have_value("collect")
    expect(page.locator(".order-table tbody tr:visible")).not_to_have_count(0)
    nav("總覽")
    page.get_by_role("button", name="移除示範", exact=True).click()
    expect(page.get_by_role("heading", name="開始你的第一個銷售活動")).to_be_visible()
    # Create genuine test period (dates relative to actual date, not a hard-coded year).
    page.get_by_role("button", name="建立第一個週期", exact=False).click()
    page.locator("input[name=name]").fill("驗收營運週期")
    page.locator("input[name=start]").fill((date.today() - timedelta(days=7)).isoformat())
    page.locator("input[name=end]").fill((date.today() + timedelta(days=30)).isoformat())
    page.locator("select[name=copy]").select_option("template")
    modal_save()
    expect(page.locator(".hero")).to_contain_text("驗收營運週期")
    nav("商品")
    candy = page.locator(".product").filter(
        has=page.get_by_role("heading", name="古早味花生糖", exact=True)
    )
    candy.get_by_role("button", name="編輯").click()
    assert not page.locator("input[name=cost],input[name=pack]").count()
    page.locator("input[name=price1]").fill("150")
    page.locator("input[name=stock]").fill("30")
    page.locator("#photo-file").set_input_files(str(root / "assets/peanut.webp"))
    expect(page.locator("#photo-preview")).to_be_visible()
    modal_save()
    expect(candy).to_contain_text("$150")
    expect(candy).not_to_contain_text("成本")
    expect(candy).not_to_contain_text("價差")
    nav("訂單")
    page.get_by_role("button", name="新增訂單", exact=False).first.click()
    page.locator("select[name=customerId]").select_option("__new")
    page.locator("input[name=customerName]").fill("測試客戶")
    page.locator("select[name=tier]").select_option("批發價")
    page.locator(".line-product").first.select_option(label="古早味花生糖 300g")
    assert not page.locator("[name=cost]").count()
    expect(page.locator(".order-line .line-grid label")).to_have_count(2)
    page.locator("input[name=qty]").fill("3")
    page.locator("input[name=discount]").fill("10")
    expect(page.locator("#shipping-amount-box")).not_to_be_visible()
    page.locator("select[name=shippingMode]").select_option("free")
    page.locator("input[name=shippingAmount]").fill("60")
    expect(page.locator("#shipping-preview")).to_contain_text("運費收入 $0")
    expect(page.locator("#shipping-preview")).to_contain_text("運費支出 $60")
    expect(page.locator("#order-total")).to_contain_text("$440")
    page.locator("select[name=shippingMode]").select_option("buyer")
    expect(page.locator("#shipping-preview")).to_contain_text("運費收入 $60")
    expect(page.locator("#shipping-preview")).to_contain_text("運費支出 $60")
    page.locator("input[name=initialPaid]").fill("200")
    expect(page.locator("#order-total")).to_contain_text("$500")
    modal_save()
    expect(page.locator(".order-table")).to_contain_text("部分收款")
    page.locator("#order-filter").select_option("collect")
    page.locator("#shipping-filter").select_option("未出貨")
    expect(page.locator("#result-count")).to_have_text("1 筆結果")
    with page.expect_download() as dl:
        page.get_by_role("button", name="匯出篩選結果 CSV").click()
    assert dl.value.suggested_filename.endswith(".csv")
    filtered=list(csv.DictReader(io.StringIO(dl.value.path().read_text(encoding="utf-8-sig"))))
    assert len(filtered)==1 and (filtered[0]["運費方式"], filtered[0]["收取運費"], filtered[0]["運費支出"])==("客人自付運費","60","60")
    nav("財務")
    page.get_by_role("button", name="＋ 新增支出").click()
    page.locator("select[name=category]").select_option("商品進貨")
    page.locator("input[name=name]").fill("廣告")
    page.locator("input[name=amount]").fill("20")
    modal_save()
    def metric_value(label, value):
        expect(page.locator(".metric").filter(has=page.locator(".label").get_by_text(label, exact=True))).to_contain_text(value)

    metric_value("銷售收入", "$500")
    metric_value("總支出", "$80")
    metric_value("收支結餘", "$420")
    expect(page.locator("#content")).to_contain_text("實收扣支出")
    expect(page.locator("#content")).not_to_contain_text("毛利")
    expect(page.locator("#content")).not_to_contain_text("成本")
    expect(page.locator("#content .panel").filter(has=page.get_by_role("heading",name="支出明細",exact=True))).to_contain_text("出貨運費")
    def exported(name):
        with page.expect_download() as dl:
            page.get_by_role("button",name=name,exact=True).click()
        return list(csv.reader(io.StringIO(dl.value.path().read_text(encoding="utf-8-sig"))))
    page.emulate_media(media="print")
    expect(page.locator(".metric").filter(has_text="收支結餘")).to_contain_text("$420")
    expect(page.get_by_role("button",name="＋ 新增支出")).not_to_be_visible()
    assert page.pdf(print_background=True).startswith(b"%PDF-")
    page.emulate_media(media="screen")
    summary=exported("收支表 CSV")
    v={r[0]:r[1] for r in summary if len(r)==2}
    assert (v["銷售收入"],v["總支出"],v["收支結餘"],v["實收扣支出"])==("500","80","420","120"),v
    expenses=exported("支出 CSV")
    assert sum(float(r[3]) for r in expenses[1:])==80
    assert {r[4] for r in expenses[1:]}=={"訂單運費","手動登記"}
    for name in ("商品銷售 CSV","品項 CSV","訂單 CSV"):
        rows=exported(name)
        assert rows and all("成本" not in cell and "毛利" not in cell for cell in rows[0]),rows[0]
    page.get_by_role("button",name="編輯",exact=True).click()
    page.locator("input[name=amount]").fill("30")
    modal_save()
    metric_value("收支結餘", "$410")
    page.get_by_role("button",name="刪除",exact=True).click()
    metric_value("收支結餘", "$440")
    page.get_by_role("button",name="＋ 新增支出").click()
    page.locator("input[name=name]").fill("進貨")
    page.locator("select[name=category]").select_option("商品進貨")
    page.locator("input[name=amount]").fill("20")
    modal_save()
    metric_value("收支結餘", "$420")
    nav("商品")
    rows=exported("匯出商品資料")
    assert all("成本" not in v and "價差" not in v for v in rows[0]),rows[0]
    nav("總覽")
    metric_value("收支結餘", "$420")
    expect(page.locator(".task-grid button")).to_have_count(3)
    expect(page.locator("#content")).not_to_contain_text("待補成本")
    nav("備份")
    backup = Path(tmp) / "backup.json"
    with page.expect_download() as dl:
        page.get_by_role("button", name="下載完整備份").click()
    dl.value.save_as(str(backup))
    raw_backup=json.loads(backup.read_text())
    assert raw_backup["schema"] == 1
    assert raw_backup["cycles"][0]["orders"][0]["lines"][0]["cost"] is None
    assert raw_backup["cycles"][0]["expenses"][0]["amount"]==2000
    assert raw_backup["cycles"][0]["orders"][0]["shipping"]==raw_backup["cycles"][0]["orders"][0]["shippingCost"]==6000
    with page.expect_download() as local:
        page.get_by_role("button", name="保存至本機").click()
    assert json.loads(local.value.path().read_text()) == json.loads(backup.read_text())
    # Edit the saved customer-paid order to free shipping and pickup; restore prior backup.
    nav("訂單")
    page.locator(".order-table [data-act=order-detail]").first.click()
    page.get_by_role("button",name="編輯訂單",exact=True).click()
    page.locator("select[name=shippingMode]").select_option("free")
    modal_save()
    nav("財務")
    metric_value("銷售收入", "$440")
    metric_value("總支出", "$80")
    metric_value("收支結餘", "$360")
    v={r[0]:r[1] for r in exported("收支表 CSV") if len(r)==2}
    assert (v["客人自付運費支出"],v["免運支出"])==("0","60"),v
    nav("訂單")
    page.locator(".order-table [data-act=order-detail]").first.click()
    page.get_by_role("button",name="編輯訂單",exact=True).click()
    page.locator("select[name=shippingMode]").select_option("none")
    modal_save()
    nav("財務")
    metric_value("銷售收入", "$440")
    metric_value("總支出", "$20")
    metric_value("收支結餘", "$420")
    nav("備份")
    page.locator("#restore-input").set_input_files(str(backup))
    nav("總覽")
    metric_value("收支結餘", "$420")
    # A second tab sees same revision; first tab writes, second tab must not overwrite.
    second = ctx.new_page()
    second.on("dialog", lambda d: d.accept())
    second.goto(base)
    expect(second.locator(".hero")).to_contain_text("驗收營運週期")
    page.get_by_role("button", name="+ 週期", exact=True).click()
    page.locator("input[name=name]").fill("第二期")
    modal_save()
    with page.expect_download() as full:
        page.get_by_role("button", name="保存至本機").click()
    assert len(json.loads(full.value.path().read_text())["cycles"]) == 2
    second.get_by_role("button", name="+ 週期", exact=True).click()
    second.locator("input[name=name]").fill("不應覆蓋的資料")
    second.locator("#dialog").get_by_role("button", name="儲存", exact=True).click()
    expect(second.locator(".form-error")).to_contain_text("其他頁籤")
    second.close()
    nav("備份")
    page.locator("#restore-input").set_input_files(str(backup))
    expect(page.locator("#cycle-picker")).to_have_value(json.loads(backup.read_text())["active"])
    page.reload()
    expect(page.locator(".hero")).to_contain_text("驗收營運週期")
    # Mobile layout and direct payment.
    for width in [360, 390, 768, 1440]:
        page.set_viewport_size({"width": width, "height": 844})
        assert page.evaluate(
            "document.documentElement.scrollWidth <= innerWidth+1"
        ), f"overflow at {width}px"
    page.set_viewport_size({"width": 390, "height": 844})
    page.locator(".mobile-nav").get_by_role("button", name="訂單", exact=True).click()
    expect(page.locator(".order-table")).to_contain_text("部分收款")
    page.get_by_role("button",name="新增訂單",exact=False).first.click()
    expect(page.locator(".order-line .line-grid label")).to_have_count(2)
    assert not page.locator("[name=cost]").count()
    assert page.locator(".line-grid").evaluate("(e)=>e.scrollWidth<=e.clientWidth+1")
    page.locator("#dialog").get_by_role("button",name="關閉",exact=True).click()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    page.locator(".order-table").get_by_role("button", name="收款", exact=True).click()
    page.get_by_role("button", name="登記收款", exact=True).click()
    expect(page.locator("dialog")).to_contain_text("已收清")
    page.get_by_role("button", name="關閉", exact=True).click()
    page.locator(".mobile-nav").get_by_role("button", name="更多", exact=True).click()
    page.locator("dialog").get_by_role("button", name="客戶", exact=False).click()
    expect(page.get_by_role("heading", name="客戶與帳款")).to_be_visible()
    page.wait_for_function("navigator.serviceWorker.controller !== null")
    ctx.set_offline(True)
    page.reload()
    expect(page.locator(".hero")).to_contain_text("驗收營運週期")
    with page.expect_download() as local:
        page.get_by_role("button", name="保存至本機").click()
    assert json.loads(local.value.path().read_text())["cycles"][0]["orders"]
    # The PWA must not redirect navigation to the admin app for the customer page or the manual.
    assert (
        page.evaluate("async () => (await (await fetch('./UserManual.pdf')).text()).slice(0,5)")
        == "%PDF-"
    )
    viewer = ctx.new_page()
    viewer.goto(base + "customer.html#" + ("a" * 64))
    expect(viewer.locator("#unlock")).to_be_visible()
    assert not viewer.locator(".sidebar").count()
    viewer.close()
    assert not errors, errors
    browser.close()
    print(
        "PASS: DEMO, CRUD, photo, initial/partial/full payment, filters/CSV, income/expense balance, expense add/edit/delete, compatible backup/restore, multi-tab, phone widths, offline."
    )

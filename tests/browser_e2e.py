"""Run against a local HTTP server with a disposable Chromium profile only."""

from pathlib import Path
import os, tempfile, json, csv, io, base64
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
    dialogs=[];reject_overstock=False;reject_correction=False
    def handle_dialog(d):
        dialogs.append(d.message)
        if (reject_overstock and "庫存不足" in d.message) or (reject_correction and "確認套用" in d.message): d.dismiss()
        else: d.accept()
    page.on("dialog",handle_dialog)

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
    # Ranking is a UI preference, not a change to the demo ledger.
    expect(page.locator("#hot-rank-list .hot-rank-row")).to_have_count(5)
    page.locator("#hot-rank-limit").fill("2")
    page.locator("#hot-rank-limit").press("Tab")
    expect(page.locator("#hot-rank-list .hot-rank-row")).to_have_count(2)
    page.locator("#hot-rank-all").click()
    expect(page.locator("#hot-rank-list .hot-rank-row")).to_have_count(7)
    expect(page.locator("#hot-rank-all")).to_have_attribute("aria-pressed","true")
    page.reload()
    expect(page.locator("#hot-rank-list .hot-rank-row")).to_have_count(7)
    expect(page.locator("#hot-rank-all")).to_have_attribute("aria-pressed","true")
    page.locator("#hot-rank-limit").fill("5")
    page.locator("#hot-rank-limit").press("Tab")
    expect(page.locator("#hot-rank-list .hot-rank-row")).to_have_count(5)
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
    page.locator("select[name=inventoryEnabled]").select_option("yes")
    # Exercise both portrait and landscape uploads; generated pixels are test fixtures only.
    def upload_fixture(w,h):
        url=page.evaluate("""([w,h])=>{const c=document.createElement('canvas');c.width=w;c.height=h;
        const x=c.getContext('2d');x.fillStyle='#e2efdd';x.fillRect(0,0,w,h);
        x.fillStyle='#45765b';x.fillRect(w*.1,h*.1,w*.8,h*.8);
        x.fillStyle='#efe8d7';x.fillRect(w*.2,h*.2,w*.6,h*.6);return c.toDataURL('image/png')}""",[w,h])
        page.locator("#photo-file").set_input_files({"name":"fixture.png","mimeType":"image/png","buffer":base64.b64decode(url.split(",")[1])})
        page.wait_for_function("()=>document.querySelector('#photo-preview').src.startsWith('data:image/jpeg') && !document.querySelector('#modal-form [type=submit]').disabled")
        page.wait_for_function("()=>document.querySelector('#photo-preview').complete && document.querySelector('#photo-preview').naturalWidth>0")
    def ratio(loc):
        return loc.evaluate("(e)=>{const r=e.getBoundingClientRect();return r.width/r.height}")
    upload_fixture(600,1600)
    assert page.locator("#photo-preview").evaluate("(e)=>e.naturalHeight")==1200
    assert abs(ratio(page.locator("#photo-frame"))-600/1600)<.02
    modal_save()
    expect(candy.locator(".photo")).to_have_class("photo has-image photo-auto")
    assert abs(ratio(candy.locator(".photo"))-600/1600)<.02
    expect(candy.locator(".photo-badge")).to_have_text("在庫：0")
    expect(page.locator(".product").filter(has_text="五香花生").locator(".photo-badge")).to_have_text("在庫：不限")
    candy.get_by_role("button",name="維護庫存",exact=True).click()
    page.locator("#receipt-add").click()
    page.locator("[name=receiptQty]").first.fill("500")
    page.locator("[name=receiptDate]").first.fill((date.today()-timedelta(days=2)).isoformat())
    page.locator("#receipt-add").click()
    page.locator("[name=receiptQty]").first.fill("200")
    expect(page.locator("#inv-total")).to_have_text("700")
    expect(page.locator("#inv-available")).to_have_text("700")
    # Editing, deleting a temporary receipt and saving are exercised via actual controls.
    page.locator("#receipt-add").click()
    page.locator("[name=receiptQty]").first.fill("5")
    expect(page.locator("#inv-total")).to_have_text("705")
    page.locator(".receipt-remove").first.click()
    expect(page.locator("#inv-total")).to_have_text("700")
    modal_save()
    expect(candy.locator(".photo-badge")).to_have_text("在庫：700")
    candy.get_by_role("button",name="編輯").click()
    page.locator("[name=inventoryEnabled]").select_option("no")
    modal_save()
    expect(candy.locator(".photo-badge")).to_have_text("在庫：不限")
    candy.get_by_role("button",name="編輯").click()
    page.locator("[name=inventoryEnabled]").select_option("yes")
    modal_save()
    expect(candy.locator(".photo-badge")).to_have_text("在庫：700")
    page.locator("#product-filter").select_option("tracked")
    expect(page.locator("#result-count")).to_have_text("1 筆結果")
    page.locator("#product-filter").select_option("unlimited")
    expect(page.locator("#result-count")).to_have_text("6 筆結果")
    page.locator("#product-filter").select_option("all")
    candy.get_by_role("button", name="編輯").click()
    upload_fixture(1800,800)
    assert page.locator("#photo-preview").evaluate("(e)=>e.naturalWidth")==1200
    assert abs(ratio(page.locator("#photo-frame"))-1800/800)<.02
    page.locator("#photo-layout").select_option("cover")
    assert abs(ratio(page.locator("#photo-frame"))-4/3)<.02
    page.locator("#photo-scale").press("End")
    expect(page.locator("#photo-scale-text")).to_have_text("300%")
    page.locator("#photo-x").press("Home")
    page.locator("#photo-y").press("End")
    page.locator("#photo-reset").click()
    expect(page.locator("#photo-layout")).to_have_value("auto")
    expect(page.locator("#photo-scale-text")).to_have_text("100%")
    # Retain real reference photo for the rest of the order/backup regression.
    page.locator("#photo-file").set_input_files(str(root / "assets/peanut.webp"))
    page.wait_for_function("()=>document.querySelector('#photo-preview').naturalWidth === 600 && !document.querySelector('#modal-form [type=submit]').disabled")
    expect(page.locator("#photo-preview")).to_be_visible()
    page.locator("#photo-layout").select_option("cover")
    page.locator("#photo-scale").press("End")
    page.locator("#photo-x").press("Home")
    page.locator("#photo-y").press("End")
    modal_save()
    expect(candy.locator(".photo")).to_have_class("photo has-image photo-cover")
    assert abs(ratio(candy.locator(".photo"))-4/3)<.02
    assert candy.locator(".photo").evaluate("(e)=>e.style.getPropertyValue('--photo-zoom')")=="3"
    # Viewer starts with full original proportions, independently of cropped card.
    candy.get_by_role("button",name="放大查看 古早味花生糖").click()
    expect(page.locator("#photo-view-stage")).to_have_attribute("aria-busy", "false")
    page.wait_for_function("()=>document.querySelector('#photo-view-img').naturalWidth>0")
    expect(page.locator("#photo-view-percent")).to_have_text("100%")
    assert abs(ratio(page.locator("#photo-view-img"))-600/448)<.02
    page.locator("#photo-view-zoom").press("End")
    expect(page.locator("#photo-view-percent")).to_have_text("400%")
    stage=page.locator("#photo-view-stage")
    assert stage.evaluate("(e)=>e.scrollWidth>e.clientWidth && e.scrollHeight>e.clientHeight")
    before=stage.evaluate("(e)=>[e.scrollLeft,e.scrollTop]")
    r=stage.bounding_box()
    page.mouse.move(r["x"]+r["width"]/2,r["y"]+r["height"]/2)
    page.mouse.down()
    page.mouse.move(r["x"]+r["width"]/2-80,r["y"]+r["height"]/2-60,steps=4)
    page.mouse.up()
    assert stage.evaluate("(e)=>[e.scrollLeft,e.scrollTop]") != before
    page.locator("#photo-view-reset").click()
    expect(page.locator("#photo-view-percent")).to_have_text("100%")
    page.locator("#dialog").get_by_role("button",name="關閉",exact=True).click()
    candy.get_by_role("button",name="編輯").click()
    expect(page.locator("#photo-layout")).to_have_value("cover")
    expect(page.locator("#photo-scale")).to_have_value("300")
    page.locator("#dialog").get_by_role("button",name="關閉",exact=True).click()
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
    # Full product quantities are independent of the current order filters.
    page.locator("#order-filter").select_option("已收清")
    expect(page.locator("#result-count")).to_have_text("0 筆結果")
    with page.expect_download() as dl:
        page.get_by_role("button", name="匯出商品訂購量",exact=True).click()
    quantities=list(csv.DictReader(io.StringIO(dl.value.path().read_text(encoding="utf-8-sig"))))
    assert len(quantities)==7
    candy_qty=next(r for r in quantities if r["SKU"]=="RB-001")
    assert (candy_qty["訂購量"],candy_qty["已交付量"],candy_qty["未交付量"],candy_qty["單品備貨需求量"])==("3","0","3","3")
    assert all(r["訂購量"]=="0" for r in quantities if r["SKU"]!="RB-001")
    page.locator("#order-filter").select_option("collect")
    page.locator(".order-table tbody tr:visible").get_by_role("button",name="登記交付",exact=True).click()
    page.locator("[name=deliveryQty0]").fill("1")
    page.locator("#modal-form [type=submit]").click()
    expect(page.locator("#dialog .delivery-section")).to_contain_text("部分交付")
    expect(page.locator("#dialog .delivery-totals strong").nth(2)).to_have_text("2")
    page.locator("#dialog").get_by_role("button",name="＋ 登記交付",exact=True).click()
    page.locator("[name=deliveryQty0]").fill("2")
    page.locator("#modal-form [type=submit]").click()
    expect(page.locator("#dialog .delivery-section")).to_contain_text("已交付")
    expect(page.locator("#dialog .delivery-totals strong").nth(2)).to_have_text("0")
    page.locator("#dialog .delivery-batch").last.get_by_role("button",name="移除",exact=True).click()
    expect(page.locator("#dialog .delivery-totals strong").nth(2)).to_have_text("2")
    page.locator("#dialog .delivery-batch").first.get_by_role("button",name="移除",exact=True).click()
    expect(page.locator("#dialog .delivery-totals strong").nth(2)).to_have_text("3")
    page.locator("#dialog").get_by_role("button",name="關閉",exact=True).click()
    nav("總覽")
    expect(page.locator(".inventory-item")).to_have_count(1)
    expect(page.locator(".inventory-count strong")).to_have_text("697")
    nav("商品")
    expect(candy.locator(".photo-badge")).to_have_text("在庫：697")
    with page.expect_download() as dl:
        page.get_by_role("button",name="匯出進貨紀錄").click()
    entries=list(csv.DictReader(io.StringIO(dl.value.path().read_text(encoding="utf-8-sig"))))
    assert sorted(int(r["進貨數量"]) for r in entries)==[200,500]
    with page.expect_download() as dl:
        page.get_by_role("button",name="匯出商品資料").click()
    catalog=list(csv.DictReader(io.StringIO(dl.value.path().read_text(encoding="utf-8-sig"))))
    assert next(r for r in catalog if r["商品"]=="古早味花生糖")["在庫數量"]=="697"
    assert any(r["在庫數量"]=="不限" for r in catalog)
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
    expect(page.locator(".task-grid button")).to_have_count(2)
    expect(page.locator("#content")).not_to_contain_text("待補成本")
    nav("備份")
    backup = Path(tmp) / "backup.json"
    with page.expect_download() as dl:
        page.get_by_role("button", name="下載完整備份").click()
    dl.value.save_as(str(backup))
    raw_backup=json.loads(backup.read_text())
    assert raw_backup["schema"] == 1
    photo=next(p for p in raw_backup["cycles"][0]["products"] if p["name"]=="古早味花生糖")
    assert photo["photoFrame"]=={"mode":"cover","zoom":300,"x":0,"y":100}
    assert photo["image"].startswith("data:image/jpeg;base64,")
    assert photo["stock"]==700 and sorted(r["qty"] for r in photo["inventory"]["receipts"])==[200,500]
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
    # Existing gift sale, then opt-in conversion. New orders use captured recipe.
    nav("商品")
    def card(name): return page.locator(".product").filter(has=page.get_by_role("heading",name=name,exact=True))
    gift1=card("雙味花生禮盒");gift2=card("經典三味禮盒")
    nav("訂單")
    def add_gift(name,qty):
        page.get_by_role("button",name="新增訂單",exact=False).first.click()
        page.locator("[name=customerId]").select_option(index=1)
        page.locator("[name=tier]").select_option("零售價")
        page.locator(".line-product").first.select_option(label=name+" 1組")
        page.locator("[name=qty]").fill(str(qty))
        modal_save()
    add_gift("雙味花生禮盒",2)
    nav("商品")
    gift1.locator("[data-act=product-edit]").click()
    page.locator("[name=productKind]").select_option("bundle")
    expect(page.locator(".bundle-entry")).to_have_count(3)
    expect(page.locator("[name=historyMode]")).to_have_value("missing")
    modal_save()
    expect(candy.locator(".photo-badge")).to_have_text("在庫：695")
    gift2.locator("[data-act=product-edit]").click()
    page.locator("[name=productKind]").select_option("bundle")
    expect(page.locator(".bundle-entry")).to_have_count(3)
    # Exercise user-defined component count and remove/add controls.
    page.locator("[name=componentQty]").first.fill("2")
    page.locator("#component-add").click()
    expect(page.locator(".bundle-entry")).to_have_count(4)
    page.locator(".component-remove").last.click()
    modal_save()
    expect(gift2.locator(".photo-badge")).to_have_text("在庫：347")
    nav("訂單")
    add_gift("經典三味禮盒",3)
    nav("商品")
    expect(candy.locator(".photo-badge")).to_have_text("在庫：689")
    expect(gift1.locator(".photo-badge")).to_have_text("在庫：689")
    expect(gift2.locator(".photo-badge")).to_have_text("在庫：344")
    # Changing the catalog recipe must not rewrite the historical order.
    gift2.locator("[data-act=product-edit]").click()
    page.locator("[name=componentQty]").first.fill("1")
    modal_save()
    expect(candy.locator(".photo-badge")).to_have_text("在庫：689")
    nav("訂單")
    boxrow=page.locator(".order-table tr").filter(has_text="經典三味禮盒")
    boxrow.locator("[data-act=order-detail]").click()
    expect(page.locator("dialog .line-components")).to_contain_text("古早味花生糖 × 2")
    page.get_by_role("button",name="編輯訂單",exact=True).click()
    expect(page.locator(".order-line .line-components")).to_contain_text("古早味花生糖 × 2")
    page.locator("[name=qty]").fill("4")
    modal_save()
    nav("商品")
    expect(candy.locator(".photo-badge")).to_have_text("在庫：687")
    nav("訂單")
    boxrow.locator("[data-act=order-detail]").click()
    page.get_by_role("button",name="取消訂單",exact=True).click()
    nav("商品")
    expect(candy.locator(".photo-badge")).to_have_text("在庫：695")
    nav("訂單")
    boxrow.locator("[data-act=order-detail]").click()
    page.get_by_role("button",name="恢復訂單",exact=True).click()
    nav("商品")
    expect(candy.locator(".photo-badge")).to_have_text("在庫：687")
    # Aggregate a direct line and a combination in one order; individually
    # both fit but together they exceed stock by one. Decline and verify no save.
    nav("訂單")
    page.get_by_role("button",name="新增訂單",exact=False).first.click()
    page.locator("[name=customerId]").select_option(index=1)
    page.locator("[name=tier]").select_option("零售價")
    page.locator(".line-product").first.select_option(label="古早味花生糖 300g")
    page.locator("[name=qty]").first.fill("680")
    page.locator("#add-line").click()
    page.locator(".line-product").last.select_option(label="雙味花生禮盒 1組")
    page.locator("[name=qty]").last.fill("8")
    expect(page.locator("#stock-warning")).to_contain_text("可用 687，需求 688")
    reject_overstock=True
    page.locator("#dialog").get_by_role("button",name="儲存",exact=True).click()
    expect(page.locator(".form-error")).to_contain_text("已取消儲存")
    assert any("古早味花生糖：可用 687，需求 688" in d for d in dialogs)
    reject_overstock=False
    page.locator("#dialog").get_by_role("button",name="關閉",exact=True).click()
    nav("商品")
    expect(candy.locator(".photo-badge")).to_have_text("在庫：687")
    page.locator("#product-filter").select_option("bundle")
    expect(page.locator("#result-count")).to_have_text("2 筆結果")
    page.locator("#product-filter").select_option("all")
    with page.expect_download() as dl:
        page.get_by_role("button",name="匯出商品資料",exact=True).click()
    cat=list(csv.DictReader(io.StringIO(dl.value.path().read_text(encoding="utf-8-sig"))))
    assert next(r for r in cat if r["商品"]=="古早味花生糖")["組合用量"]=="10"
    # Component deletion is blocked while referenced.
    card("原味豌豆酥").locator("[data-act=product-delete]").click()
    expect(page.locator("#toast")).to_contain_text("不可刪除")
    nav("備份")
    with page.expect_download() as dl:
        page.get_by_role("button",name="下載完整備份").click()
    bundled=Path(tmp)/"bundled.json";dl.value.save_as(str(bundled))
    book=json.loads(bundled.read_text());x=book["cycles"][0]
    assert len(next(p for p in x["products"] if p["sku"]=="RB-006")["components"])==3
    assert next(l for o in x["orders"] for l in o["lines"] if l["name"]=="經典三味禮盒")["components"][0]["qty"]==2
    # Copying a cycle remaps component references, without copying inventory/transactions.
    page.get_by_role("button",name="+ 週期",exact=True).click()
    page.locator("[name=name]").fill("組合複製期")
    page.locator("[name=copy]").select_option(x["id"])
    modal_save()
    nav("商品")
    expect(gift1.locator(".photo-badge")).to_have_text("在庫：0")
    expect(gift2.locator(".photo-badge")).to_have_text("在庫：0")
    nav("備份")
    page.locator("#restore-input").set_input_files(str(bundled))
    nav("商品")
    expect(candy.locator(".photo-badge")).to_have_text("在庫：687")
    # V2.6.1: catalog already correct, old order still has two candy per box.
    gift2.locator("[data-act=product-edit]").click()
    expect(page.locator("[name=historyMode]")).to_have_value("future")
    expect(page.locator("#history-preview")).to_contain_text("有效 4 組")
    page.locator("[name=historyMode]").select_option("all")
    expect(page.locator("#history-preview")).to_contain_text("在庫：687 → 691")
    reject_correction=True
    page.locator("#dialog").get_by_role("button",name="儲存",exact=True).click()
    expect(page.locator(".form-error")).to_contain_text("未改動商品或訂單")
    reject_correction=False
    modal_save()
    expect(candy.locator(".photo-badge")).to_have_text("在庫：691")
    gift2.locator("[data-act=product-edit]").click()
    page.locator("[name=historyMode]").select_option("all")
    expect(page.locator("#history-preview")).to_contain_text("此次將修正 0 筆訂單")
    modal_save()
    nav("訂單")
    boxrow.locator("[data-act=order-detail]").click()
    expect(page.locator("dialog .line-components")).to_contain_text("古早味花生糖 × 1")
    page.locator("#dialog").get_by_role("button",name="關閉",exact=True).click()
    nav("商品")
    with page.expect_download() as dl:
        page.get_by_role("button",name="匯出商品資料",exact=True).click()
    cat=list(csv.DictReader(io.StringIO(dl.value.path().read_text(encoding="utf-8-sig"))))
    assert next(r for r in cat if r["商品"]=="古早味花生糖")["組合用量"]=="6"
    nav("備份")
    page.locator("#restore-input").set_input_files(str(backup))
    nav("總覽")
    metric_value("收支結餘", "$420")
    print("PASS combination presets, legacy orders, multiplier, snapshot, cancellation and restore, CSV, reference protection, cycle copy and backup.",flush=True)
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
    page.locator(".mobile-nav").get_by_role("button",name="商品",exact=True).click()
    expect(candy.locator(".photo")).to_have_class("photo has-image photo-cover")
    candy.get_by_role("button",name="放大查看 古早味花生糖").click()
    expect(page.locator("#photo-view-percent")).to_have_text("100%")
    stage=page.locator("#photo-view-stage")
    assert stage.evaluate("(e)=>e.getBoundingClientRect().width<=innerWidth")
    # Chromium touch events exercise the real pointer-based pinch implementation.
    session=ctx.new_cdp_session(page)
    r=stage.bounding_box()
    x,y=r["x"]+r["width"]/2,r["y"]+r["height"]/2
    def touch(kind,pts):
        session.send("Input.dispatchTouchEvent",{"type":kind,"touchPoints":[{"x":px,"y":py,"id":i} for i,(px,py) in enumerate(pts)]})
    touch("touchStart",[(x-35,y),(x+35,y)])
    touch("touchMove",[(x-65,y),(x+65,y)])
    touch("touchEnd",[])
    assert int(page.locator("#photo-view-zoom").input_value())>100
    page.locator("#photo-view-reset").click()
    expect(page.locator("#photo-view-percent")).to_have_text("100%")
    session.detach()
    page.locator("#dialog").get_by_role("button",name="關閉",exact=True).click()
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
        "PASS: DEMO, CRUD, photo portrait/landscape, layout, zoom, touch, persistence, initial/partial/full payment, filters/CSV, income/expense balance, expense add/edit/delete, compatible backup/restore, multi-tab, phone widths, offline."
    )

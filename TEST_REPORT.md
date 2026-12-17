# ROBBIT ENTERPRISE V1.1.0 驗證報告
驗證日期：2026-12-17

## 1. 已通過
| 測試類型 | 數量／狀態 | 說明 |
|---|---:|---|
| V1.0 財務與資料模型 | 8 | 商品範本、收入／毛利／收款／庫存、未知成本、取消、金額、CSV及JSON |
| 雲端 API 模擬 | 2 | Secret key/URL 拒絕、登入/備份/還原/登出請求 |
| V1.1 模型與資料 | 7 | 示範、圖表、篩選、待辦、schema 1、參照及金額、revision |
| UI 模板渲染 smoke | 3 | 7 個已填資料頁面、空狀態、封存動作、data-act 處理 |
| IndexedDB double | 1 | Mock transaction 舊版載入、revision 拒絕、原子還原及 checkpoint |
| Node 測試總計 | **21/21 PASS** | npm test |
| JavaScript、Python 語法 | PASS | node --check / py_compile |
| PWA 資源、版本、ZIP | PASS | 路徑存在、版本一致及壓縮檔驗證 |

## 2. 待實際驗收（非 PASS）
本環境缺少 Chromium 可執行檔；Playwright 安裝 Chromium 嘗試被網路 403 阻擋，無法完成實際畫面渲染、RWD／互動及真實 IndexedDB/Service Worker。Node 的渲染 smoke 和 IndexedDB double 並非瀏覽器環境。真實 GitHub Pages / Supabase 未連接，不聲稱部署成功。

Browser acceptance tests workflow 包含可供部署後執行的自動化測試腳本 tests/browser_e2e.py：
- 帳務示範週期建立／移除及導向篩選。
- 商品照片、成本及價格、訂單首筆收款、部分與全額收款。
- 出貨／收款／日期篩選、CSV、損益、JSON 備份／還原。
- 模擬第二頁籤過期寫入，應拒絕。
- 360／390／768／1440px 邊界檢查，手機底部選單與離線重新載入。
- 該腳本已做 Python 語法檢查；實際執行結果需依 Actions 日誌確認。

## 3. 正式上線驗收表
- [ ] GitHub Pages Action 成功並可從 HTTPS URL 開啟 V1.1.0。
- [ ] Browser acceptance tests 全部 PASS（若 FAIL 先排查修復）。
- [ ] V1.0 原網址升級後資料、商品圖、所有週期、歷史訂單及支付完整。
- [ ] iOS Safari、Android Chrome 實機安裝及新增/收款/出貨操作。
- [ ] 真實 Supabase RLS 雙帳號隔離及跨裝置手動備份／還原。
- [ ] 瀏覽器關閉重開或離線後資料保留、JSON 可完整復原。
- [ ] 財務比對真實但非敏感的驗收樣本。

# ROBBIT ENTERPRISE V2.0.1｜測試報告

驗證日期為 2026-12-17。使用原始 V2.0.0 與 V1.1.0 ZIP 進行升級驗證。所有帳號、客戶、金額與資料庫均為隔離測試資料。

## 本次故障與修正驗證

- 使用 Playwright 1.55.0 在隔離目錄指定 `ubuntu26.04-x64` 平台，重現 `Playwright does not support chromium on ubuntu26.04-x64`。該次失敗發生於測試準備階段。
- 以 Playwright 1.56.0 對 `ubuntu24.04-x64` 做安裝預演，確認能列出 Linux 相依套件、Chromium Headless Shell 及 FFmpeg 的下載位置。平台指定只用於本機診斷，正式工作流程直接選用 Ubuntu 24.04。
- 在 Debian 13、Python 3.12.16 安裝 Playwright 1.56.0 配套的 Chromium Headless Shell 141.0.7390.37（build 1194）。使用預設瀏覽器執行檔實跑下面兩組瀏覽器測試。未以系統 Chrome 代替，也未略過登入或輸入檢查。
- 逐檔比對 V2.0.0 與本版的 migration，內容一致。這次修正不要求異動 Supabase 設定。

## 測試範圍與結果

| 項目 | 環境 | 結果 |
|---|---|---|
| 程式與業務運算 | Node.js 24 | 23 項通過，涵蓋帳務、成本、庫存、日期、CSV、資料格式、本機版本衝突、畫面、登入與分享憑證。 |
| 發行與更新 | Python 3.12、Git 2.56、本機 bare 遠端 | 16 項通過，涵蓋 Actions 執行環境、版本、設定、連線字串、公開檔案、ZIP、手冊校驗、取消、分支、快轉、清理與推送。gh 結果追蹤採模擬回應。 |
| 原版整包進版 | V2.0.0 與 V1.1.0 ZIP、獨立測試倉 | 透過更新核心完成 commit、push、重新 clone 及發行校驗。確認前一提交保留、V1.1.0 三個淘汰檔移除、自訂 CNAME 保留、忽略的私人備份 JSON 留在本機。 |
| 資料庫升級 | PostgreSQL 16.2 | 全新資料庫與原 V1.1.0 schema 均可套用。舊快照保留。重複執行會跳過，摘要被改或管理者不符會拒絕。 |
| 權限驗證 | PostgreSQL 真實角色與函式，模擬 Auth 身分 | 匿名與一般使用者不能直接讀寫帳本及快照。非指定使用者無管理權。查帳僅回傳授權對象的有效訂單及指定欄位。 |
| 本機版 | Chromium 141、Playwright 1.56.0 | 示範週期、建立週期、參考商品、照片、定價、開單、部分與全額收款、報表、費用、篩選、CSV、JSON 還原、多分頁衝突、手機排版、離線重開與 PDF 快取通過。 |
| 雲端介面 | Chromium 141、Playwright 1.56.0、PostgreSQL 16.2 | 管理者與客戶使用隔離瀏覽器內容。模擬 Supabase Auth 及 HTTP 閘道，操作實際前端並由 PostgreSQL 執行 RPC、權限與資料更新。 |
| GitHub Actions | actionlint 及 YAML 檢查 | 工作流程靜態檢查通過。網站輸出清單 22 個公開檔案，未帶入測試資料庫 URI 或管理者 UID。 |
| 圖解手冊 | Chromium 列印、PyMuPDF、Poppler | 20 頁，已檢查中文字型、頁面界線、章節書籤、目錄與圖片。客戶查閱連結及查閱碼已用無效示意值取代。 |

## 客戶資料保護驗收

| 情境 | 已驗證結果 |
|---|---|
| 兩名同名客戶、兩個週期有相同客戶 ID | 按分享內部綁定的管理者、週期、客戶 ID 隔離，沒有混入另一位或另一個週期的訂單。 |
| 訂單取消、收款備註、額外內部欄位 | 已取消訂單不列入。逐層檢查回傳鍵名，排除成本、實際出貨成本、定價類別、電話、備註、內部 ID 與額外欄位。 |
| 錯誤查閱碼、舊連結、已撤銷或逾期 | 不回傳對帳內容。重發後舊組合失效。客戶重新整理已撤銷對帳單時，畫面清除。 |
| 店家登記收款 | 示範訂單 1,040 元收到 100 元，餘額為 940 元。再收餘款後，客戶重新查詢會更新。 |
| 修改收件人、還原帳本 | 修改名稱或聯絡方式會清除該對象授權。還原時建立還原前快照，全部舊授權失效。 |
| 多裝置與裝置儲存 | 舊版本提交未覆蓋最新帳本。查帳頁不建立 IndexedDB，不把連結、查閱碼或回應寫入 localStorage 或 sessionStorage。 |
| 介面尺寸 | 管理者與客戶頁檢查 320、360、390、768 等寬度及桌機版。無整頁水平溢位。資料表可在各自區域捲動。 |

## 本機重跑

前端本身不依賴 npm 套件。從專案根目錄執行下列命令。Windows 可將 `python3` 改為 `py -3`。

```bash
python3 scripts/release.py check
npm test
python3 -m unittest discover -s tests -p 'test_*.py' -v
python3 -m pip install playwright==1.56.0
python3 -m playwright install --only-shell chromium
python3 -m http.server 8080 --bind 127.0.0.1
```

在 Ubuntu 24.04 的乾淨環境，可將瀏覽器安裝指令換成與 Actions 相同的 `python3 -m playwright install --with-deps --only-shell chromium`。\n\n保留伺服器視窗，另開終端機在同一目錄執行 `python3 tests/browser_e2e.py`。若系統已有可用 Chromium，可設定 `ROBBIT_CHROMIUM` 為執行檔的絕對路徑。

資料庫測試只可對可丟棄的本機 PostgreSQL 16 執行。須提供 psql、createdb、dropdb，測試帳號需可建立資料庫與測試角色。測試會建立隨機命名資料庫，結束後刪除該測試資料庫。請勿指定正式資料庫。CI 使用獨立的 postgres:16 service，無須手動準備。

```bash
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres PGDATABASE=postgres
# 依本機暫存測試叢集設定連線驗證
python3 tests/db_acceptance.py
python3 tests/browser_cloud.py
```

## 尚需在使用者實際環境確認

- Windows 的 CMD、Git Credential Manager、實際磁碟路徑及 GitHub CLI 驗證。已測 Python 更新核心，未操作使用者 D 槽。
- 本機測試未涵蓋 GitHub 託管的 Ubuntu 24.04 實機安裝、正式 Repository 的保護規則、Actions、Pages、Supabase Auth、Data API、連線字串與服務配額。未使用正式憑證，未推送或更動正式帳本。
- iPhone Safari 與 Android 實機安裝、背景頁籤節流及系統剪貼簿。瀏覽器尺寸測試不代表所有實機行為。
- 客戶取得連結與查閱碼後即可查帳。兩者須分開傳送。撤銷只能阻擋後續請求，無法收回已顯示內容。請先依 UserManual.pdf 第 20 頁用虛構資料驗收。

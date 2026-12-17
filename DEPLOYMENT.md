# ROBBIT ENTERPRISE V1.1.0 | 完整部署、升級與使用流程

本文件分為「首次建立」及「V1.0 升級」。GitHub 僅保存程式與參考素材；客戶、帳務、照片及備份不應上傳 GitHub。雲端使用 Supabase 的私人快照，不是即時同步。

## 0. 下載與環境

解壓 ZIP 後進入 `ROBBIT-ENTERPRISE` 根目錄（同層應包含 index.html、package.json、assets、.github/workflows）。
安裝：
- Git for Windows：https://git-scm.com/download/win
- Python 3：https://www.python.org/downloads/（安裝時可勾選 Add Python to PATH）
- Node.js 22 LTS：https://nodejs.org/（測試用；App 本身無 npm 套件依賴）

雙擊 `start-local.bat` 或開 PowerShell（不需 npm install）：
```powershell
py -m http.server 8080 --bind 127.0.0.1
```
瀏覽器開啟 http://localhost:8080/，若先開網頁時伺服器尚未啟動，重新整理即可。不要直接雙擊 index.html。停止服務按 Ctrl+C。

另開 PowerShell，於專案目錄：
```powershell
npm test
```

## 1. 首次建立 GitHub Repository

1. 前往 https://github.com/new ，Repository name 填 `ROBBIT-ENTERPRISE`。
2. 選擇可使用 GitHub Pages 的方案／Repository 可見性。GitHub Free 的 Pages 一般使用公開 repo；不要把營運資料放進 repo。
3. 建立空 repo，不初始化 README（已初始化的話請 clone，走第二章）。
4. 在解壓後根目錄執行以下指令。若使用既有帳號 tschiyu，以下 URL 可直接套用；若帳號不是 tschiyu，請換成實際帳號。

```powershell
git init
git add .
git status
git commit -m "Release ROBBIT ENTERPRISE V1.1.0"
git branch -M main
git remote add origin https://github.com/tschiyu/ROBBIT-ENTERPRISE.git
git push -u origin main
```

如果 Git 要求身分：
```powershell
git config --global user.name "YOUR NAME"
git config --global user.email "YOUR EMAIL"
```
以 Git Credential Manager 或 GitHub 正常授權，不要把 token 寫入程式碼或指令。確認 .github/workflows/pages.yml 及 browser.yml 均已上傳。

## 2. 已有 V1.0：升級 V1.1（跳過第一次建 repo）

每個使用中的裝置先開啟 V1.0「備份 → 下載完整備份」，保存在安全的非 repo 資料夾，關閉舊版所有頁籤/手機 App。原 Supabase、GitHub repo、Pages URL 都沿用。

在本機既有 Git 工作目錄：
```powershell
git status
git pull --ff-only
```
如果工作目錄有未提交變更，先處理，不要 force push。若未 clone：
```powershell
git clone https://github.com/tschiyu/ROBBIT-ENTERPRISE.git
cd ROBBIT-ENTERPRISE
```

從 V1.1 ZIP 內的 ROBBIT-ENTERPRISE 複製 **其內容** 到既有 repo 根目錄（含 .github、assets、tests 等），覆蓋同名程式檔，保留 .git。
```powershell
git status
npm test
git add .
git diff --cached --stat
git commit -m "Release ROBBIT ENTERPRISE V1.1.0"
git push origin main
```
注意：不把 JSON 備份、金鑰、客戶姓名與訂單內容放到公開 repo；不要強制覆寫 Git 歷史。仍使用原 origin URL。V1.1 未轉換 schema，正常 V1.0 資料可保留。不可同時打開 V1.0 / V1.1 並修改；新版本 revision 檢查限定新的 V1.1 頁籤。

## 3. GitHub Pages & Actions

Repository → Settings → Pages → Build and deployment → Source 設為 **GitHub Actions**。
- 到 Actions，選 Test and deploy ROBBIT to GitHub Pages → Run workflow → main。
- npm test 成功後打包公開的 index.html、CSS、JS、manifest、Service Worker、assets，接著 deploy-pages。
- 另有 Browser acceptance tests，push main 或手動 Run workflow；裝 Chromium，執行測試腳本。第一版/新版需確認兩個流程的執行結果。若 browser 測試失敗，不要當作正式驗收完成。
- Pages URL 以 Settings / Actions 顯示為準；若使用帳號 tschiyu 且 repo 名稱如上，預期為 https://tschiyu.github.io/ROBBIT-ENTERPRISE/ （待實際部署後確認）。
- Actions run 失敗：查看第一個紅色 Step 日誌；Pages Source 未選 Actions 時先完成設定，再重跑。

官方文件：https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site

## 4. 手機安裝及更新

iPhone/iPad：Safari 開啟實際 HTTPS 網址 → 分享 → 加入主畫面。
Android：Chrome 開啟 → 選單 → 安裝應用程式/加入主畫面。
Windows：Chrome / Edge 開啟 → 安裝網頁應用程式（可用時）。

已安裝 V1.0：關閉舊版後開啟新版，備份 → 檢查 App 更新。必要時關閉重開 App，確認側邊或設定頁版本 V1.1.0。不要為更新而清除網站儲存。首次載入需上網，離線快取安裝後，可離線操作本機資料。不同網址或瀏覽器有不同資料庫。

## 5. 初始化 Supabase（選用）

若已建立 V1.0 Supabase，不需重建表，也不需要新 SQL migration。
1. 前往 https://supabase.com/dashboard ，建立新 Project（自行保存資料庫密碼）。
2. SQL Editor → New query，貼入專案 `supabase/schema.sql`，執行。
3. Authentication → Users，新增並確認自己的 Email/password 帳號；必要時關閉不使用的公開註冊。
4. 取得 Project URL（https://xxxxx.supabase.co）及 Publishable key（或 legacy anon key）。不可使用 service_role/secret key。
5. 在 App → 更多／備份 → 設定與登入雲端，輸入 URL、公開 key、Email、密碼。登入密碼與 token 只保留在記憶體；重開 App 需要再登入。
6. 建立正式營運週期 → 建立雲端備份 → 輸入名稱。示範週期不會被上傳。
7. 另一台裝置開啟同一 App URL，登入同個 Supabase 帳號 → 選快照還原。還原會取代目前全部本機資料，請先在目標裝置備份。App 留一次還原前快照。
8. 若 401 / session 過期，登出重新登入；若 403 / RLS，確認 schema、帳號及 key。若 404，確認 Project URL 和表名。大圖片使備份檔過大時，先減少照片並以本機 JSON 保存。

RLS 只允許登入者讀取／新增自己 id 的備份，不公開任何資料。建議用兩個測試帳號確認 A 的備份對 B 不可見；正式資料不要用於測試。Supabase 免費/付費方案、限額與保留政策以官方為準。

## 6. 營運流程

1. 先「體驗示範週期」，可查看虛構訂單、財務、待辦、商品卡。已有示範時只會切換，不重複建立；按移除示範單獨刪除。
2. ＋週期 → 2027 年節限定 → 實際起訖日 → 年節商品範本（參考零售價，成本及其他價格手動維護）。
3. 商品 → 編輯：固定 SKU、規格、商品成本、每件包材、批發／廠商／零售價與可供銷售數量。可選相簿照片。
4. 客戶 → 新增客戶（手機從「更多」），或在新增訂單時快速建立。設定價格類別。
5. 新增訂單：訂單日期、客戶、品項、數量、價格、成交成本、出貨狀態、折扣、運費，若有已收款填首筆收款；沒有填 0。
6. 訂單清單可篩選起訖日、付款、出貨、搜尋姓名及商品。按收款，登記部分或全部金額；多次收款均保留日期、方式、備註。
7. 待出貨 → 修改已出貨/已交付。取消有收款之訂單前先完成實際退款處理，必要時更正帳務；App 本身不執行收退款。
8. 財務 → 損益、帳款及商品報表；可下載各類 CSV 或列印/PDF。因是週期管理用途，並非報稅、正式總帳或現金流量表。
9. 定期備份本機 JSON 或雲端快照。兩台裝置不可同時獨立編輯再期待自動合併。
10. 週期結束可封存；補登收款前先重新開啟。新週期可複製正式商品及價格，不複製庫存、客戶、訂單和示範資料。

## 7. 驗收與故障排查

- npm test：本次 21/21 通過。
- 選用本機實際瀏覽器驗收：先啟動 HTTP server，再執行：
```powershell
py -m pip install playwright
py -m playwright install chromium
py tests/browser_e2e.py
```
測試使用臨時 Chromium Profile，不讀取你的日常瀏覽器資料。若用其他端口，可設定環境變數 ROBBIT_TEST_URL。
- 本次環境 Chromium 缺失，下載遭 403，未完成瀏覽器、手機、GitHub 真實部署與 Supabase 真實連線。可使用 Actions 執行完整驗收，詳見 TEST_REPORT.md。
- App 提示其他頁籤已更新：重新載入再操作，不要覆蓋。保留 JSON。
- 影片/圖片載入錯誤：使用 JPEG、PNG、WebP（不保證所有裝置 HEIC 解碼）。
- 還原 JSON 被拒絕：保留原始檔；核對 schema=1、日期、商品和客戶參照。不可自行強行清空資料庫。
- 若新版本顯示空白/未更新：先確認 Pages workflow 成功，網址與 origin 相同；確認已保存所有資料，關閉多餘頁籤，從設定檢查更新或重開。

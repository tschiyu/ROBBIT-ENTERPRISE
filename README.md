# ROBBIT ENTERPRISE V1.1.0

適合年節預購、零食批發與零售的 **個人營運管理 PWA**。使用原生 HTML、CSS、JavaScript，無第三方前端依賴；桌機、手機皆可使用。品牌 Logo 由使用者提供，圖示 192 / 512 / Apple Touch 尺寸均由原圖生成。

## V1.1 重點改版

- 新版品牌化儀表板、四項營運待辦、最近銷售日起至多 14 天銷售圖、收款進度及近期訂單。
- 手機底部五項主選單（總覽／商品／訂單／財務／更多）；在更多可開啟客戶、週期及備份。行動版訂單／客戶採卡片式排列，桌機保留表格。
- 商品照片卡、成本提示、各類售價、單件價差、低庫存提醒、搜尋與排序。
- 訂單新增時可一次登記首筆收款；支援付款、出貨、起訖日與搜尋組合篩選；可匯出篩選結果。
- 獨立且可移除的示範週期（同時最多一個，虛構資料；不會上傳至 Supabase），避免混入正式營運週期。
- V1.0 的 schema 1 與 IndexedDB 名稱保留；新增本機 revision，防止兩個 V1.1 頁籤互相覆寫，以及原子化還原快照。
- PWA 版本一致的離線快取；表單內直接顯示錯誤。封存週期隱藏主要編輯入口。
- 新增 `start-local.bat`，另附瀏覽器驗收腳本及獨立 GitHub Actions Browser acceptance tests。

## 1. 功能

- 營運週期：自訂活動名稱與日期；切換、複製商品及價格、封存/重新開啟、刪除（須輸入名稱確認）。
- 商品：SKU、規格、成本、包裝成本、零售/批發/廠商價、自訂價格類別、商品照片（可從相簿選擇並壓縮）、選擇性數量追蹤。
- 訂單：多品項、客戶、日期、成交單價及成本快照、折扣、收取運費、實際出貨成本、出貨狀態、取消/恢復。
- 客戶與收款：聯絡方式、預設價格、未收/部分收款/已收清，多次收款、日期與付款方式、應收明細。
- 財務：活動損益、已知成本、毛利、營業淨利、應收帳款、商品排名、客戶帳款及其他營業費用。
- 報表：UTF-8 BOM 的 Excel 相容 CSV（商品資料、週期損益、商品銷售、客戶帳款、訂單、品項、收款、費用），瀏覽器列印/儲存 PDF。
- 本機：IndexedDB 自動儲存、匯出全週期 JSON、驗證後還原與一次還原前快照。
- 雲端：Supabase Email/Password 登入、私人版本快照、顯示備份清單、手動保存/還原。
- PWA：手機加入主畫面、Service Worker 離線快取與更新檢查。

## 2. Windows 本機執行

1. 安裝 Node.js 22+（只供自動測試；App 不需要 Node 建置）及 Python 3；亦可使用任意靜態 HTTP 伺服器。
2. 解壓 ZIP，開啟 PowerShell，切換至包含 index.html、package.json 的根目錄。
3. 可雙擊 `start-local.bat`；或手動啟動（下方二選一）：

```powershell
py -m http.server 8080
```

若 Python 命令為 python：

```powershell
python -m http.server 8080
```

瀏覽器開啟 http://localhost:8080/ 。請勿直接雙擊 index.html（ES Modules、IndexedDB 與 Service Worker 需要合適的 HTTP/HTTPS origin）。

測試：

```powershell
npm test
```

不須 npm install。Node 測試包含財務運算、資料驗證、CSV、雲端請求模擬。

## 3. GitHub Pages 部署（建議先用 GitHub 網頁設定）

本專案尚未建立遠端 Repository 或部署；下列為使用者在自己的 GitHub 帳號上操作的步驟。

1. https://github.com/new 建立 Repository，名稱：**ROBBIT-ENTERPRISE**。若使用免費 GitHub Pages，通常須 Public repo；若方案支援私人 Repository Pages，可用 Private。注意 Pages 的網站可見性與 Repository 可見性是不同設定。
2. 將本包根目錄全部檔案（包含隱藏的 .github/workflows/pages.yml）上傳或使用下列 Git 指令。
3. Repository → Settings → Pages → Build and deployment → Source → **GitHub Actions**。
4. 到 Actions 頁，選擇「Test and deploy ROBBIT to GitHub Pages」→ Run workflow → main。每次 push main 會自行啟動 Node 測試及部署。另有 Browser acceptance tests 工作流程（兩個工作流程為獨立執行；第一次需確認兩者都成功）。
5. 成功後從 Pages / Actions 取得實際網址，通常為 `https://<你的帳號>.github.io/ROBBIT-ENTERPRISE/`。

### Git 指令（Windows PowerShell）

先在 GitHub 建立空 Repository，不勾選新增 README，然後在已解壓縮的專案根目錄：

```powershell
git init
git add .
git commit -m "Release ROBBIT ENTERPRISE V1.1.0"
git branch -M main
git remote add origin https://github.com/YOUR_ACCOUNT/ROBBIT-ENTERPRISE.git
git push -u origin main
```

將 YOUR_ACCOUNT 替換為自己的 GitHub 帳號。若已建立 README 或已有 commit，勿 force push，先將既有歷史整合。依 Git Credential Manager / GitHub CLI 正常登入。上傳前確認 git status：不得包含任何備份 JSON、客戶清單、金鑰或密碼。

若直接使用 GitHub 網頁上傳，請確認 `.github/workflows/pages.yml` 存在，否則無法啟動 Actions。官方參考：https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site

### 已有 V1.0 的專案：安全升級而非重建

不需要新建 GitHub repo 或新建 Supabase。請先在每台裝置的 V1.0 匯出 JSON，關閉所有舊版頁籤及已安裝 App，然後將 V1.1 完整專案內容覆蓋到原 repo 的工作目錄（保留原有 .git 與 Git 歷史）。不要把解壓外層目錄套兩層。執行 `git status`、`npm test`、commit 與 push。GitHub Pages URL 必須不變；上線後至備份頁檢查 App 更新，再重開 App。確認原週期、商品、客戶、訂單、收款、費用及照片皆在，再開始新增資料。如需還原，使用先前的 JSON。

V1.1 保留原 schema = 1 及 robbit-enterprise IndexedDB。新修訂資訊為額外的本機 meta，不會變更備份 JSON schema；正常 V1.0 原有資料可直接讀取。新版進一步驗證產品／客戶參照與價格類別；外部手工修改、損毀或不合法的舊檔可能被拒絕，請保留原檔並排查。勿同時開著舊版 V1.0 修改資料，因舊版不認得新版 revision。

完整首次建置與更新命令請見 DEPLOYMENT.md。

## 4. 手機安裝

部署成功，使用 HTTPS 網址首次載入：
- iPhone / iPad：Safari 開啟 → 分享 → 加入主畫面。
- Android：Chrome 開啟 → 選單 → 安裝應用程式／加入主畫面；若有 App 安裝提示依提示操作。
- 電腦 Chrome/Edge 可使用安裝圖示或瀏覽器選單。

手機開啟 App 初始資料獨立於電腦；若要移轉，請用 JSON 或雲端快照還原。完成初次載入後 Service Worker 會快取應用程式檔案；網路中斷仍可編輯本機資料。雲端功能需網路。

## 5. 初次使用流程

0. 可先按「體驗示範週期」操作虛構資料；確認後按「移除示範」，不影響正式週期。
1. 點「＋ 週期」，輸入名稱（例如 2027 年節限定）、實際起迄日。
2. 商品來源選「年節限定參考商品」，即帶入附件七種商品名稱、零售價與部分參考圖片，**沒有實際成本、批發價、廠商價、客戶或訂單**。商品照片可自行替換；禮盒未提供單品照片，留空。
3. 進入商品編輯成本、包裝成本、價格及可供數量。
4. 新增客戶或在訂單中快速新增。新增訂單時依所選價格類別帶入商品價，可更改成交單價及成交成本。
5. 新增訂單時可選填本次已收及付款方式，收款日期為今天。後續進訂單詳細 → 新增收款；未收／部分收款／已收清會自動計算。
6. 財務報表可新增非商品成本/出貨成本的其他費用，匯出 CSV 或列印/PDF。
7. 封存已結束的週期；後續若需補登收款，先重新開啟週期。
8. 在備份頁定期下載完整 JSON 或建立雲端備份。新週期可複製原有商品及定價，庫存、客戶與訂單不複製。

### 附件參考商品（需自行核對）

| 品項 | 規格 | 零售價 (NT$) |
|---|---:|---:|
| 古早味花生糖 | 300g | 200 |
| 五香花生 | 370g | 230 |
| 麻辣花生 | 370g | 250 |
| 原味豌豆酥 | 270g | 180 |
| 養生黑豆 | 275g | 190 |
| 雙味花生禮盒 | 1組 | 590 |
| 經典三味禮盒 | 1組 | 490 |

## 6. Supabase 雲端備份設定

雲端功能可選用，不登入仍可正常離線操作；Supabase 方案與用量限制依官方為準。

1. 前往 https://supabase.com/dashboard 建立獨立 Project。
2. SQL Editor → New query，貼入本專案 `supabase/schema.sql` 的完整內容並執行。
3. Authentication → Users，新增自己的 Email/password 使用者（依介面完成確認或建立已確認帳號）。建議停用不需要的公開註冊；**不要與其他人共用登入**。
4. 從專案 Connect 或 Settings / API Keys 取得 Project URL 與 **Publishable key（sb_publishable_...）或 legacy anon key**。不可使用 service_role 或 secret key。
5. 在 ROBBIT App → 備份 → 設定與登入雲端，貼入 URL 與公開 key，輸入 Email、密碼。
6. 登入完成後點「建立雲端備份」，輸入備份名稱（只包含正式週期，示範資料不會上傳）。
7. 在其他裝置開啟同一網址，使用同一帳號登入 → 選擇備份 → 還原。還原會取代該裝置全部資料，請先備份。
8. 如登入逾時（401），登出後重新登入。每次登入工作階段只保留在記憶體，不寫入登入密碼或 token。資料庫 RLS 按使用者 id 隔離，App 只允許讀取和新增自己的快照。

官方文件：https://supabase.com/docs/guides/auth/managing-user-data

不要把 Supabase 資料庫密碼、service_role、使用者密碼或 JSON 備份 commit 到 GitHub。私人客戶/財務資訊僅在本機資料庫或使用者主動上傳的雲端快照。公開 Pages 會向任何可訪問者提供前端程式及內建參考品牌素材，並不提供登入前的本機使用鎖；請使用受保護的手機/電腦。

## 7. 財務口徑與限制

- 每筆金額以整數分儲存（TWD，可到小數兩位），份/袋/組等銷售數量為整數。
- 訂單金額＝品項數量 × 成交單價的總和 − 整單折扣 ＋ 收取運費。
- 成交成本＝商品成本 ＋ 單件包裝成本。新訂單凍結快照；修改商品成本與定價不影響歷史訂單。可編輯原訂單補登未知成本。
- 毛利＝營收 − 成交商品成本 − 實際出貨成本；淨利＝毛利 − 其他營業費用。若任一品項成交成本未設定，毛利及淨利顯示未知（不可將未知成本當零）。
- 應收＝有效訂單金額 − 登記收款金額。部分收款可多次登記；收款不超額。週期後收款仍歸屬原訂單週期，不按收款日另外分期；取消訂單不列入財務報表。
- 商品明細毛利不含整單折扣、運費、其他費用分攤。其他費用避免重複列入已計算的成本。
- 庫存為「總可供銷售數量 − 有效訂單件數」，允許超量預購，但新增訂單會警告。不是完整採購、進貨批次或物流庫存系統。
- 收款更正可移除記錄（不會真正退款）。取消帶收款的訂單前需先確認退款並移除收款記錄。沒有法定稅務申報、資產負債表、發票或正式總帳功能。
- V1.1 雲端仍為手動版本備份，不是即時多裝置同步或衝突合併。新版同一瀏覽器中使用 revision 檢查拒絕過期頁籤寫入，請重新讀取本機資料後再操作；不同裝置仍須手動備份／還原，請選擇單一主要編輯裝置。
- JSON 備份涵蓋所有週期與使用者上傳圖片，未加密，應保存在受控位置。本機若清除網站資料、無痕模式或更換網址可能造成資料消失；定期備份。
- 目前照片會縮至最長邊 720px 的 JPEG；若裝置不支援 HEIC 解碼，請轉成 JPEG/PNG。相簿選取與手機安裝的實機驗收待完成。
- 本版尚未在實際 GitHub Pages、私人 Supabase 及 iPhone/Android 實機完成端對端驗證。詳細測試狀態見 TEST_REPORT.md。

## 8. 驗收

`npm test`：21 項 Node 測試（財務、資料驗證、雲端 API mock、操作渲染 smoke、revision 及 IndexedDB double）。本次本機 Chromium 缺失，下載遭 403，實際瀏覽器驗收待執行。GitHub Actions 包含另外的 Browser acceptance tests，也可自行於本機安裝 Playwright 執行。詳見 TEST_REPORT.md。

## 9. 更新版本

改版時需同步更新 model.js VERSION、manifest 需要的內容、sw.js CACHE 版本與 package.json；push main 後 Actions 自動部署。App 備份頁點「檢查 App 更新」，或關閉並重開 App。升版本前先備份資料，資料格式 schema 若改變須提供 migration。

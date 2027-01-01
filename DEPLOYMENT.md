# ROBBIT ENTERPRISE V3.0.0｜部署與發行

正常進版只需要一份完整 ZIP 和本機 Git 工作目錄。Supabase 繼續提供身分驗證、帳本及客戶查閱。Actions 會在新版本有資料庫變更時套用尚未執行的 SQL。帳號停用、服務暫停、用量超限或金鑰更換仍需要處理。

## 已有雲端帳本時

1. 先下載完整 JSON 到 Git 目錄外。保留目前的 Supabase 專案、GitHub 四個欄位與 Pages 網址。**請勿把共同管理者的 UID 填入 `ROBBIT_ADMIN_UID`**。
2. 第一次啟用申請與重設密碼時，先核對下方 [信箱驗證與密碼重設](#信箱驗證與密碼重設)。符合時無須改動。日後成員申請、審核及停用都從 App 操作。
3. 依 [日後進版](#日後進版) 發布。工作流程會保留既有資料庫歷史，執行尚未套用的歷史 migration。本版由 Actions 套用第五份 migration，舊週期先限主管理者存取，既有專案無須手動執行 SQL。部署後重開 App，核對訂單、收款、支出與原帳本。已有正式資料時，無須再次匯入或還原。

## 第一次升級

先從舊裝置下載 JSON 並關閉舊分頁。沿用原本 ROBBIT 專案、原帳號與原 Pages 網址。勿使用 TravelBook 的資料庫或機密。

### 1. 確認 Supabase

- 到 [Dashboard](https://supabase.com/dashboard) 開啟 ROBBIT Project。若未建立則建立一個專用 Project，保存資料庫密碼。
- Authentication → Users，選擇 Email 已確認的主管理者，複製 User UID。全新專案可用 Add user 建立第一位主管理者並完成信箱確認。往後由共同管理者在 App 自行註冊。查帳客戶無須建立帳號。
- 取得 Project URL、Settings → API Keys 的 Publishable key。Data API 須啟用，且 exposed schemas 中包含 `public`。請保持 `robbit_private`、`robbit_meta` 不對外公開。
- 點 Connect → URI → Session pooler，複製 5432 連線字串。使用該專案的資料庫密碼，替換包含方括號的密碼占位符。密碼內的特殊字元只編碼一次，例如 @ → %40、# → %23、/ → %2F、% → %25。不要把整段 URI 一起編碼。請勿使用 6543。

下例只說明格式。實際主機、專案識別碼及區域以 Connect 提供的值為準。

```text
postgresql://postgres.PROJECT_REF:ENCODED_PASSWORD@aws-0-REGION.pooler.supabase.com:5432/postgres?sslmode=require
```

可在自己電腦的 PowerShell 執行下列命令，只輸入密碼取得編碼結果。編碼結果等同密碼，勿交給他人。

```powershell
py -3 -c "import getpass,urllib.parse; print(urllib.parse.quote(getpass.getpass('Database password: '), safe=''))"
```

### 信箱驗證與密碼重設

在 Supabase → Authentication 逐項確認。設定位置可能隨後台調整；技術設定僅列在本部署文件。

| 設定位置 | 正式值與驗收方式 |
|---|---|
| Sign In / Providers | 開啟 **Email**、**Allow new users to sign up** 和 **Confirm Email**。App 要求先驗證信箱才能進入待審名單。啟用新使用者註冊會允許外部人士建立 Auth 帳號，帳本權限仍需現任管理者核准。 |
| URL Configuration | Site URL 設為 Deploy Pages 顯示的正式 App 根網址，Redirect URLs 加入相同網址。保留專案路徑與結尾的斜線，例如 `https://tschiyu.github.io/ROBBIT-ENTERPRISE/`。請換成實際部署網址，避免使用萬用字元。若使用自訂網域，請以最終對外網址為準。 |
| SMTP Settings | 要寄信給 Supabase 專案團隊以外的人，請啟用自訂 SMTP 並填入寄信服務核准的寄件者、主機、連接埠、帳號及密碼。SMTP 密碼只存入服務後台。請檢查寄件網域、寄送頻率和郵件攔截。 |
| Email Templates | Confirm signup 和 Reset password 保留預設驗證連結 `{{ .ConfirmationURL }}`。如使用自訂範本，實際確認兩種信件均能回到正式 App。 |

Actions 在部署前讀取公開的 Auth 設定，註冊關閉或未要求確認信箱會顯示警告。這項提示不會阻擋原主管理者使用帳本。工作流程不更改 Auth 設定，不讀 SMTP 密碼，也不代寄信。無須把 `service_role` 或其他服務端密鑰放進前端或 GitHub Variables。

**啟用驗收**　部署完成後，用可收信且經授權的測試信箱提出申請。開信驗證，確認核准前無法開帳。從主管理者帳號核准，再登入測試帳號，修改密碼，登出並完成忘記密碼流程。最後停用測試成員並確認其無法再載入帳本。 核准帳號後應先看到空清單。確認自行建立、直接指派、邀請送審、拒絕、核准和撤銷的範圍。

寄信與驗證機制請參考 [自訂 SMTP](https://supabase.com/docs/guides/auth/auth-smtp)、[回站網址](https://supabase.com/docs/guides/auth/redirect-urls)、[密碼登入](https://supabase.com/docs/guides/auth/passwords) 和 [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow)。

### 2. 到 GitHub 設定一次

在 ROBBIT Repository → Settings → Secrets and variables → Actions 的 **Repository 層級** 建立以下四項。名稱大小寫與底線請照表填寫，不要在值外加引號。

| 分頁 | 名稱 | 內容 | 進入網頁 |
|---|---|---|---|
| Variables | `SUPABASE_URL` | `https://PROJECT_REF.supabase.co` | 是 |
| Variables | `SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_` 開頭的公開金鑰 | 是 |
| Secrets | `SUPABASE_DB_URL` | 上述單行 URI，含已編碼的資料庫密碼 | 否 |
| Secrets | `ROBBIT_ADMIN_UID` | 已確認帳號的 UUID | 否 |

Settings → Pages → Build and deployment → Source 選 **GitHub Actions**。確認 Actions 已啟用，允許 GitHub 官方 actions，且 main 可以部署至 github-pages 環境。保護 main 和工作流程的修改權限，因為可改部署程式的人可能取得部署機密。正式站的程式、品牌圖片及手冊都是公開資源，請勿放入真實交易截圖。

### 3. Windows 工作環境

安裝 [Git for Windows](https://git-scm.com/downloads/win) 和 [Python 3.10 或更新版](https://www.python.org/downloads/windows/)。勾選 Python launcher 或加入 PATH。若希望自動等候 Actions 結果，可另裝 [GitHub CLI](https://cli.github.com/) 並執行 `gh auth login`。Git 推送與 CLI 查詢各自需要有效認證。確認 Git 的 user.name、user.email 已設定。

```powershell
git --version
py -3 --version
Set-Location 'D:\_GitHub_Owner_WorkSpace\_ROBBIT-ENTERPRISE_Github'
git status
git branch --show-current
git remote get-url origin
```

此工具適用於已有提交的 ROBBIT 專案，遠端須為 GitHub HTTPS 或 SSH，Repository 名稱為 ROBBIT-ENTERPRISE 或對應的底線名稱，origin 讀寫位置相同，分支為 main。若使用組織或自訂擁有者，請核對畫面顯示的 owner。新電腦先 clone 現有專案，不要重新初始化。

**僅全新專案**才使用以下命令。先建立空的 GitHub Repository，解壓後從只有本發行檔案的乾淨目錄執行。將 OWNER 換成實際帳號。確認沒有 JSON 備份、金鑰及私人照片。若第一次 push 時 Pages 尚未開啟，完成上方設定後手動重跑 Actions。

```powershell
py -3 scripts/release.py check
git init -b main
git add -- .
git status --short
git commit -m "Release ROBBIT ENTERPRISE V3.0.0"
git remote add origin https://github.com/OWNER/ROBBIT-ENTERPRISE.git
git push -u origin main
```

## 日後進版

1. 從正式站下載備份。將新 ZIP 解壓至獨立目錄，與現有 Git 工作目錄分開。
2. 雙擊新版 `update.bat`。預設 `D:\_GitHub_Owner_WorkSpace\_ROBBIT-ENTERPRISE_Github`，正確時按 Enter。其他位置請貼到 Repository 根目錄。
3. 看清楚 Origin 和即將執行的動作，輸入一次 `Y` 及 Enter。首次 GitHub 登入或系統安全提示依電腦設定而定。工具本身無需輸入 Supabase 密碼。結束時 pause 用於保留結果。
4. 工具會驗證版本與 SHA-256 清單，檢查乾淨的 main，fetch 後僅允許快轉，檢查已套用 migration 不變，複製指定檔案，移除已知淘汰的追蹤檔，檢查暫存範圍，commit 並一般 push。完成後比對本機與遠端 SHA。
5. Push 至 main 自動觸發 `.github/workflows/pages.yml`。有登入 gh 時等待同一 commit 的工作結果，否則提供 Actions 網址。若 GitHub 環境要求核准，仍須由指定人員核准。

從舊版升級時會清除下列已淘汰的追蹤檔 `.github/workflows/browser.yml`、`supabase/schema.sql`、`tests/v11.test.js`。瀏覽器驗收併入 pages.yml，SQL 改為 migrations，營運測試改為 operations.test.js。保留 .git、提交歷史與清單外自訂檔。發行清單中同名追蹤檔會更新，包括 .gitignore 與 .gitattributes。若曾自行修改受管理檔案，請先比對。碰到未提交變更、同名本機檔、分支分歧或未知 migration 會停止。工具不做 force push、reset、stash 或 git clean。

只想同步而不進版時，在解壓根目錄執行以下命令。

```powershell
.\update.bat --sync-only
```

## Actions 執行順序

三個工作都指定 `ubuntu-24.04`。需要 Python 的工作由 `actions/setup-python@v6` 選用 3.12。測試先列出 Linux、Python 與 Playwright 版本，再安裝 Chromium Headless Shell 及相依套件。測試會實際啟動瀏覽器。任何一個工作失敗，後面的工作就不會執行。

| 工作 | 驗證與結果 |
|---|---|
| Test and package | 檢查手冊、Markdown、版本與檔案雜湊，執行 Node.js 24 和 Python 測試，再用 Playwright 1.56.0、Chromium 141 與隔離 PostgreSQL 16 驗收。完整 ZIP 會放入 ROBBIT-ENTERPRISE artifact。 |
| Prepare Pages and migrate | 只複製公開清單，根據兩個 Variables 產生公開 config.js。以 Secrets 驗證專案及管理者，執行資料庫交易。最後用無效憑證檢查匿名查詢不回傳帳務資料，並檢查註冊與信箱驗證設定。 |
| Deploy Pages | 只有前兩項成功才發布。從環境輸出開啟正式網址，關閉舊頁籤後確認版本。 |

正式站只使用部署後產生的公開設定。Repo 內 `config.js` 保持 null，只有 localhost 等回環位址會啟用獨立模式。公開站如缺設定會關閉登入，避免誤用本機資料。

資料庫連線經比對主機、專案、帳號、連接埠及 TLS 選項後才傳入 psql 子行程。交易使用 advisory lock 和 `robbit_meta.applied`，記錄檔名與 SQL 摘要。已套用的 migration 只核對，新增檔依序執行。SQL 或管理者核對失敗時交易回滾。若 DB 已提交後 API 驗證或 Pages 發布才失敗，資料庫不會跟著回滾。修正設定後從 Actions → ROBBIT Enterprise → Run workflow → main 重跑。

## 升級後與資料保護

原 public.robbit_backups 保留。只有主管理者可操作整本雲端快照及還原。還原時先自動保存快照，再撤銷所有客戶分享、週期授權、邀請和待審週期申請。還原後請重新指派，不會從 JSON 取得任何權限。

### V3.0.0 週期權限與資料相容性

- 保留前四份 migration，新增 `20270101000100_cycle_access.sql`。權限依目前登入的 Auth UID 判斷。V2.9.0 及以前沒有可信的週期建立者，既有週期只對主管理者開放。舊帳號仍能登入，由主管理者指派後才可看舊週期。
- `robbit_private.cycle_access` 保存有效成員授權，來源有自行建立、直接指派、申請核准。邀請只保存摘要，7 天到期。每次換碼或停用會清除舊碼的待審申請。以 `rb_scope` 管理授權清單、申請、決策及撤權，不開放底層資料表。
- `rb_open` 回傳可見週期與有效分享。共同管理者的 `rb_save` 在帳本鎖定後比對版本，合併可見變更，保留其他週期，拒絕未授權 ID 及刪除獲指派週期。授權調整會推進帳本版本，遇版本衝突應重新整理。授權與邀請不隨備份還原。

- Schema 仍為 1，本版合計五份 migration。其中 `20261223000100_deliveries.sql` 只更新客戶唯讀 API 的欄位投影，不改寫原始帳本、快照或授權。Actions 自動核對並套用，既有 Secrets、Variables、主管理者 UID 不需調整。
- 訂單可選 `deliveries` 陣列，每批包含唯一 ID、實際日期、各商品 ID 與正整數數量、內部備註。前端驗證數量不可超過該商品訂購總量，依紀錄自動推導部分／全部交付狀態。無此欄位的舊訂單保留原狀態。客戶 API 僅回傳經白名單選出的商品名稱、規格、日期與數量，不提供 ID 或內部備註。
- 管理者在線名單設定、10／15／30／60 秒更新間隔（預設 30 秒）、立即更新、30 秒心跳、90 秒逾時及版本衝突檢查維持不變。
- 原有的可選 `products[].components` 與 `orders[].lines[].components` 位於各週期原 JSON 帳本，每項使用同一週期的商品 ID 和每組數量。舊資料沒有欄位時仍為普通商品／歷史單品，不會自動修改。在 App 中轉為組合並選擇套用範圍才原子儲存組成及歷史快照。選擇「全部既有訂單」可覆寫該商品原本不同的快照，包括取消品項；金額與其他欄位不變。
- 組合只允許同週期普通商品，禁止循環與巢狀、重複成分或孤立引用；產品驗證與訂單快照驗證會檢查相關欄位。商品自身舊進貨紀錄保留但追蹤停用；實體庫存由單品進貨、單售以及有效組合訂單共同計算。原金額、照片、訂單、收款與費用保持不變，客戶對帳仍維持伺服器欄位白名單，不透露成分庫存。
- 舊版總可供數量遷移、分批進貨、在線狀態（30 秒心跳、90 秒逾時）、照片縮放、相容成本原始欄位及運費規則均保留。新功能不增加額外財務支出或銷售品項。備份、還原及週期複製支援組成，複製時重綁新週期商品 ID。
- 升級前保存完整備份。部署後請所有管理者關閉舊 App／分頁、確認 V3.0.0 再維護，避免舊版編輯商品或訂單時清除組成快照或分批交付紀錄。若需要把舊禮盒交易納入組合扣庫存，先核對有效訂單、成分進貨與歷史組成，於編輯時選擇適合的套用範圍，再確認在庫及原帳款並建立新版快照。

若部署成功後仍顯示舊版，先備份，從「備份 → 檢查 App 更新」檢查並關閉所有舊 App／分頁再重開。桌面 Chromium 可在 DevTools → Application → Service Workers 查看新 worker 是否 waiting，選 skipWaiting 後重新載入。不要清除整個站點儲存資料。

### 成員、裝置與資料範圍

- `20261217000200_team.sql` 新增內部成員表及 `rb_access`、`rb_team`、`rb_review`。申請人完成信箱驗證後，查詢本人狀態或管理者更新名單時才建立待審項目。沒有 App 申請標記的其他既有 Auth 使用者不會自動取得身分。
- 只有主管理者能審核帳號、分配週期、審核邀請申請、停用及恢復。審核時請核對完整信箱，勿只看自填姓名。資料庫透過目前 Auth 身分與成員紀錄判定權限，並核對登記信箱。成員無法自行核准，重設密碼也不會授予新權限。
- 共同管理者僅能讀寫有權限的週期。撤銷週期授權時停用其在該週期發出的新版客戶分享。帳號停用會停用該成員發出的新版分享，帳號恢復後保留原週期授權。無發行者紀錄的歷史分享請另行核對。前景頁約每分鐘檢查權限，不能收回已下載或先前已載入的資料。
- 管理者第一次成功開啟帳本後，在這台裝置保留加密的更新憑證，瀏覽器以 IndexedDB 保存不可匯出的金鑰。重新開啟時會向伺服器更新登入並重新核權。App 不設閒置登出。手動登出會清除同站同設定檔的登入。瀏覽器、主畫面 App 與不同裝置的儲存空間可能分開，請逐一確認。
- 請只在信任的裝置與網站使用。相同來源的程式碼仍能使用瀏覽器內的金鑰。如有共用網域下的其他網站，建議正式站使用專用網域。請勿將備份、密碼或身分資料放入公開儲存庫。服務端的 [登入工作階段政策](https://supabase.com/docs/guides/auth/sessions) 仍會生效。

### 寫入與客戶分享

正式帳本使用單份 JSONB 與版本號。每次編輯提交前端驗證過的可見正式資料。資料庫鎖定帳本列，拒絕過期寫入。已授權客戶只有 `rb_statement` 可查，該函式依伺服器綁定的帳本、週期及客戶 ID 逐欄建立回應。客戶頁不接受由查詢者指定的客戶 ID。查閱碼及連結原文不存入資料表，伺服器保存查閱憑證的摘要。兩者必須分開傳送。資料庫不做真人身分核驗。查閱權杖如有外洩立即撤銷。

第一次上線請用獨立測試週期及虛構客戶／交易驗收登入、收款、分享、隔離及撤銷，並核對正式資料。若需要更換指定管理者，不要刪除舊帳號或任意變更 UID。請先完整備份，另行規劃經授權的帳本與快照移轉。

## 故障處理

### 申請、收信或登入

| 現象 | 檢查方式 |
|---|---|
| 申請被擋、Actions 有 Auth 警告 | 核對 Email、允許新使用者註冊及 Confirm Email。修正後可直接再試，毋須重新套用交易資料。 |
| 沒收到驗證或重設信 | 核對完整信箱、垃圾郵件、SMTP、寄信上限與 Auth 記錄。驗證信可由 App 重寄。請勿轉傳郵件連結。 |
| 連結回到 localhost 或錯誤頁 | 確認 Site URL、Redirect URLs、路徑、結尾斜線與信件範本。修正後重新申請，使用最新信件。 |
| 無法重設密碼 | 用一般瀏覽器從正式站申請，並在同一設定檔開啟最新連結。驗證資料最多保留 1 小時，服務端連結也可能提前過期。進入重設表單後請在 10 分鐘內完成。 |
| 找不到待審成員 | 確認使用正式站的「申請共同管理者」且已完成驗證，再按「更新名單」。檢查是否已由其他人處理。既有帳號重複註冊不會重新排隊。 |
| 重開時要求登入 | 確認是同一網址、同一瀏覽器或原主畫面 App，使用一般模式並允許儲存網站資料。若只因暫時斷線，先按「重新連線」。另查成員狀態、改密碼或服務撤銷紀錄。 |

### 其他狀況

| 畫面 | 處理 |
|---|---|
| 安裝 Chromium 遇到 Ubuntu 26.04 錯誤 | 確認選到新提交的工作流程，Linux 應為 Ubuntu 24.04、Python 3.12、Playwright 1.56.0。舊提交重跑仍會沿用舊設定。 |
| Working tree not clean | 檢查 `git status`，先保存自己修改的內容。避免直接覆蓋或清空。 |
| Local main is ahead / diverged | 比對 `git log --oneline --left-right main...origin/main`。若上一輪已提交但推送失敗，確認原提交及遠端，再按實際情況正常推送。 |
| Same or newer version | 相同版本不會重複提交。若只需要重跑，使用 Actions 的 Run workflow。 |
| Mismatch / digest | 使用完整的未修改 ZIP。資料庫歷史不符時找回原 migration，勿直接改紀錄表。 |
| 管理者登入失敗 | 檢查帳號確認狀態、密碼、原專案、綁定 UID 及 Data API。 |
| 同步逾時 | 重新整理後先核對是否已入帳。不得直接重複登記收款。 |
| 更新後仍顯示舊版 | 檢查 Deploy Pages 對應 SHA，再使用「檢查 App 更新」並關閉所有分頁與主畫面 App。不要在備份前清除網站資料。 |

## 發行維護

此節給製作下一版 ZIP 的維護者。一般管理者只需執行上方進版工具。

1. 更新 package.json、model.js、sw.js、update.bat 和四份 Markdown，README 只寫當前狀態。更新 scripts/manual.html 的版本與內容，包含客戶頁的手冊定位。依需要調整 tests/browser_cloud.py 的實際操作與截圖。
2. 新增 SQL 採 `YYYYMMDDHHMMSS_description.sql`，不含外層交易指令。只新增，勿重寫或刪除已發行的 migration。同步更新 scripts/release.py 清單、sw.js 快取項目、scripts/update.py 退役名單及測試。
3. 在隔離的 PostgreSQL 測試環境依 TEST_REPORT.md 設定 PG 變數。安裝 Playwright 1.56.0、PyMuPDF、Chromium Headless Shell 與 Noto Sans CJK TC。執行下列命令。手冊產生器會走測試流程擷取新畫面，以 PyMuPDF 產生 PDF、檢查頁面排版及書籤，再嵌入來源摘要。請逐頁檢查 PDF，不得使用正式帳務。
4. 記錄實測結果後重新封存清單並執行完整驗收。Scripts 的 check 會拒絕版本、PDF 來源摘要與發行雜湊不符的內容。文字內容正確性仍需人工核對。請勿把 checksum 當作簽章，僅使用可信來源的 ZIP。

```bash
python3 scripts/manual.py
python3 scripts/release.py seal
python3 scripts/release.py check
python3 -m unittest discover -s tests -p 'test_*.py'
npm test
python3 scripts/release.py zip dist
```

技術參考包括 [Supabase 連線](https://supabase.com/docs/guides/database/connecting-to-postgres)、[公開金鑰](https://supabase.com/docs/guides/getting-started/api-keys)、[RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)、[函式權限](https://supabase.com/docs/guides/database/functions) 及 [GitHub Pages 工作流程](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)。

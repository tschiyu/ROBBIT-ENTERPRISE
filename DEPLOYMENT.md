# ROBBIT ENTERPRISE V2.0.1｜部署與發行

正常進版只需要一份完整 ZIP 和本機 Git 工作目錄。Supabase 繼續提供身分驗證、帳本及客戶查閱。Actions 會在新版本有資料庫變更時套用尚未執行的 SQL。帳號停用、服務暫停、用量超限或金鑰更換仍需要處理。

## 第一次升級

先從舊裝置下載 JSON 並關閉舊分頁。沿用原本 ROBBIT 專案、原帳號與原 Pages 網址。勿使用 TravelBook 的資料庫或機密。

### 1. 確認 Supabase

- 到 [Dashboard](https://supabase.com/dashboard) 開啟 ROBBIT Project。若未建立則建立一個專用 Project，保存資料庫密碼。
- Authentication → Users，選擇 Email 已確認、知道登入密碼的一位管理者。複製 User UID。新增管理者時可用 Add user 建立且確認帳號。建議停止不需要的公開註冊。無須逐一為客戶建立帳號。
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
git commit -m "Release ROBBIT ENTERPRISE V2.0.1"
git remote add origin https://github.com/OWNER/ROBBIT-ENTERPRISE.git
git push -u origin main
```

## 日後進版

1. 從正式站下載備份。將新 ZIP 解壓至獨立目錄，與現有 Git 工作目錄分開。
2. 雙擊新版 `update.bat`。預設 `D:\_GitHub_Owner_WorkSpace\_ROBBIT-ENTERPRISE_Github`，正確時按 Enter。其他位置請貼到 Repository 根目錄。
3. 看清楚 Origin 和即將執行的動作，輸入一次 `Y` 及 Enter。首次 GitHub 登入或系統安全提示依電腦設定而定。工具本身無需輸入 Supabase 密碼。結束時 pause 用於保留結果。
4. 工具會驗證版本與 SHA-256 清單，檢查乾淨的 main，fetch 後僅允許快轉，檢查已套用 migration 不變，複製指定檔案，移除已知淘汰的追蹤檔，檢查暫存範圍，commit 並一般 push。完成後比對本機與遠端 SHA。
5. Push 至 main 自動觸發 `.github/workflows/pages.yml`。有登入 gh 時等待同一 commit 的工作結果，否則提供 Actions 網址。若 GitHub 環境要求核准，仍須由指定人員核准。

本版清除的舊追蹤檔為 `.github/workflows/browser.yml`、`supabase/schema.sql`、`tests/v11.test.js`。瀏覽器驗收併入 pages.yml，SQL 改為 migrations，營運測試改為 operations.test.js。保留 .git、提交歷史與清單外自訂檔。發行清單中同名追蹤檔會更新，包括 .gitignore 與 .gitattributes。若曾自行修改受管理檔案，請先比對。碰到未提交變更、同名本機檔、分支分歧或未知 migration 會停止。工具不做 force push、reset、stash 或 git clean。

只想同步而不進版時，在解壓根目錄執行以下命令。

```powershell
.\update.bat --sync-only
```

## Actions 執行順序

三個工作都指定 `ubuntu-24.04`。需要 Python 的工作由 `actions/setup-python@v6` 選用 3.12。測試先列出 Linux、Python 與 Playwright 版本，再安裝 Chromium Headless Shell 及相依套件。測試會實際啟動瀏覽器。任何一個工作失敗，後面的工作就不會執行。

| 工作 | 驗證與結果 |
|---|---|
| Test and package | 檢查手冊、Markdown、版本與檔案雜湊，執行 Node.js 24 和 Python 測試，再用 Playwright 1.56.0、Chromium 141 與隔離 PostgreSQL 16 驗收。完整 ZIP 會放入 ROBBIT-ENTERPRISE artifact。 |
| Prepare Pages and migrate | 只複製公開清單，根據兩個 Variables 產生公開 config.js。以 Secrets 驗證專案及管理者，執行資料庫交易。最後用無效憑證檢查匿名查詢不回傳帳務資料。 |
| Deploy Pages | 只有前兩項成功才發布。從環境輸出開啟正式網址，關閉舊頁籤後確認版本。 |

正式站只使用部署後產生的公開設定。Repo 內 `config.js` 保持 null，只有 localhost 等回環位址會啟用獨立模式。公開站如缺設定會關閉登入，避免誤用本機資料。

資料庫連線經比對主機、專案、帳號、連接埠及 TLS 選項後才傳入 psql 子行程。交易使用 advisory lock 和 `robbit_meta.applied`，記錄檔名與 SQL 摘要。已套用的 migration 只核對，新增檔依序執行。SQL 或管理者核對失敗時交易回滾。若 DB 已提交後 API 驗證或 Pages 發布才失敗，資料庫不會跟著回滾。修正設定後從 Actions → ROBBIT Enterprise → Run workflow → main 重跑。

## 升級後與資料保護

原 `public.robbit_backups` 快照資料保留。正式版改由指定管理者透過函式讀寫，舊版直讀快照的權限會收回。首次登入沒有自動覆蓋帳本。從「備份」選一份原快照或 JSON 還原。還原會建立還原前快照並撤銷全部客戶分享，無法透過還原重新啟用舊憑證。

正式帳本為單一管理者、單份 JSONB 與版本號。每次編輯提交前端驗證過的完整正式資料。資料庫鎖定帳本列，拒絕過期寫入。已授權客戶只有 `rb_statement` 可查，該函式依伺服器綁定的帳本、週期及客戶 ID 逐欄建立回應。客戶頁不接受由查詢者指定的客戶 ID。查閱碼及連結原文不存入資料表，伺服器保存查閱憑證的摘要。兩者必須分開傳送。資料庫不做真人身分核驗。查閱權杖如有外洩立即撤銷。

第一次上線請依 [操作手冊第 20 頁](UserManual.pdf#page=20) 使用虛構資料驗收。若需要更換指定管理者，不要刪除舊帳號或任意變更 UID。請先完整備份，另行規劃經授權的帳本與快照移轉。

## 故障處理

### V2.0.0 在安裝 Chromium 時停止

如果在 `Test and package → Set up isolated browser tests` 看見 `Playwright does not support chromium on ubuntu26.04-x64`，代表該次執行在測試環境安裝階段停止，尚未進入正式 Supabase 或 Pages 部署。

1. 先保留原本的 Git 目錄與四項部署設定。將 **V2.0.1** 完整解壓到別處，執行新版 `update.bat`。若預設路徑正確，按 Enter，再輸入 Y 並按 Enter。
2. 開啟 Actions → ROBBIT Enterprise，選擇**新提交**。在 Set up isolated browser tests 確認 `VERSION_ID="24.04"`、Python 3.12 與 Playwright 1.56.0，再確認三個工作全部通過。直接重跑舊提交仍會使用該次的舊工作流程。
3. 若這是首次上線，先前尚未套用的 SQL 會在第二個工作執行。若已有相同的 migration，則核對後略過。這次修正無須更換金鑰、手動執行 SQL 或為此重新還原帳本。

請使用整包更新。單獨修改 `pages.yml` 會讓 PDF 來源摘要及 `release.json` 的雜湊與程式不符。

### 其他狀況

| 畫面 | 處理 |
|---|---|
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
3. 在隔離的 PostgreSQL 測試環境依 TEST_REPORT.md 設定 PG 變數。安裝 Playwright 1.56.0、PyMuPDF、Chromium Headless Shell 與 Noto Sans CJK TC。執行下列命令。手冊產生器會走測試流程擷取新畫面，檢查排版及目錄，再嵌入來源摘要。請逐頁檢查 PDF，不得使用正式帳務。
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

# ROBBIT ENTERPRISE V3.0.0｜驗證結果

2027-01-01，在隔離環境以合成帳本驗證。使用 PostgreSQL 16 與 Chromium，模擬 Supabase 登入、郵件與 HTTP 閘道。未連線正式帳本、發送真實郵件、執行 Windows 批次檔或推送 GitHub Actions。

| 驗證範圍 | 通過項目 |
|---|---|
| 週期可見性 | 舊週期只對主管理者可見。新成員無舊週期，自建週期可編輯，主管理者可見。伺服器合併可見修改，保留未授權週期 |
| 授權與隔離 | 直接指派、核准、拒絕、撤銷、到期、重送、過期審核、禁止越權寫入、僅主管理者能存取整本快照 |
| 雙帳號操作 | 未登入開啟連結後登入送件、手動貼碼、拒絕後再申請、核准與重新整理、撤權與直接指派、共同管理者備份範圍 |
| 帳號及對帳 | 信箱驗證、停用、恢復、重設密碼、登入持久性、在線更新、客戶查帳與私密欄位隔離 |
| 升級 | V2.4.x、V2.7.1、V2.9.0 合成資料庫升級，帳本和快照內容相同。V2.9.0 只新增第五份遷移 |
| 營運回歸 | 分批交付、組合用量與歷史訂單修正、照片縮放、商品訂購量匯出、熱銷排行、收款與收支、本機離線 |
| 發行 | JavaScript 62 項、Python 18 項、手冊 24 頁、版本指紋與 ZIP 完整性 |

## 重現驗證

使用拋棄式本機 PostgreSQL，測試帳號需能建立及移除測試資料庫。先安裝工作流程指定的 Node.js、Python、Playwright 與 Chromium。資料庫連線參數依測試機調整，勿指向正式服務。

```bash
npm test
python3 scripts/release.py check
python3 -m unittest discover -s tests -p 'test_*.py'
export PGHOST=127.0.0.1 PGUSER=postgres PGPORT=5432 PGDATABASE=postgres
python3 tests/db_acceptance.py
python3 tests/browser_cloud.py
# 另開終端機，從根目錄啟動 python3 -m http.server 8080 --bind 127.0.0.1
python3 tests/browser_e2e.py
```

正式站更新後，請以不同瀏覽器分別登入主管理者與共同管理者，先檢查未授權時的清單，再完成一次指派與撤銷。實際寄信及平台設定仍以部署環境為準。

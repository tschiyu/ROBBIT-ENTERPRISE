# ROBBIT ENTERPRISE V2.0.1｜修正 GitHub Actions 安裝 Chromium 失敗

2026-12-17

## 修正內容

V2.0.0 的測試工作指定 `ubuntu-latest`。當 GitHub 分配 Ubuntu 26.04 時，Playwright 1.55.0 找不到對應的 Chromium 安裝設定，工作會在 `Set up isolated browser tests` 停止。

- 三個 GitHub Actions 工作均指定 `ubuntu-24.04`。需要 Python 的工作選用 3.12，避免沿用映像檔的預設 Python。
- 採用 Playwright 1.56.0 與 Chromium Headless Shell 141。保留 PostgreSQL、登入、客戶權限、訂單、收款及離線操作驗收。
- 新增工作流程相容性檢查，安裝步驟顯示作業系統、Python 與 Playwright 版本，方便追查失敗原因。
- 更新 App 版本、快取、`update.bat`、四份 Markdown、`UserManual.pdf` 及發行清單。手冊第 4 頁說明發布流程，第 19 頁新增此次錯誤的處理方式。

## 已經推送 V2.0.0 的使用者

1. 保留原 Repository，將 `ROBBIT_ENTERPRISE_V2.0.1.zip` 解壓至另一個資料夾。
2. 執行新資料夾內的 `update.bat`。預設路徑正確時按 Enter，再輸入 Y 並按 Enter。工具會提交並推送新版。
3. 在 GitHub → Actions → ROBBIT Enterprise 查看新提交。確認 Test and package、Prepare Pages and migrate、Deploy Pages 全部通過，再重新開啟網站核對 V2.0.1。

先前若只在安裝 Chromium 時失敗，該次作業尚未進入正式資料庫部署。無須回退 Git、重設 Supabase、手動執行 SQL 或重新匯入資料。重跑 V2.0.0 的舊工作不會套用本次修正。

## 資料與相容性

相較於 V2.0.0，本版未新增或改寫 migration，帳本格式、金額計算和客戶權限不變。首次由 V1.1.0 升級時，仍需依 DEPLOYMENT.md 完成初次設定並備份。尚未套用的 V2 資料庫變更會在測試通過後自動執行。

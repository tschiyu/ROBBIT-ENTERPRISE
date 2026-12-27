# ROBBIT ENTERPRISE V2.9.0｜測試報告

驗證日期：2026-12-27（台灣）。基礎版本 V2.8.1；使用獨立示範與合成測試資料，未接觸正式帳本。

| 項目 | 結果 |
|---|---|
| JavaScript 單元／介面／儲存模型測試 | 62 項通過（包含 V2.9.0 新增的四項測試） |
| Python 發行、遷移日誌、更新器與回歸測試 | 18 項通過 |
| 完整商品訂購量 | 任意交付及收款狀態、取消排除、零訂購商品、同產品多行彙總、商品更名、歷史組成快照及未交付量 |
| 自訂熱銷排行 | 預設 5、自訂 2／7／10、全部、邊界及非法輸入、依銷售額排序、裝置偏好、帳本不變 |
| 匯出按鈕 | 四頁皆可使用，封存週期也可匯出；輸出不受篩選限制 |
| DB migration | 比對原始 V2.8.1 ZIP 四份 SQL，保持完全相同 |
| PDF 與完整 ZIP | 22 頁手冊、版本指紋、release.json 雜湊、ZIP 解壓及完整性核對 |
| 真實 Chromium、PostgreSQL 驗收 | 本環境缺少可用 Chromium 及 PostgreSQL；未執行，保留 GitHub Actions 驗收門檻並新增本版瀏覽器流程測試 |

## 模擬驗證重點

- 30 組禮盒分批交付 4 + 16，直接訂購量 30、已交付 20、未交付 10，與未收／部分收／已收清的不同訂單一起統計。
- 單品直接訂購 6、組合用量 35 → 備貨需求 41；現行組成變動不會覆寫舊訂單快照。另一級距商品不因取消訂單增加需求。
- 原有 V2.8.1 遷移日誌判斷、Supabase 權限、客戶欄位白名單、在線狀態、照片縮放、庫存、組合、交付及財務回歸案例保留。
- 新增 Playwright 案例：示範週期前五、自訂前二、全部七項、重載保留，並在篩選無結果時下載全產品 CSV、核對七筆與零數量。於 GitHub Actions 真實 Chromium 執行。

## 重現指令

```bash
npm test
python3 scripts/release.py check
python3 -m unittest discover -s tests -p 'test_*.py'
# 具備隔離 PostgreSQL、Chromium 與本機 HTTP server 後：
python3 tests/db_acceptance.py
python3 tests/browser_cloud.py
python3 tests/browser_e2e.py
```

GitHub Actions 必須完成上述測試才發布 Pages。若未通過，不應略過驗收或強制部署。

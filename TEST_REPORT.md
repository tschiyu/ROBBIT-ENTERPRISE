# ROBBIT ENTERPRISE V2.8.0｜測試報告

驗證日期：2026-12-23（台灣）。基礎版本 V2.7.1，使用隔離測試資料，未接觸正式帳本。

| 驗證內容 | 結果 |
|---|---|
| JavaScript 單元、畫面及既有功能回歸 | 58 項 PASS。含分批交付 4、16、10，剩餘 26、10、0，收入、庫存與收款保持一致。 |
| 每個商品數量驗證 | PASS：同商品重複列合計、多品項獨立上限、超交、零數量、錯誤日期、重複批次、取消與修改限制。 |
| 歷史資料與更正 | PASS：無紀錄舊單不捏造日期、修改及移除批次重新計算、JSON 往返保留資料。 |
| 畫面模板 | PASS：交付狀態與進度、封存限制、客戶顯示及內部備註不呈現。 |
| PDF | 21 頁，當版書籤與可搜尋文字，新增第 20 頁圖解；舊功能採前版隔離示例。 |
| 發行與 Python 工具 | 17 項 PASS；包含同版手冊與校驗、ZIP、Pages 公開檔案、Git 更新和安全防護。 |

## GitHub Actions 待驗收

因目前工作環境沒有可用的 Chromium 實際執行檔及 PostgreSQL，未在本機執行真實瀏覽器與資料庫整合測試。已新增現有 CI 測試案例：本機訂單兩批取貨、移除並核對庫存；雲端登記交付、核對伺服器資料及客戶唯讀頁；PostgreSQL 舊版升級、隔離與白名單、既有帳本及快照保留。發行前 CI 必須通過才能自動套用正式資料庫遷移與部署。

## 重現指令

```sh
npm test
python3 scripts/release.py check
python3 -m unittest discover -s tests -p 'test_*.py' -v
```

測試資料庫與 Playwright 執行方式請見 DEPLOYMENT.md 及本版 GitHub Actions workflow。

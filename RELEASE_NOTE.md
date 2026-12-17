# ROBBIT ENTERPRISE V1.1.0

## Added
- 營運待辦：待收款、待出貨、待補成本、低庫存，點擊直接開啟對應篩選結果。
- 每日銷售圖（最近銷售日至多 14 天）、收款進度及近期訂單。
- 商品搜尋、排序、低庫存與缺成本篩選、單件價差呈現。
- 訂單收款/出貨/日期/文字組合篩選及篩選結果 CSV 匯出。
- 新增訂單可同時登記初次收款。
- 可建立、切換及單獨移除的示範週期；重複點擊不會新增第二個 DEMO。
- 多頁籤 revision 版本檢查、本機最後更新日期及原子化還原前快照。
- Windows 本機啟動 batch、獨立 Chromium Browser acceptance tests workflow。

## Changed
- 重新設計桌機與手機操作介面，更新品牌色、圖示、商品卡片、訂單及客戶行動版卡片、更多功能選單。
- 封存週期主要編輯入口隱藏；雲端備份排除示範資料。
- 服務工作者採版本一致快取；改善表單 inline 錯誤訊息。
- 維持 V1.0 使用的 schema 1、原 IndexedDB 名稱與 Supabase table。

## Fixed
- 過期 V1.1 頁籤不再默許直接覆寫新版資料。
- 加強訂單商品與客戶參照、費用及金額驗證；對非法 JSON 拒絕還原。

## Validation
- 21/21 Node 測試通過（模型、雲端 mock、渲染 smoke、IndexedDB double）。
- JS 及 Playwright Python 語法檢查通過。
- 真實瀏覽器／iOS／Android、Supabase、GitHub Pages 部署仍待實際驗收；此環境 Chromium 下載受阻。
- 完整流程見 README.md、DEPLOYMENT.md、TEST_REPORT.md。

## Upgrade
請先備份所有裝置的 V1.0 資料，關閉舊版，再覆蓋原 Git repo 檔案並 push；沿用相同 Pages 網址及 Supabase 專案。V1.1 不提供跨裝置自動合併。

# ROBBIT ENTERPRISE V2.4.1｜照片縮放修正

## 修正內容

- 修正圖片載入或版面尚未準備好時，大圖縮放函式提早返回，導致大圖縮放選擇遺失、顯示仍停在 100% 的問題。
- 載入中即保留最後選定的 100–400% 縮放值，並同步滑桿、百分比及放大／縮小按鈕；照片就緒即套用比例，首次以圖片中心定位。
- 新增可重現 V2.4.0 CI 失敗的延遲圖片尺寸回歸驗證：在照片未就緒時操作 End、＋／−及重設，解除限制後核對實際影像尺寸、捲動區域及縮放數值。不是僅延長 timeout 或取消斷言。
- 維持 V2.4.0 商品照片自動滿寬、固定 4:3 構圖、雙指縮放、拖曳、新照片最大邊長 1,200 px，以及既有運費、登入、管理者、客戶與整本保存功能。
- 兩份原始 migration 不變；既有照片、構圖欄位、歷史訂單與收款資料相容，無須手動操作 Supabase。
- 同步更新 30 頁 UserManual、README、部署文件及測試報告，更新 PWA 快取版本。

## 進版

1. 先由 App 保存整本備份。將完整 ZIP 解壓至 Repository 以外。
2. 執行 `update.bat`，確認原 Repository 路徑後輸入 Y。工具自動檢查、更新、提交、推送並觸發 GitHub Actions。
3. 確認新 commit 的 Test and package、Prepare Pages and migrate、Deploy Pages 全部成功。關閉舊 App 或分頁再重開，確認 V2.4.1。右上角「?」開啟同版手冊。

[使用說明](README.md) · [部署文件](DEPLOYMENT.md) · [測試報告](TEST_REPORT.md)

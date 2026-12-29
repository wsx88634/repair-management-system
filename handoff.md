# 交接檔 (handoff.md)

> 任何 Agent、任何電腦接手，**必須**先讀取本檔；收工時**必須**更新。本檔只留交接、精簡資訊，詳細脈絡寫 Obsidian（若有 L3）。

## ⏯️ 目前做到哪
- **12/25～12/28 密集升級全數上線（commits `c69159b`～`12282ef`）**：
  - **跨區調貨雙向庫存（`index.html`）**：進貨單支援選擇外部廠商或跟北／中／南區倉調貨（雙向自動增減庫存並留日誌），並已完成 `IN-20261217-439` 北區 9 項庫存扣減核對。
  - **工程師「📅 我的行程」＋「📊 週報表產出」（`engineer.html`）**：新增月曆格／週表雙視角（完修＋檢修報價雙軌留存、淺天藍／淺粉紫配色、報價日去重與可隨時改日）；內建「週報表產出」自動帶入行程與電子工單時間、支援選擇插入列與依日期＋時間自動排序，以 ExcelJS 1:1 匯出完整 4 張工作表（`工作週報表_日期`、32 欄橫向 `工作日誌` 列高 45、`車輛里程表` 列高 30、`重要工作事項暨市場情報`，全面標楷體第 1 列 14pt 粗體／其餘 12pt 非粗體、橙色較淺 80% `#FDE9D9` 底色）。
  - **工程師查庫存含標價＋拍照 UI 統一（`engineer.html`）**：查庫存整合 6 品牌 1,407 項未稅標價與價格冊備援搜尋；「詳情／拍照」對齊 `report.html` 統一虛線按鈕與正方形縮圖格線。
  - **客戶線上自助報修（`report.html`）＋動態設備 QR 碼管理（`index.html`、`gas/Code.gs`）**：上線公開免登入報修表單（含客戶名稱、統編、聯絡人、電話、客戶地址、序號自動帶機型、故障問題、備註、最多 5 張壓縮照片），並精準化 Rational 16 組 5 碼序號規則（`E61/E11/E21/E22` × `SJ`/`SH`/`SI`/`SG` → `ICP` / `SCC WE` / `SCC`）；主看板新增「🏷️ 設備報修 QR 碼管理」支援設備轉賣改客戶免重印貼紙。
  - **客戶群組叫修總覽配色與區間優化（`index.html`）**：區間預設改為「全部」（移至本月前），狀態徽章全色系區分（未執行／另約淺橘、已報價淺黃、未報價玫紅、同意報價藍、完修綠）。

## 🚦 目前狀態
- 所有前端檔案（`index.html`、`engineer.html`、`status.html`、`report.html`）與後端 `gas/Code.gs` 均通過 JS 語法與規則測試，並已推送至 GitHub (`master`) 與 Vercel 正式上線。
- **重要提醒**：`gas/Code.gs` 近期累積了多項後端更新（`設備主檔` 與 `publicSubmitRepair`／`lookupEquipmentModel`／`resolveEquipmentQr`、16 組 Rational 5 碼序號規則、`saveSupervisorStamp` 主管簽章雲端同步、LINE Bot 9 點範本與 `報修範本` 回覆、新料號自動排序），請確認已將最新 `gas/Code.gs` 貼上 Apps Script 並透過「管理部署作業 → 編輯 → 建立新版本 → 部署」發布，讓「線上自助報修」與「動態設備 QR 碼」正式接通雲端！

## ➡️ 下一步
1. 確認最新 [gas/Code.gs](file:///g:/我的雲端硬碟/2026%20Antigravity/叫修輔助管理系統/gas/Code.gs) 已完成 Apps Script 新版本部署，實測一筆 `report.html` 線上自助報修送出與主看板「設備報修 QR 碼管理」建檔。
2. 實測工程師端以 Google Chrome 開啟 `engineer.html` 測試週報表 4 張 Excel 匯出與 Android 相片牆選圖體驗（若需加回「📷 立即拍照」直開相機鈕可隨時補上）。
3. 確認「線上自助報修」是否需將「客戶地址」改為必填 `*`，以及未來決定推播負責人後啟用自助報修 LINE 通知。

## ⚠️ 注意事項
- **收工免確認約定**：使用者已明確授權收工時「L2 GitHub 同步」無需再停下詢問確認，直接 commit + push 即可。
- **Android 相片牆選圖差異**：`<input type="file" accept="image/*" multiple>` 在 Google Chrome 會直接開啟 Android 系統「Google 相簿相片牆」，但在三星內建瀏覽器（Samsung Internet）或舊三星 PWA 捷徑會跳「選擇一項操作（相機／我的檔案／Files）」，需用 Chrome 開啟或重設 Chrome 桌面捷徑。
- **所有編輯彈窗防誤觸規範**：新增編輯／輸入型 Modal 一律不加 `@click.self` 關閉，需透過 `✕` 或「取消」關閉。
- **Windows 中文輸入法防切英打規範**：與中文字段連續 `Tab` 填寫的數字欄位一律使用 `type="text" inputmode="numeric"` 搭配全形轉半形。

## 🕐 最後更新
- 更新時間：2026-12-29 08:41 (收工)
- 更新者：阿噗 @ DESKTOP-U8HAOU6
- Git push：✅ 已推 (`master`)

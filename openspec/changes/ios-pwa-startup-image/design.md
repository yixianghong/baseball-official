# Design

## Context

動機見 proposal.md 的 Why，要求見 `specs/pwa-launch-screen/spec.md`。這裡只記
影響做法的現況：

- `public/icon-512.png` 是 512×512 的 RGB PNG，字標 `MERCS` 印在接近 `#071221`
  的墨藍底上，字標大約 237×92 像素（x 138–375、y 213–305）。沒有更高解析度的字標原檔
  （`favicon.svg` 是另外設計的縮寫標記；後台上傳的隊徽在 Storage 上，屬於執行期資料）。
- 專案沒有任何影像處理套件。`scripts/screenshots.mjs` 已經用 Node 內建的
  `WebSocket` 直接講 Chrome DevTools Protocol（CDP）來截圖，刻意不引入 Puppeteer。
- `nuxt.config.ts` 的 `app.head.link` 放 iOS 圖示，`nitro.routeRules` 用 `ICON_CACHE`
  給 PWA 圖示快取標頭。
- `tests/e2e/bff.test.ts` 的 PWA 那一組已經檢查 manifest、圖示存在、首頁有連上 iOS 圖示。
- App Hosting 的建置環境沒有 Chrome。

## Goals / Non-Goals

**Goals:**

- 機型清單**只寫一次**：產圖腳本、`<head>` 宣告與測試讀同一份資料
- 產出的圖可以重現：換隊徽時重跑一支指令就好
- 不新增 npm 依賴

**Non-Goals:**

- 建置時自動產圖（圖檔直接進版控）
- 依深淺色模式切換啟動圖（`theme-color` 本來就固定墨藍）

## Decisions

### D1：機型清單放在 `shared/constants/startup-images.json`

一筆是 `{ width, height, ratio }`（CSS 寬高 + 像素比），檔名與 media query 都由這三個數字推導：
`/startup/apple-splash-{width*ratio}x{height*ratio}.png`、
`(device-width: Wpx) and (device-height: Hpx) and (-webkit-device-pixel-ratio: R) and (orientation: portrait)`。

推導函式放在 `shared/constants/startup-images.ts`（匯入 JSON、輸出 link 物件陣列），
由 `nuxt.config.ts` 匯入。產圖腳本直接讀同一份 JSON。

- **為什麼是 JSON**：產圖腳本是 `.mjs`，直接 import `.ts` 要靠 Node 的型別剝除旗標；
  `nuxt.config.ts`（jiti）與 Node 都能直接讀 JSON，不必多一個執行條件。
- **替代方案**：清單寫在 `nuxt.config.ts`、腳本另抄一份。不採用，因為兩份清單遲早對不上，
  而對不上的症狀只是某一台 iPhone 安靜地退回純色畫面。

### D2：用 CDP 截圖產圖，不用 Chrome 命令列截圖，也不用影像套件

腳本用本機的 Chrome 打開一份內嵌的 HTML（底色 + 置中的 `icon-512.png`），
透過 `Emulation.setDeviceMetricsOverride` 設定 CSS 寬高與 `deviceScaleFactor`，
再 `Page.captureScreenshot`。

- ⚠️ **實測過 Chrome 命令列截圖不能用**：`--headless=new --screenshot
--window-size=390,844 --force-device-scale-factor=3` 產出的圖尺寸對了（1170×2532），
  但無頭視窗有最小寬度（約 500px），版面是用那個寬度排的，截圖再從左邊裁下 390px ——
  **字標明顯偏右**。尺寸對但內容錯，這是最難發現的那一種。
- **替代方案：`sharp` 之類的影像套件**。不採用：多一個帶原生二進位檔的 devDependency，
  而 CDP 這條路專案裡已經走通了。
- **共用 CDP 程式碼**：把 `screenshots.mjs` 裡的 `findChrome()`、啟動 Chrome、
  `waitForCdp()`、`connectCdp()` 抽到 `scripts/lib/chrome.mjs`，兩支腳本共用。
  `screenshots.mjs` 的行為不變。

### D3：字標在所有機型上用同一個 CSS 尺寸（`icon-512.png` 顯示為 200×200 CSS px）

- 換算下來，@3x 機型上 512px 的原圖被放大成 600px（1.17 倍，幾乎看不出糊），
  @2x 機型上則是縮小成 400px。字標的視覺寬度約 93pt，和原生 App 啟動畫面上的圖示差不多大。
- **替代方案：每台都用 512 實體像素（不放大）**。@3x 上字標只剩約 79pt，
  @2x 上則是約 118pt，同一支 App 在不同手機上字標大小差了一半。不採用。
- 若日後拿到更高解析度的字標原檔，只要換掉來源圖、重跑腳本就好，清單和宣告都不用動。

### D4：用整張 `icon-512.png`，不另外去背

`icon-512.png` 本身帶墨藍底。只要它的底色剛好是 `#071221`，貼在同色背景上就看不出邊界，
不必去背。這一點要在實作時取樣確認（見 Risks）。

### D5：圖檔進版控，放在 `public/startup/`

建置環境沒有 Chrome，而這些圖只有在隊徽或機型清單改變時才需要重產。
`nitro.routeRules` 用萬用字元 `'/startup/**'` 套用 `ICON_CACHE`，不必一張一張列。

### D6：用測試守住「清單、宣告、檔案」三者一致

- **unit**：每一筆 `(width, height, ratio)` 不重複；推導出的檔名不重複；
  每個檔案都存在於 `public/startup/`，而且從 PNG 標頭讀出的像素尺寸等於 CSS 尺寸乘以像素比
  （IHDR 在固定位移上，不需要影像套件）；414×896 的兩筆推導出不同的 media query。
- **e2e**：首頁的 HTML 含有每一條 `apple-touch-startup-image`；
  任挑一張圖請求，回 200、`image/png`、帶 `ICON_CACHE`、沒有 `Set-Cookie`。

「iOS 真的會顯示它」只能實機驗證（見 Migration Plan）。

## Risks / Trade-offs

- [`icon-512.png` 的底色不是精確的 `#071221`] → 啟動圖上會看到一塊比較亮或比較暗的方框。
  實作時先取樣角落像素；不一致的話，產圖時改用那個實際的底色鋪滿整張畫面
  （spec 要求的是和頁面一致的 `#071221`，所以差太多時要回頭處理圖示本身）。
- [新機型的螢幕規格不在清單上] → 安靜地退回純色畫面，不會出錯。
  補法是在 JSON 加一筆、重跑腳本。2026 年秋季新機的規格目前沒有可靠資料。
- [已經加到主畫面的捷徑可能不會抓新圖] → 需要實機確認。
  若要重新加入，上線時在群組通知隊員。
- [啟動圖可能撐不滿整個冷啟動] → 若中間仍會閃黑，問題就要回到縮短冷啟動
  （proposal 排除的 CDN 預熱），不在這個變更裡處理。
- [每一頁的 HTML 多出約 11 條 `<link>`，約 2～3 KB] → 可以接受。
  非 iOS 瀏覽器不會下載這些圖。

## Migration Plan

1. 部署後，先**不刪捷徑**，直接從既有的主畫面捷徑開啟，看看是否出現新圖。
2. 不行的話，移除後重新加入主畫面，再試一次。結果決定要不要通知隊員重加。
3. 等 CDN 過期（超過約 11 分鐘沒人開），從主畫面冷啟動，觀察那約 3 秒裡
   是否一直顯示啟動圖。
4. 至少要在一台 @2x（SE 或 11）和一台 @3x 的機型上確認字標置中、沒有被拉伸。

**Rollback**：把 `head.link` 那幾條宣告拿掉就會恢復原狀。圖檔留著也沒有影響。

## Open Questions

- 2026 年秋季新機型的螢幕規格：等隊上有人換機時，用實機量 `screen.width`、
  `screen.height`、`devicePixelRatio`，在清單補一筆即可，不影響這次的做法。

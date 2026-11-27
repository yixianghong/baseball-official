# Tasks

## 1. 機型清單與推導（D1）

- [x] 1.1 新增 `shared/constants/startup-images.json`，填入 spec 列出的 11 筆 `{ width, height, ratio }`；驗證：筆數為 11，而且和 spec 的清單逐筆相符
- [x] 1.2 新增 `shared/constants/startup-images.ts`，由清單推導檔名（`/startup/apple-splash-{W}x{H}.png`，W、H 為實體像素）與完整的 media query（含 `orientation: portrait`），並輸出 `apple-touch-startup-image` 的 link 物件陣列；驗證：`pnpm typecheck` 通過
- [x] 1.3 新增 `tests/unit/startup-images.test.ts`，涵蓋三件事：`(width, height, ratio)` 與檔名皆不重複；實體像素等於 CSS 尺寸乘以像素比；414×896 的 @2 與 @3 推導出不同的 media query 與檔名；驗證：`pnpm vitest run --project unit tests/unit/startup-images.test.ts` 通過

## 2. 產圖腳本（D2、D3、D4）

- [x] 2.1 把 `findChrome()`、啟動 Chrome、`waitForCdp()`、`connectCdp()` 從 `scripts/screenshots.mjs` 抽到 `scripts/lib/chrome.mjs`，`screenshots.mjs` 改為匯入；驗證：`pnpm screenshots home` 照常產出截圖，和抽出前相同
- [x] 2.2 取樣 `public/icon-512.png` 角落的像素，確認底色是否為 `#071221`；驗證：在腳本的註解寫下取樣結果。若不一致，先停下來回報（見 design 的 Risks），不要自行改色
- [x] 2.3 新增 `scripts/startup-images.mjs`：讀 JSON 清單，用 CDP 的 `Emulation.setDeviceMetricsOverride`（CSS 寬高 + `deviceScaleFactor`）截取「`#071221` 底 + 置中的 200×200 CSS px `icon-512.png`」，輸出到 `public/startup/`；截完要從 PNG 標頭比對尺寸，不符就拋錯。在 `package.json` 加上 `"startup-images"` 指令；驗證：`pnpm startup-images` 產出 11 張圖，腳本沒有報錯
- [x] 2.4 檢查產出的圖：至少打開 375×667@2 與 440×956@3 兩張，確認字標水平垂直都置中、大小一致、頂端沒有內容、沒有看得出的方框；驗證：在回報中附上這兩張圖的檢查結果
- [x] 2.5 在 `tests/unit/startup-images.test.ts` 補上：清單裡的每一張圖都存在於 `public/startup/`，而且 PNG IHDR 讀出的寬高正確；驗證：unit 測試通過

## 3. 宣告與快取（D5）

- [x] 3.1 在 `nuxt.config.ts` 的 `app.head.link` 展開 1.2 的 link 陣列，並附上註解說明為什麼要精確比對像素比、清單要去哪裡改；驗證：`pnpm build && pnpm start` 後，首頁 HTML 裡有 11 條 `apple-touch-startup-image`
- [x] 3.2 在 `nitro.routeRules` 加上 `'/startup/**': { headers: { 'cache-control': ICON_CACHE } }`；驗證：在本機正式建置下，請求任一張圖會帶上 `ICON_CACHE`
- [x] 3.3 在 `tests/e2e/bff.test.ts` 的 PWA 那一組新增兩項：首頁 HTML 含有每一條宣告；任挑一張圖請求，回 200、`image/png`、帶 `ICON_CACHE`、沒有 `Set-Cookie`；驗證：`pnpm test:e2e` 通過

## 4. 文件

- [x] 4.1 在 CLAUDE.md 的「PWA 與推播」一節補一段，涵蓋以下內容：黑畫面的成因（HTML 抵達之前，頁面內的 splash 來不及出現）、清單在哪裡、怎麼重產（`pnpm startup-images`）、新機型要補一筆；以及為什麼不用 Chrome 命令列截圖（無頭視窗有最小寬度，字標會偏右）、414×896 必須靠像素比區分；驗證：`pnpm format:check` 通過

## 5. 整合檢查

- [x] 5.1 跑一次 `pnpm lint`、`pnpm typecheck`、`pnpm test`；驗證：全部通過

## Workflow follow-up

- 部署後依 design.md 的 Migration Plan 做實機驗證，依序確認：
  - 既有的捷徑能不能直接顯示新圖，還是要重新加入
  - 冷啟動那約 3 秒裡，啟動圖是否一直撐著
  - 一台 @2x 和一台 @3x 的機型上，字標是否置中
- 若需要重新加入主畫面，在群組通知隊員。
- 驗證完成後再 archive 這個 change。

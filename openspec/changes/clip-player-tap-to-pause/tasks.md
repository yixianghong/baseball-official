# Tasks

## 1. 單點判斷（design D2）

- [x] 1.1 在 `app/utils/clip-zoom.ts` 移除 `isDoubleTap` 與 `DOUBLE_TAP_MS`／`DOUBLE_TAP_DISTANCE`，新增 `TAP_MAX_MOVE`（10px）、`TAP_MAX_MS`（300ms）與判斷整段觸碰是否為單點的純函式（輸入：最多同時幾根手指、起點、終點、開始與結束時間、是否被 cancel）；驗證方式：`tests/unit/clip-zoom.test.ts` 的 `isDoubleTap` 那組換成單點的測試 —— 短按算、移動 30px 不算、按 500ms 不算、最多兩根手指不算、cancel 不算 —— `pnpm vitest run --project unit tests/unit/clip-zoom.test.ts` 通過

## 2. 播放器接上單點（design D1、D3、D4）

- [x] 2.1 `GameClipZoom.vue` 移除點兩下的邏輯，在手勢層記錄整段觸碰（第一根手指按下到最後一根離開、期間最多幾根手指），放開時用 1.1 的函式判斷，是單點且 `status === 'ready'` 才呼叫 `togglePlay()`；驗證方式：`tests/nuxt/clip-zoom.test.ts` 新增測試涵蓋 spec「單點切換播放／暫停」的六個 scenario（播放中點一下呼叫 `pauseVideo`、暫停中呼叫 `playVideo`、拖曳放開／兩指放開／按太久／未就緒都不呼叫），`pnpm vitest run --project nuxt tests/nuxt/clip-zoom.test.ts` 通過
- [x] 2.2 畫面中央的 ▶／❚❚ 圖示：依送出的指令顯示切換後的狀態、約 0.5 秒淡出、`pointer-events: none`、在變形容器外；驗證方式：nuxt 測試確認單點後出現對應圖示、且不在 `zoom-layout` 裡
- [x] 2.3 底部提示改成「點一下暫停・兩指放大・單指拖曳」；驗證方式：nuxt 測試或畫面上不再出現「點兩下」

## 3. 文件

- [x] 3.1 更新 `CLAUDE.md` 球賽錄影一節的播放器說明：單點切換播放、判斷條件與門檻、為什麼拿掉點兩下（延遲或閃出 YouTube 覆蓋畫面）、「最多幾根手指」要記在整段觸碰上；驗證方式：該段內容和實作一致

## 4. 整合驗證

- [x] 4.1 `pnpm lint`、`pnpm typecheck`、`pnpm test` 全部通過；驗證方式：三個指令都沒有錯誤
- [x] 4.2 iPhone 實機（`pnpm dev --host` 從區網連線）：點一下暫停／繼續且中央有圖示、放大後拖曳放開不會暫停、兩指縮放放開不會暫停、捏到底回到原大小；驗證方式：每一項都符合 spec

## Workflow follow-up

- 使用者自行 commit 與 push。
- 審查通過後用 `/opsx:archive` 歸檔，`game-clip-zoom` 的正式 spec 會套用這次的 MODIFIED 與 ADDED。

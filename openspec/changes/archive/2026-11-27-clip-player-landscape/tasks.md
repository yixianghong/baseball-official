# Tasks

## 1. 自動隱藏的判斷（design D3）

- [x] 1.1 在 `app/utils/clip-zoom.ts` 新增 `CONTROLS_HIDE_MS`（3000）與純函式 `controlsVisible({ overlay, ready, playing, interacting, recentlyActive })`，依 design D3 的條件回傳介面是否顯示；驗證方式：`tests/unit/clip-zoom.test.ts` 新增測試 —— 直向一律顯示、未就緒或失敗一律顯示、暫停一律顯示、手勢或拖進度中顯示、橫向播放中且超過 3 秒沒操作才隱藏 —— `pnpm vitest run --project unit tests/unit/clip-zoom.test.ts` 通過

## 2. 橫向疊加版面（design D1、D2）

- [x] 2.1 `GameClipZoom.vue` 用 `useMediaQuery('(orientation: landscape) and (max-height: 500px)')` 取得 `overlay`；疊加時標題列與控制列改為絕對定位並帶上下漸層、影片容器吃滿覆蓋層、提示文字不渲染，非疊加時版面完全不變；驗證方式：`tests/nuxt/clip-zoom.test.ts` 在 mock 成橫向時確認提示文字不存在、標題列與控制列帶疊加的樣式，mock 成直向時與現在相同
- [x] 2.2 確認影片框在疊加版面下仍是 `min(100cqw, 100cqh × 16/9)`、不裁切，safe area 內距維持；驗證方式：在桌機 Chrome 用裝置模擬（例如 iPhone 14 Pro 橫向 852×393）量影片框高度等於可用高度

## 3. 自動隱藏（design D3）

- [x] 3.1 接上 1.1：每次 `pointerdown`（手勢層與控制列）與進度條 `input` 重設 3 秒計時器，手指還在畫面上或拖進度中不隱藏；隱藏時淡出並加 `inert`；驗證方式：nuxt 測試（fake timers）涵蓋 spec「手機橫向播放中自動隱藏介面」的六個 scenario
- [x] 3.2 確認單點流程不必改：橫向播放中介面隱藏時點一下 → `pauseVideo` 被呼叫、介面重新出現；驗證方式：nuxt 測試涵蓋「點一下叫回介面」

## 4. 文件

- [x] 4.1 更新 `CLAUDE.md` 球賽錄影一節的播放器說明：手機橫向的判斷條件與為什麼要加高度上限（桌機永遠是橫向）、疊加版面、自動隱藏的條件、`inert` 而不只是 `pointer-events: none`；驗證方式：該段內容和實作一致

## 5. 整合驗證

- [x] 5.1 `pnpm lint`、`pnpm typecheck`、`pnpm test` 全部通過；驗證方式：三個指令都沒有錯誤
- [x] 5.2 iPhone 實機（`pnpm dev --host` 從區網連線）：橫向時影片吃滿高度、介面疊在影片上、播放 3 秒後介面淡出、點一下暫停並叫回介面、轉回直向恢復原版面；驗證方式：每一項都符合 spec

## Workflow follow-up

- 使用者自行 commit 與 push。
- 審查通過後用 `/opsx:archive` 歸檔。和 `clip-player-tap-to-pause` 改的是 `game-clip-zoom` 的不同需求，歸檔順序不影響結果。

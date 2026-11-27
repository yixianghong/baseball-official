# Tasks

⚠️ **第 1 組是閘門。** 1.4 的結論是「不通過」時，第 2 組之後全部不做，
在 design.md 記下結論後以「不做」收尾。

## 1. 畫質實驗（design D1）

- [x] 1.1 在 scratchpad 寫一張獨立的測試頁，載入 IFrame API，用正式站上一支公開的 highlight 跑 design D1 的 A～D 四組，每組播放 10 秒後在頁面上顯示 `getPlaybackQuality()`；驗證方式：桌機 Chrome 開啟後四組都顯示出畫質值
- [x] 1.2 在測試頁的 C 組加上最簡單的兩指縮放與拖曳（透明 `div` 手勢層 + `transform`）；驗證方式：iPhone 上兩指縮放與拖曳都有反應
- [x] 1.3 在 iPhone 主畫面 PWA、Android Chrome、桌機各跑一次四組，記錄畫質（並以「詳細統計資料」人工核對）與 C 組拖曳是否流暢；驗證方式：三台裝置 × 四組的結果表填滿
- [x] 1.4 把結果表與結論（通過／不通過、倍率上限）寫進 design.md 新增的「實驗結果」一節，並回答 Open Questions 的倍率上限；驗證方式：design.md 有該節且結論對照 D1 的通過條件

## 2. 縮放計算（design D3）

- [x] 2.1 在 `app/utils/` 寫縮放的純函式：倍率夾限（原始大小～上限）、以兩指中點為中心的縮放換算、拖曳範圍夾限（不露出影片外）、點兩下復原；驗證方式：`pnpm vitest run --project unit` 的新測試涵蓋 spec「兩指縮放與拖曳」的四個 scenario 並通過

## 3. IFrame API 載入與時間接續（design D4、D5）

- [x] 3.1 寫一個只在呼叫時才插入 `https://www.youtube.com/iframe_api` 的載入器，有逾時與失敗處理，播放器帶 `host: 'https://www.youtube-nocookie.com'`；驗證方式：nuxt 測試確認未呼叫前沒有插入腳本、載入失敗時回傳錯誤
- [x] 3.2 CSP 的 `script-src` 加 `https://www.youtube.com`（`server/middleware/10.security-headers.ts`）；驗證方式：更新 `tests/e2e/bff.test.ts` 的標頭斷言後 `pnpm test:e2e` 通過
- [x] 3.3 ~~`clipEmbedUrl()` 加 `enablejsapi=1`~~（design D7 取消了接續播放）：把 `enablejsapi=1` 與 `takeCurrentTime()` 拿掉，`clipEmbedUrl()` 恢復原狀；驗證方式：`tests/unit/game-logic.test.ts` 的 `clipEmbedUrl` 那組回到原本的斷言並通過，`takeCurrentTime` 的測試一併移除

## 4. 放大模式覆蓋層（design D2、D3、D6）

- [x] 4.1 新增放大模式元件：`fixed inset-0` 覆蓋層、safe-area 內距、1920×1080 的 iframe 加 `transform`、手勢層接第 2 組的純函式；驗證方式：nuxt 測試確認手勢層是 HTML 元素且帶 `touch-action: none`、iframe 版面為 1920×1080
- [x] 4.2 自己的控制列（播放／暫停、可拖動的進度條、目前時間／總長、關閉），放在變形容器外面，透過 IFrame API 控制；驗證方式：nuxt 測試涵蓋 spec「放大模式的播放控制」的三個 scenario
- [x] 4.3 進入時 `history.pushState`、`popstate` 時關閉，關閉時銷毀播放器並回到原本的捲動位置；驗證方式：nuxt 測試涵蓋 spec「離開放大模式」的兩個 scenario
- [x] 4.4 播放器載入失敗時顯示訊息並可關閉；驗證方式：nuxt 測試涵蓋 spec「播放器載入失敗」的 scenario

## 5. 接上比賽頁（spec「點縮圖直接以全畫面播放器播放」「沒有播放就不載入播放器」）

- [x] 5.1 `GameClips.vue` 點縮圖直接開啟全畫面播放器（從頭播），拿掉內嵌的 YouTube iframe 與「播放中展開整列」的版面，播放器元件用動態載入；驗證方式：nuxt 測試確認點縮圖後出現播放器、頁面上沒有內嵌 iframe、點之前沒有載入任何播放器
- [x] 5.2 更新 CLAUDE.md「球賽錄影」一節：前台只有縮圖 + 全畫面播放器（D7）、大版面縮小顯示、自己的控制列、政策風險擴大到全部前台播放；同時修正「前台預設只載縮圖，點了才換成 iframe」與 `clipEmbedUrl` 那幾段，標明它現在只剩後台在用；驗證方式：該節內容和實作一致

## 6. 整合驗證

- [x] 6.1 用 iPhone 實機走一遍（正式版建置寫死了 `upgrade-insecure-requests`，區網 http 連不了，改用 `pnpm dev --host`）：點縮圖 → 全畫面播放 → 縮放到兩倍 → 拖曳 → 拖進度條 → 返回鍵關閉；驗證方式：每一步符合 spec，且放大兩倍時畫質穩定後至少 720p
- [x] 6.2 `pnpm lint`、`pnpm typecheck`、`pnpm test` 全部通過；驗證方式：三個指令都沒有錯誤

## Workflow follow-up

- 使用者自行 commit 與 push。
- 審查通過後用 `/opsx:archive` 歸檔這個 change。

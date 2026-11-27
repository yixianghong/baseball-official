# Proposal

## Why

球員反應單場比賽頁的影片沒辦法兩指放大。片段是管理者剪好的每局 highlight、放在
YouTube 上，畫面是超廣角或 Insta360 拍的全場，球員在畫面裡很小 —— 想看自己的揮棒、
跑壘，就得放大畫面的某一塊。但 YouTube iframe 是跨網域的，頁面碰不到裡面的影像，
現在完全做不到。

決定**留在純 YouTube**（不另存原檔到 Cloud Storage）。這個前提下唯一可行的做法是
放大 iframe 本身，而它成立與否取決於一件還沒驗證的事：**放大之後 YouTube 會不會送
夠高的畫質。** 所以這個 change 分兩段，第二段要等第一段通過才做。

## What Changes

**階段一：實驗（決定要不要做階段二）**

- 用一張測試頁驗證：iframe 的版面設成 1920×1080、再用 `transform: scale()` 縮到
  螢幕大小時，YouTube 是否照版面尺寸送 1080p；放大時縮得比較少，畫質是否維持
- 同時量現況（iframe 約 390×219）在 iPhone 3 倍像素密度下拿到幾 p —— 現況可能
  已經是 1080p，那樣的話畫質本身就不是問題
- 裝置：**iPhone 主畫面 PWA**（主要觀眾）、Android Chrome、桌機
- 畫質用 IFrame API 的 `getPlaybackQuality()` 讀，並以長按選單的「詳細統計資料」
  人工核對
- 順便確認：放大後的 iframe 在 iPhone 上拖動是否流暢、疊在上面的手勢層是否收得到
  兩指縮放
- **通過條件**：iPhone PWA 放大兩倍時穩定拿到 `hd1080`（至少 `hd720`），且拖曳不卡
- **不通過**：結論記錄下來，階段二不做（480p 放大兩倍看不清楚，做了沒有意義）

**階段二：全畫面可放大的播放器（實驗通過後才做）**

- **點縮圖直接開啟全畫面播放器**，比賽頁上不再內嵌 YouTube 原生播放器
  （2026-11-27 變更：原本是「先內嵌播放、再按『放大看』」兩段，使用者希望只有一條路，見 design D7）
- 播放器是頁面內的全螢幕覆蓋層（iPhone 不支援 `<video>` 以外元素的 Fullscreen API，所以不是真的全螢幕）
- 支援兩指縮放、拖曳、點兩下復原
- 用自己的控制列（播放／暫停、進度條、關閉），透過 YouTube IFrame API 控制 ——
  手勢層會蓋住 YouTube 本身的按鈕
- IFrame API 的腳本與播放器元件都在第一次點縮圖時才載入

## Capabilities

### New Capabilities

- `game-clip-zoom`: 前台比賽影片片段的全畫面播放器 —— 從縮圖進入、縮放與拖曳手勢、
  播放控制、關閉與返回鍵

### Modified Capabilities

（無 —— 專案目前沒有既有的 spec）

## Impact

- **前台元件**：`app/components/game/GameClips.vue`（縮圖改為開啟播放器、拿掉內嵌播放器），新增全畫面播放器元件
  與手勢處理（手勢層必須是 HTML 元素，見 CLAUDE.md「Chrome 不理會 SVG 子元素上的
  `touch-action`」）
- **CSP**（`server/middleware/10.security-headers.ts`）：`script-src` 加
  `https://www.youtube.com`（IFrame API）；播放器帶 `host: youtube-nocookie.com`，
  `frame-src` 不用改。`tests/e2e/bff.test.ts` 的標頭測試要跟著更新
- **相依套件**：不新增。不用 Plyr／Vidstack —— 它們底層一樣是 YouTube iframe，
  解決不了放大，只多了一份要維護的東西
- **政策風險**：YouTube 開發者政策禁止修改或遮蔽播放器。自己的控制列在灰色地帶，
  而 D7 之後所有前台播放都走它（後台的逐局紀錄仍是原生內嵌播放器）
- **不在範圍內**：另存原檔到 Cloud Storage、剪輯／下載片段、打席時間戳
  （這些都要拿到原檔，和「留在純 YouTube」的決定衝突）

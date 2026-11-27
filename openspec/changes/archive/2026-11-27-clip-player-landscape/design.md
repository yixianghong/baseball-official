# Design

## Context

動機見 proposal.md。現況（`app/components/game/GameClipZoom.vue`）：

- 覆蓋層是直向的 flex 欄：標題列 → 影片容器（`flex-1` + `container-type: size`）→ 控制列 → 提示文字。
- 影片框寬度是 `min(100cqw, 100cqh × 16/9)`。直向時寬度先到上限；橫向時高度先到上限，
  而高度已經被標題列、控制列、提示與 safe area 扣掉一大截。
- 單點已經是「播放／暫停」（`clip-player-tap-to-pause`），`playing` 來自 YouTube 的 `onStateChange`。
- 專案已經裝了 `@vueuse/nuxt`，`useMediaQuery` 可以自動匯入。

## Goals / Non-Goals

**Goals:**

- 手機橫向時影片高度 = 可用螢幕高度
- 自動隱藏只依既有的「單點＝播放／暫停」就能叫回介面，不新增手勢

**Non-Goals:**

- 預設裁切成滿寬（左右黑邊由使用者自己兩指放大處理）
- 鎖定螢幕方向（`screen.orientation.lock()` 要先進 Fullscreen API，iPhone 不支援；CLAUDE.md 已記錄）
- 桌機的滑鼠移動叫回介面（桌機不會進入疊加版面）

## Decisions

### D1. 「手機橫向」= `(orientation: landscape) and (max-height: 500px)`

不能只用 `orientation: landscape`：**桌機視窗幾乎永遠是橫向**，只看方向的話桌機也會進入疊加 + 自動隱藏，
而桌機用滑鼠，沒有「點一下叫回介面」以外的線索（CLAUDE.md 記過錄影頁踩的同一個坑：`landscape:` 把桌機也算進去）。
加上高度上限，只有「真的排不下」的視窗才切換。500px 涵蓋所有手機橫向（iPhone Pro Max 橫向約 430px 高），
又低於一般桌機與平板橫向的高度。

用 `useMediaQuery()` 在 JS 裡取得布林值，而不是只用 CSS：自動隱藏的計時本來就要在 JS 裡知道現在是不是疊加版面。
SSR 時它是 `false`，但這個元件只在使用者點縮圖之後才掛載，沒有 hydration 不一致的問題。

- **替代方案**：純 CSS 的 custom variant。版面做得到，但自動隱藏還是要 JS 判斷一次，兩邊各寫一份條件遲早對不上。

### D2. 疊加版面：介面改成絕對定位，影片容器吃滿整個覆蓋層

疊加模式下標題列與控制列改為 `absolute`（上、下），各自帶一層由黑到透明的漸層；影片容器變成覆蓋層內唯一的
流內元素，`min(100cqw, 100cqh × 16/9)` 就會讓影片高度到滿。提示文字不渲染。

safe area：覆蓋層本身的 `env(safe-area-inset-*)` 內距維持（橫向時瀏海在側邊，影片不被瀏海切到；
底部留給 home indicator），疊加的介面放在同一個內距之內。

### D3. 自動隱藏的狀態

```
controlsVisible =
  !overlay（直向／桌機）
  || status !== 'ready'
  || !playing
  || 最近 3 秒內有操作
```

- 「操作」= 任何 `pointerdown`（手勢層或控制列上）與進度條的 `input`。每次操作重新計時 3 秒（`useTimeoutFn` 之類的單一計時器，重設而不是疊加）。
- **手勢進行中不隱藏**：手指還在畫面上（`pointers.size > 0`）時不讓它淡出，放開才開始計時 ——
  縮放到一半介面消失，看起來像畫面跳了一下。
- 拖進度條期間（既有的 `seeking`）同理。
- 隱藏時用 `opacity` 淡出，並加 `inert` —— `pointer-events: none` 擋得住觸控，擋不住鍵盤 Tab 聚焦到看不見的按鈕。
- 單點的流程不必改：播放中點一下 → 暫停 → `!playing` 讓介面出現。

- **替代方案**：點一下只叫回介面、不暫停（YouTube App 的做法）。這會讓單點在不同狀態下有兩種意思，
  而且推翻上一個 change 剛定的「單點＝播放／暫停」。

### D4. 中央的單點回饋圖示與狀態訊息不受影響

回饋圖示與載入中／失敗訊息都在影片框裡，與疊加的介面無關；載入失敗時 `status !== 'ready'` 讓介面一直顯示，
關閉按鈕永遠找得到。

## Risks / Trade-offs

- [500px 的門檻是推估] → 涵蓋目前所有手機橫向；平板橫向（約 744px 以上高）不會進入疊加版面，這是刻意的，平板高度夠排下介面。
- [影片暫停時介面一直蓋在影片上下緣] → 暫停時本來就沒在看，而 YouTube 的暫停覆蓋畫面也會出現；接受。
- [3 秒是經驗值] → 常數，實機驗證時可調。

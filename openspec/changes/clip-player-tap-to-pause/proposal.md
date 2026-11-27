# Proposal

## Why

前台的全畫面影片播放器（`game-clip-zoom`）要暫停只能去按底部控制列的按鈕。手機上看影片的習慣是**點一下畫面就暫停**，
而這個播放器的畫面上蓋著一層手勢層，點了沒有任何反應，看起來就像沒在接收觸控。

## What Changes

- 單點播放器畫面就切換播放／暫停，手指放開時立刻反應，並在畫面中央閃一下 ▶／❚❚ 圖示作為回饋
- 只有「全程一根手指、幾乎沒有移動、按的時間很短」才算單點 —— 拖曳畫面或兩指縮放放開時不會誤觸暫停
- **BREAKING**（使用者操作）：拿掉「點兩下復原」。保留它的話，單點必須延遲約 250ms 確認不是點兩下；
  使用者改用兩指捏回原大小（現在就能捏到底，位移會一起歸零）
- 播放器底部的操作提示改成新的手勢說明

## Capabilities

### New Capabilities

（無）

### Modified Capabilities

- `game-clip-zoom`: 移除「兩指縮放與拖曳」（含點兩下復原），以「兩指縮放、拖曳與捏回原大小」取代；
  新增「單點切換播放／暫停」。用 REMOVED + ADDED 而不是 MODIFIED：MODIFIED 不能刪掉既有的 scenario

## Impact

- `app/utils/clip-zoom.ts`：移除 `isDoubleTap`／`DOUBLE_TAP_*`，新增判斷「這次放開算不算單點」的純函式
- `app/components/game/GameClipZoom.vue`：手勢判斷從按下改到放開、中央圖示回饋、提示文字
- 測試：`tests/unit/clip-zoom.test.ts`、`tests/nuxt/clip-zoom.test.ts`
- `CLAUDE.md` 的球賽錄影一節
- 已知副作用：YouTube 在暫停時會蓋上標題與頻道的覆蓋畫面（無法移除），單點暫停讓它更常出現

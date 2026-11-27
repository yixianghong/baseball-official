/**
 * 影片全畫面播放器（`GameClipZoom`）的縮放計算（見 `openspec/changes/zoomable-youtube-player/design.md`）。
 *
 * ## 為什麼 iframe 的版面固定是 1920×1080
 * YouTube 依 **iframe 內部的視窗大小**挑畫質，外層的 `transform` 影響不到它。
 * 所以 iframe 的版面永遠是 1920×1080（拿到 1080p），再用 `scale()` 縮到螢幕上；
 * 使用者的「放大」其實只是**縮得比較少**。實測 iPhone PWA 上：
 * 現況的小 iframe 只拿到 720p，這樣做放大到 4 倍仍是 1080p。
 * 反過來把小 iframe 直接 `scale(2)` 的話，畫質停在小尺寸那一級，放大只是放大模糊。
 *
 * ## 座標
 * 全部以**容器左上角**為原點、CSS px 為單位。`tx`／`ty` 是放大後的畫面左上角
 * 相對容器的位移，所以永遠 ≤ 0（畫面只會往左上推，露出右下的部分）。
 *
 * 這裡是純函式：元件只負責接 pointer 事件、把結果套成樣式。
 */

/** iframe 的版面尺寸。YouTube 照這個挑畫質，所以不能跟著螢幕變。 */
export const ZOOM_LAYOUT = { width: 1920, height: 1080 } as const

/**
 * 縮放上限。4 倍時 1920 寬的版面在 402px 的手機上約 1608px，
 * 已經接近原檔的 1920 —— 再放大就是在放大像素（實驗結果）。
 */
export const MAX_ZOOM = 4

/**
 * 單點（切換播放／暫停）的門檻。超過任何一個就不是單點，而是拖曳或按住。
 * 經驗值：手指點下去本來就會晃幾個像素，10px 以內都還是「點」。
 */
export const TAP_MAX_MOVE = 10
export const TAP_MAX_MS = 300

/** 手機橫向播放中，多久沒操作就隱藏疊在影片上的介面。 */
export const CONTROLS_HIDE_MS = 3000

export interface ZoomView {
  /** 使用者的縮放倍率，1 = 剛好塞滿容器。 */
  zoom: number
  tx: number
  ty: number
}

export interface Size {
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

export const RESET_VIEW: ZoomView = Object.freeze({ zoom: 1, tx: 0, ty: 0 })

/**
 * 把倍率夾在 1～上限，再把位移夾在「不會露出影片外」的範圍。
 *
 * 放大 `zoom` 倍後畫面寬 `width × zoom`，左上角最多往左推到
 * `width − width × zoom`（剛好露出最右邊），最少是 0（最左邊）。
 */
export function clampView(view: ZoomView, size: Size): ZoomView {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, view.zoom))
  const minX = size.width - size.width * zoom
  const minY = size.height - size.height * zoom
  return {
    zoom,
    tx: Math.min(0, Math.max(minX, view.tx)),
    ty: Math.min(0, Math.max(minY, view.ty)),
  }
}

/**
 * 兩指縮放：**手指開始時壓住的那個點，縮放後還在兩指中點底下。**
 *
 * 以手勢開始時的狀態為基準整段重算（而不是每一幀累加），
 * 誤差才不會越拖越大。中點本身也會移動，所以一邊縮放一邊平移是同一個公式。
 */
export function pinchView(
  start: ZoomView,
  startMid: Point,
  startDistance: number,
  mid: Point,
  distance: number,
  size: Size,
): ZoomView {
  if (startDistance <= 0) return clampView(start, size)
  const zoom = Math.min(MAX_ZOOM, Math.max(1, start.zoom * (distance / startDistance)))
  const k = zoom / start.zoom
  return clampView(
    {
      zoom,
      // 開始時中點底下的那個畫面位置是 (startMid − start.t)，放大 k 倍後要落在 mid
      tx: mid.x - (startMid.x - start.tx) * k,
      ty: mid.y - (startMid.y - start.ty) * k,
    },
    size,
  )
}

/** 單指拖曳：位移跟著手指走，一樣以手勢開始時為基準。 */
export function panView(start: ZoomView, dx: number, dy: number, size: Size): ZoomView {
  return clampView({ zoom: start.zoom, tx: start.tx + dx, ty: start.ty + dy }, size)
}

/** 兩點的中點與距離（兩指手勢用）。 */
export function pinchGeometry(a: Point, b: Point): { mid: Point; distance: number } {
  return {
    mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.hypot(a.x - b.x, a.y - b.y),
  }
}

/** 一段觸碰：第一根手指按下到最後一根手指離開。 */
export interface TouchSession {
  /** 期間最多同時有幾根手指。⚠️ 要記整段，放開的那一刻永遠只剩一根。 */
  maxPointers: number
  /**
   * 期間離起點最遠的距離。⚠️ 不能只比起點與終點：拖出去再拖回原位放開，
   * 起點終點幾乎重疊，卻明明是一次拖曳。
   */
  maxMove: number
  startTime: number
  endTime: number
  /** 被瀏覽器接管（`pointercancel`）的觸碰一律不算。 */
  canceled: boolean
}

/**
 * 這段觸碰是不是「單點」。
 *
 * 拿掉了點兩下（見 `openspec/changes/clip-player-tap-to-pause/design.md`），
 * 所以放開時就能判斷、立刻切換，不必等第二下。條件全部成立才算 ——
 * 拖曳或縮放結束時誤觸暫停，看起來就像播放器壞了。
 */
export function isTap(session: TouchSession): boolean {
  return (
    !session.canceled &&
    session.maxPointers === 1 &&
    session.maxMove <= TAP_MAX_MOVE &&
    session.endTime - session.startTime <= TAP_MAX_MS
  )
}

/**
 * 套在 1920×1080 iframe 外層的 `transform`。
 *
 * `transform-origin` 必須是左上角（`0 0`），否則位移要再補一次中心點的換算。
 */
export function zoomTransform(view: ZoomView, containerWidth: number): string {
  const scale = (containerWidth / ZOOM_LAYOUT.width) * view.zoom
  return `translate(${view.tx}px, ${view.ty}px) scale(${scale})`
}

/** 控制列上的時間：`m:ss`。highlight 不會超過一小時，所以不處理小時。 */
export function formatClipTime(seconds: number): string {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/**
 * 疊在影片上的介面（標題、關閉、控制列）現在該不該顯示。
 *
 * 只有「手機橫向的疊加版面、播放中、沒在操作、而且 3 秒內沒動過」才隱藏。
 * 其餘一律顯示 —— 尤其是**載入中或失敗**：那時關閉按鈕是唯一的出口。
 * 叫回介面不需要新手勢：播放中點一下會暫停，暫停就顯示。
 */
export function controlsVisible(state: {
  /** 手機橫向、介面疊在影片上（直向與桌機為 false）。 */
  overlay: boolean
  ready: boolean
  playing: boolean
  /** 手指還在畫面上、或正在拖進度條。 */
  interacting: boolean
  /** 最近 `CONTROLS_HIDE_MS` 內有操作。 */
  recentlyActive: boolean
}): boolean {
  return (
    !state.overlay || !state.ready || !state.playing || state.interacting || state.recentlyActive
  )
}

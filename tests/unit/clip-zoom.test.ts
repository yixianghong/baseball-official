import { describe, expect, it } from 'vitest'
import {
  clampView,
  controlsVisible,
  formatClipTime,
  isTap,
  MAX_ZOOM,
  panView,
  pinchGeometry,
  pinchView,
  RESET_VIEW,
  zoomTransform,
} from '../../app/utils/clip-zoom'

/**
 * 影片「放大看」的縮放計算。對應 spec `game-clip-zoom` 的「兩指縮放與拖曳」。
 *
 * 容器用 400×225（16:9），數字好算。
 */
const SIZE = { width: 400, height: 225 }

describe('pinchView（兩指放大）', () => {
  it('以兩指中點為中心放大：中點底下的畫面位置不動', () => {
    const mid = { x: 100, y: 50 }
    const view = pinchView(RESET_VIEW, mid, 100, mid, 200, SIZE)

    expect(view.zoom).toBe(2)
    // 放大前中點底下是畫面的 (100, 50)，放大後那一點換算回螢幕座標仍是中點
    expect(100 * view.zoom + view.tx).toBe(mid.x)
    expect(50 * view.zoom + view.ty).toBe(mid.y)
  })

  it('一邊縮放一邊移動兩指時，畫面跟著中點走', () => {
    const start = pinchView(RESET_VIEW, { x: 200, y: 100 }, 100, { x: 200, y: 100 }, 200, SIZE)
    const moved = pinchView(start, { x: 200, y: 100 }, 200, { x: 180, y: 90 }, 200, SIZE)

    expect(moved.zoom).toBe(start.zoom)
    expect(moved.tx).toBe(start.tx - 20)
    expect(moved.ty).toBe(start.ty - 10)
  })

  it('不超過上限倍率', () => {
    const view = pinchView(RESET_VIEW, { x: 0, y: 0 }, 10, { x: 0, y: 0 }, 1000, SIZE)
    expect(view.zoom).toBe(MAX_ZOOM)
  })

  it('原始大小時捏合，維持原始大小（不能縮得比原始小）', () => {
    const view = pinchView(RESET_VIEW, { x: 200, y: 100 }, 200, { x: 200, y: 100 }, 50, SIZE)
    expect(view).toEqual(RESET_VIEW)
  })

  it('起始距離是 0（兩指疊在同一點）時不會算出 NaN', () => {
    const view = pinchView(RESET_VIEW, { x: 0, y: 0 }, 0, { x: 0, y: 0 }, 100, SIZE)
    expect(view).toEqual(RESET_VIEW)
  })
})

describe('panView（拖曳）', () => {
  const zoomed = { zoom: 2, tx: -200, ty: -100 }

  it('可視範圍跟著手指移動', () => {
    expect(panView(zoomed, 30, -20, SIZE)).toEqual({ zoom: 2, tx: -170, ty: -120 })
  })

  it('拖不出影片左上角', () => {
    expect(panView(zoomed, 1000, 1000, SIZE)).toEqual({ zoom: 2, tx: 0, ty: 0 })
  })

  it('拖不出影片右下角（不露出影片外的空白）', () => {
    // 放大兩倍後畫面 800×450，最多推到 -400 / -225
    expect(panView(zoomed, -1000, -1000, SIZE)).toEqual({ zoom: 2, tx: -400, ty: -225 })
  })

  it('原始大小時拖不動', () => {
    expect(panView(RESET_VIEW, 50, 50, SIZE)).toEqual(RESET_VIEW)
  })
})

describe('clampView', () => {
  it('倍率小於 1 時回到 1，位移跟著歸零', () => {
    expect(clampView({ zoom: 0.5, tx: -30, ty: -30 }, SIZE)).toEqual(RESET_VIEW)
  })
})

describe('isTap（單點切換播放／暫停）', () => {
  const tap = { maxPointers: 1, maxMove: 3, startTime: 1000, endTime: 1120, canceled: false }

  it('短按、幾乎沒動：算單點', () => {
    expect(isTap(tap)).toBe(true)
  })

  it('拖曳了 30px 再放開：不算', () => {
    expect(isTap({ ...tap, maxMove: 30 })).toBe(false)
  })

  it('拖出去再拖回原位放開：不算（看的是最遠距離，不是起點終點）', () => {
    // 呼叫端記的是整段的最遠距離，所以這裡就是 maxMove 很大
    expect(isTap({ ...tap, maxMove: 80 })).toBe(false)
  })

  it('按住 500ms 才放開：不算', () => {
    expect(isTap({ ...tap, endTime: 1500 })).toBe(false)
  })

  it('兩指縮放後一根一根放開：不算（最多曾有兩根手指）', () => {
    expect(isTap({ ...tap, maxPointers: 2 })).toBe(false)
  })

  it('被瀏覽器接管（pointercancel）：不算', () => {
    expect(isTap({ ...tap, canceled: true })).toBe(false)
  })

  it('剛好在門檻上：算', () => {
    expect(isTap({ ...tap, maxMove: 10, endTime: 1300 })).toBe(true)
  })
})

describe('pinchGeometry', () => {
  it('中點與距離', () => {
    expect(pinchGeometry({ x: 0, y: 0 }, { x: 30, y: 40 })).toEqual({
      mid: { x: 15, y: 20 },
      distance: 50,
    })
  })
})

describe('zoomTransform', () => {
  it('1920 寬的版面縮到容器寬，再乘上使用者的倍率', () => {
    expect(zoomTransform({ zoom: 1, tx: 0, ty: 0 }, 480)).toBe('translate(0px, 0px) scale(0.25)')
    expect(zoomTransform({ zoom: 2, tx: -240, ty: -135 }, 480)).toBe(
      'translate(-240px, -135px) scale(0.5)',
    )
  })
})

describe('formatClipTime', () => {
  it.each([
    [0, '0:00'],
    [9.7, '0:09'],
    [75, '1:15'],
    [Number.NaN, '0:00'],
    [-3, '0:00'],
  ])('%s 秒 → %s', (seconds, text) => {
    expect(formatClipTime(seconds)).toBe(text)
  })
})

describe('controlsVisible（手機橫向播放中自動隱藏介面）', () => {
  /** 唯一會隱藏的情況：橫向疊加、播放中、沒在操作、3 秒內沒動 */
  const hidden = {
    overlay: true,
    ready: true,
    playing: true,
    interacting: false,
    recentlyActive: false,
  }

  it('橫向播放中、超過 3 秒沒操作：隱藏', () => {
    expect(controlsVisible(hidden)).toBe(false)
  })

  it('直向（或桌機）一律顯示', () => {
    expect(controlsVisible({ ...hidden, overlay: false })).toBe(true)
  })

  it('還沒就緒或載入失敗一律顯示（關閉按鈕是唯一的出口）', () => {
    expect(controlsVisible({ ...hidden, ready: false })).toBe(true)
  })

  it('暫停一律顯示', () => {
    expect(controlsVisible({ ...hidden, playing: false })).toBe(true)
  })

  it('手指還在畫面上或正在拖進度條時顯示', () => {
    expect(controlsVisible({ ...hidden, interacting: true })).toBe(true)
  })

  it('3 秒內有操作時顯示', () => {
    expect(controlsVisible({ ...hidden, recentlyActive: true })).toBe(true)
  })
})

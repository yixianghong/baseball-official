import { describe, expect, it } from 'vitest'
import {
  clampView,
  formatClipTime,
  isDoubleTap,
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

describe('isDoubleTap（點兩下復原）', () => {
  const first = { time: 1000, point: { x: 100, y: 100 } }

  it('短時間內在同一處點第二下', () => {
    expect(isDoubleTap(first, 1250, { x: 110, y: 95 })).toBe(true)
  })

  it('間隔太久不算', () => {
    expect(isDoubleTap(first, 1400, { x: 100, y: 100 })).toBe(false)
  })

  it('點在不同的地方不算', () => {
    expect(isDoubleTap(first, 1100, { x: 300, y: 100 })).toBe(false)
  })

  it('沒有上一下', () => {
    expect(isDoubleTap(null, 1000, { x: 0, y: 0 })).toBe(false)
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

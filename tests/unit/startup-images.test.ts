import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  STARTUP_DEVICES,
  startupImageLinks,
  startupImageMedia,
  startupImagePath,
  startupImagePixels,
} from '../../shared/constants/startup-images'

/**
 * iOS 啟動圖的清單與推導。
 *
 * ## 這個測試存在的原因
 * iOS 只認尺寸完全吻合的啟動圖，對不上時**安靜地退回純色畫面** —— 沒有錯誤、
 * 沒有 console，只是某一台 iPhone 打開時又變回黑畫面。這類錯誤只有在那台手機上
 * 才看得到，所以「清單、宣告、檔案」三者是否一致要在這裡守住。
 */
describe('啟動圖清單', () => {
  it('涵蓋 spec 列出的 11 種直向規格', () => {
    expect(STARTUP_DEVICES).toHaveLength(11)
  })

  it('每一種 (寬, 高, 像素比) 只出現一次', () => {
    const keys = STARTUP_DEVICES.map((d) => `${d.width}x${d.height}@${d.ratio}`)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('推導出的檔名不重複', () => {
    const paths = STARTUP_DEVICES.map(startupImagePath)
    expect(new Set(paths).size).toBe(paths.length)
  })

  it('實體像素等於 CSS 尺寸乘以像素比，而且寫在檔名上', () => {
    const device = { width: 390, height: 844, ratio: 3 }
    expect(startupImagePixels(device)).toEqual({ width: 1170, height: 2532 })
    expect(startupImagePath(device)).toBe('/startup/apple-splash-1170x2532.png')
  })

  it('media query 同時比對寬、高、像素比與直向', () => {
    expect(startupImageMedia({ width: 390, height: 844, ratio: 3 })).toBe(
      '(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)',
    )
  })

  /*
   * ⚠️ 414×896 同時是 iPhone 11（@2）與 11 Pro Max（@3）。只比對寬高的話，
   * 其中一台會拿到另一台的圖。
   */
  it('414×896 的 @2 與 @3 各自對到不同的圖與條件', () => {
    const both = STARTUP_DEVICES.filter((d) => d.width === 414 && d.height === 896)
    expect(both.map((d) => d.ratio).sort()).toEqual([2, 3])

    const [a, b] = both as [(typeof both)[0], (typeof both)[0]]
    expect(startupImagePath(a)).not.toBe(startupImagePath(b))
    expect(startupImageMedia(a)).not.toBe(startupImageMedia(b))
  })

  it('每一筆都產生一條 apple-touch-startup-image 宣告', () => {
    const links = startupImageLinks()
    expect(links).toHaveLength(STARTUP_DEVICES.length)
    for (const link of links) {
      expect(link.rel).toBe('apple-touch-startup-image')
      expect(link.media).toContain('(orientation: portrait)')
    }
  })
})

/*
 * 圖檔由 `pnpm startup-images` 產生並進版控。清單加了一筆卻忘了重跑腳本，
 * 那台手機就會安靜地退回純色畫面 —— 所以檔案本身也要在這裡守著。
 */
describe('啟動圖檔案', () => {
  const PUBLIC_DIR = path.resolve(__dirname, '../../public')

  it.each(STARTUP_DEVICES.map((device) => [startupImagePath(device), device] as const))(
    '%s 存在而且像素尺寸正確',
    (href, device) => {
      const png = readFileSync(path.join(PUBLIC_DIR, href))

      // PNG 簽章 + IHDR 的寬高固定在第 16～24 位元組
      expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      expect({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) }).toEqual(
        startupImagePixels(device),
      )
    },
  )
})

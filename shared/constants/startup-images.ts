/**
 * iOS 主畫面 App 的啟動圖（`apple-touch-startup-image`）。
 *
 * ## 為什麼需要它
 * 從主畫面打開 PWA 時，HTML 抵達之前畫面上什麼都沒有 —— `sw.js` 的導覽是
 * network-first，CDN 沒命中時要等冷啟動加 SSR 約 3 秒。這段期間頁面裡的任何
 * splash 元件都還不存在，唯一畫得出東西的是 iOS 的系統啟動畫面；沒有宣告
 * 啟動圖時它是一片純色（在 `black-translucent` 下看起來就是黑畫面）。
 *
 * ## 清單只有一份：`startup-images.json`
 * 這支檔案（`<head>` 宣告）、`scripts/startup-images.mjs`（產圖）與
 * `tests/unit/startup-images.test.ts` 都讀它。清單放 JSON 而不是 TS，是因為
 * 產圖腳本是 `.mjs`，直接 import `.ts` 要靠 Node 的型別剝除旗標。
 *
 * ⚠️ **iOS 只認尺寸完全吻合的圖**，對不上就安靜地退回純色畫面，不會報錯。
 * 新機型的螢幕規格不在清單上時，就在 JSON 加一筆（用實機量 `screen.width`、
 * `screen.height`、`devicePixelRatio`），再跑 `pnpm startup-images`。
 *
 * ⚠️ **media query 一定要帶像素比。** 414×896 同時是 iPhone 11（@2）與
 * 11 Pro Max（@3）—— 只比對寬高的話，其中一台會拿到另一台的圖，比例全錯。
 *
 * 目前只做直向：一般是直著打開再轉橫，橫向開啟時退回純色畫面。
 */
import devices from './startup-images.json'

export interface StartupDevice {
  /** CSS 寬度（pt） */
  width: number
  /** CSS 高度（pt） */
  height: number
  /** 像素比（`devicePixelRatio`） */
  ratio: number
}

export const STARTUP_DEVICES: readonly StartupDevice[] = devices

/** 啟動圖放在 `public/` 底下的這個目錄。 */
export const STARTUP_IMAGE_DIR = '/startup'

/** 實體像素尺寸：CSS 尺寸乘以像素比。 */
export function startupImagePixels(device: StartupDevice): { width: number; height: number } {
  return { width: device.width * device.ratio, height: device.height * device.ratio }
}

/** 檔名由實體像素推導，所以同一個尺寸不可能對到兩張圖。 */
export function startupImagePath(device: StartupDevice): string {
  const { width, height } = startupImagePixels(device)
  return `${STARTUP_IMAGE_DIR}/apple-splash-${width}x${height}.png`
}

/** 寬、高、像素比、直向四個條件全部比對，見檔案開頭的說明。 */
export function startupImageMedia(device: StartupDevice): string {
  return [
    `(device-width: ${device.width}px)`,
    `(device-height: ${device.height}px)`,
    `(-webkit-device-pixel-ratio: ${device.ratio})`,
    '(orientation: portrait)',
  ].join(' and ')
}

/** 給 `app.head.link` 展開用。 */
export function startupImageLinks(): {
  rel: 'apple-touch-startup-image'
  href: string
  media: string
}[] {
  return STARTUP_DEVICES.map((device) => ({
    rel: 'apple-touch-startup-image' as const,
    href: startupImagePath(device),
    media: startupImageMedia(device),
  }))
}

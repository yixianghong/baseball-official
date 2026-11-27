#!/usr/bin/env node
/**
 * 產生 iOS 主畫面 App 的啟動圖（`public/startup/`）。
 *
 * ```bash
 * pnpm startup-images
 * ```
 *
 * 機型清單在 `shared/constants/startup-images.json`，為什麼需要這些圖寫在
 * `shared/constants/startup-images.ts`。換隊徽、或清單加了新機型時重跑一次，
 * 再把 `public/startup/` 的變動一起提交（App Hosting 的建置環境沒有 Chrome，
 * 所以圖不在建置時產生）。
 *
 * ## 畫面
 * 整片 `#071221`，`public/icon-512.png` 以 200×200 CSS px 置中。
 *
 * - **同一個 CSS 尺寸**：每台手機上字標看起來一樣大。@3x 上原圖被放大 1.17 倍
 *   （512 → 600px），看不出糊；若改成「每台都 512 實體像素」，@2x 與 @3x 上的
 *   字標會差一半大。
 * - **不必去背**：`icon-512.png` 自己的底色取樣過（四個角、四邊中點）全部是
 *   `#071221`，和頁面、manifest 的 `background_color` 一致，貼上去看不出邊界。
 *   ⚠️ 換了圖示之後要重新確認這件事，否則啟動圖中間會多一塊方框。
 *
 * ## ⚠️ 為什麼不用 Chrome 命令列的 `--screenshot`
 * 試過 `--headless=new --screenshot --window-size=390,844 --force-device-scale-factor=3`：
 * 產出的圖**尺寸對**（1170×2532），但無頭視窗有最小寬度（約 500px），版面是用
 * 那個寬度排的，截圖再從左邊裁下 390px —— **字標明顯偏右**。尺寸對但內容錯，
 * 所以改用 CDP 的 `Emulation.setDeviceMetricsOverride` 直接指定版面寬高。
 * 截完仍然會從 PNG 標頭比對尺寸，不符就整支失敗。
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchChrome } from './lib/chrome.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = path.join(ROOT, 'public/startup')
const ICON = path.join(ROOT, 'public/icon-512.png')
const DEVICES = JSON.parse(
  await readFile(path.join(ROOT, 'shared/constants/startup-images.json'), 'utf8'),
)
const CDP_PORT = 9334

/** 和 manifest 的 `background_color`、`theme-color` 同一個值。 */
const BACKGROUND = '#071221'
/** 字標（整張 icon-512.png）在畫面上的 CSS 尺寸。 */
const ICON_CSS_SIZE = 200

/** 檔名規則必須和 `shared/constants/startup-images.ts` 的 `startupImagePath()` 一致。 */
function fileName(device) {
  return `apple-splash-${device.width * device.ratio}x${device.height * device.ratio}.png`
}

/** PNG 的寬高固定在 IHDR 的第 16～24 位元組，不需要影像套件。 */
function pngSize(buffer) {
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
}

function pageHtml(iconDataUrl) {
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  html, body { margin: 0; width: 100%; height: 100%; background: ${BACKGROUND}; overflow: hidden; }
  body { display: grid; place-items: center; }
  img { width: ${ICON_CSS_SIZE}px; height: ${ICON_CSS_SIZE}px; display: block; }
</style></head>
<body><img id="icon" src="${iconDataUrl}" alt=""></body></html>`
}

async function capture(cdp, device, html) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  try {
    await cdp.send('Page.enable', {}, sessionId)
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      {
        width: device.width,
        height: device.height,
        deviceScaleFactor: device.ratio,
        mobile: true,
      },
      sessionId,
    )

    const { frameTree } = await cdp.send('Page.getFrameTree', {}, sessionId)
    await cdp.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html }, sessionId)

    // 圖還沒解碼完就拍，拍到的是一片純底色 —— 而那看起來也像「正確」的啟動圖
    const { result } = await cdp.send(
      'Runtime.evaluate',
      {
        expression: `document.getElementById('icon').decode().then(() => innerWidth + 'x' + innerHeight)`,
        awaitPromise: true,
        returnByValue: true,
      },
      sessionId,
    )
    const expectedViewport = `${device.width}x${device.height}`
    if (result.value !== expectedViewport) {
      throw new Error(`版面是 ${result.value}，應該是 ${expectedViewport}`)
    }

    const { data } = await cdp.send(
      'Page.captureScreenshot',
      { format: 'png', captureBeyondViewport: false },
      sessionId,
    )
    return Buffer.from(data, 'base64')
  } finally {
    await cdp.send('Target.closeTarget', { targetId }).catch(() => {})
  }
}

async function main() {
  const icon = await readFile(ICON)
  const html = pageHtml(`data:image/png;base64,${icon.toString('base64')}`)
  await mkdir(OUT_DIR, { recursive: true })

  const chrome = await launchChrome({ port: CDP_PORT, profilePrefix: 'startup-images-' })
  try {
    console.log(`▶ 產生 ${DEVICES.length} 張啟動圖…\n`)
    for (const device of DEVICES) {
      const png = await capture(chrome.cdp, device, html)

      const actual = pngSize(png)
      const expected = { width: device.width * device.ratio, height: device.height * device.ratio }
      if (actual.width !== expected.width || actual.height !== expected.height) {
        throw new Error(
          `${device.width}×${device.height}@${device.ratio} 拍出 ${actual.width}×${actual.height}，` +
            `應該是 ${expected.width}×${expected.height}`,
        )
      }

      const name = fileName(device)
      await writeFile(path.join(OUT_DIR, name), png)
      const kb = Math.round(png.length / 1024)
      console.log(`   ✓ ${name}  ${kb}KB  (${device.width}×${device.height}@${device.ratio})`)
    }
    console.log(`\n完成：${path.relative(ROOT, OUT_DIR)}/`)
  } finally {
    await chrome.close()
  }
}

main().catch((error) => {
  console.error(`\n✗ ${error.message}`)
  process.exit(1)
})

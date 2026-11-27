/**
 * 腳本共用的無頭 Chrome 與 Chrome DevTools Protocol（CDP）。
 *
 * `scripts/screenshots.mjs`（部落格截圖）與 `scripts/startup-images.mjs`
 * （iOS 啟動圖）都用它。
 *
 * ## 為什麼不用 Puppeteer
 * Node 內建的 `WebSocket` 直接講得了 CDP，而這兩支腳本只需要「開分頁、設視窗、
 * 拍照」三件事。少一個 devDependency，就少一次「Chromium 下載失敗導致 CI 掛掉」。
 */
import { spawn } from 'node:child_process'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const CHROME_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
]

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function exists(target) {
  try {
    await access(target)
    return true
  } catch {
    return false
  }
}

/** 找一個裝好的 Chrome。找不到就明講，而不是讓 spawn 噴一句 ENOENT。 */
export async function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  for (const candidate of CHROME_PATHS) {
    if (await exists(candidate)) return candidate
  }
  throw new Error('找不到 Chrome。請安裝 Google Chrome，或用 CHROME_PATH 指定執行檔位置')
}

/** 等 Chrome 的除錯介面開好，順便拿到那條 WebSocket 位址。 */
export async function waitForCdp(port, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://localhost:${port}/json/version`)
      if (response.ok) return await response.json()
    } catch {
      // 還沒起來
    }
    await sleep(200)
  }
  throw new Error('Chrome 的除錯介面沒有開起來')
}

/**
 * 連上 CDP 並包成「送指令／等回應」的介面。
 *
 * 用 flat session（`flatten: true`）：所有分頁共用同一條 WebSocket，指令靠
 * `sessionId` 分流，不必替每個分頁各開一條連線。
 */
export async function connectCdp(webSocketUrl) {
  const socket = new WebSocket(webSocketUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', () => reject(new Error('無法連上 Chrome 的除錯介面')), {
      once: true,
    })
  })

  let nextId = 0
  const pending = new Map()
  const waiters = []

  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (message.id !== undefined) {
      const entry = pending.get(message.id)
      if (!entry) return
      pending.delete(message.id)
      if (message.error) entry.reject(new Error(`${entry.method}: ${message.error.message}`))
      else entry.resolve(message.result ?? {})
      return
    }
    // 事件：喚醒所有在等這個 method 的人
    for (let i = waiters.length - 1; i >= 0; i -= 1) {
      const waiter = waiters[i]
      if (waiter.method !== message.method) continue
      if (waiter.sessionId && waiter.sessionId !== message.sessionId) continue
      waiters.splice(i, 1)
      waiter.resolve(message.params ?? {})
    }
  })

  return {
    send(method, params = {}, sessionId) {
      const id = (nextId += 1)
      const payload = { id, method, params }
      if (sessionId) payload.sessionId = sessionId
      socket.send(JSON.stringify(payload))
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject, method }))
    },
    /** 等一個事件，逾時就放棄（頁面可能根本不會發 load，例如完全由快取回應）。 */
    waitForEvent(method, sessionId, timeoutMs = 15_000) {
      return new Promise((resolve) => {
        const waiter = { method, sessionId, resolve }
        waiters.push(waiter)
        setTimeout(() => {
          const index = waiters.indexOf(waiter)
          if (index !== -1) {
            waiters.splice(index, 1)
            resolve(null)
          }
        }, timeoutMs)
      })
    },
    close() {
      socket.close()
    },
  }
}

/**
 * 啟動一個用完即丟的無頭 Chrome，回傳連好的 CDP 與收尾函式。
 *
 * profile 放在暫存目錄，所以不會碰到使用者自己的 Chrome 設定與 cookie。
 * 呼叫端一定要在 `finally` 裡呼叫 `close()`。
 */
export async function launchChrome({ port, profilePrefix = 'chrome-script-' }) {
  const chromePath = await findChrome()
  const userDataDir = await mkdtemp(path.join(tmpdir(), profilePrefix))
  const chrome = spawn(
    chromePath,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-scrollbars',
      '--force-color-profile=srgb',
      '--disable-lcd-text',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'ignore'] },
  )

  let cdp
  async function close() {
    cdp?.close()
    chrome.kill()
    /*
     * Chrome 被 kill 之後還會再寫一下 profile，所以要等它真的結束 ——
     * 不等的話 `rm` 會噴 ENOTEMPTY，而那發生在截圖已經全部成功之後，
     * 看起來就像整支腳本失敗了。清不掉也只是暫存目錄，不值得讓它變成錯誤。
     */
    await sleep(500)
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {})
  }

  try {
    const version = await waitForCdp(port)
    cdp = await connectCdp(version.webSocketDebuggerUrl)
  } catch (error) {
    await close()
    throw error
  }
  return { cdp, close }
}

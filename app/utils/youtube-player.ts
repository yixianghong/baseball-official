/**
 * YouTube IFrame Player API 的延遲載入（前台的全畫面播放器 `GameClipZoom` 用）。
 *
 * ## 為什麼需要它
 * 播放器的手勢層蓋在 iframe 上（兩指縮放），YouTube 自己的按鈕點不到，
 * 播放控制必須改由這支 API 驅動。**第一次點縮圖才插入腳本**，
 * 只瀏覽不播放的訪客一個位元組都不用付。
 *
 * ## 播放器一律帶 nocookie host
 * 建立播放器時帶 `host: YOUTUBE_NOCOOKIE_HOST`，iframe 才會指向 `youtube-nocookie.com`，
 * CSP 的 `frame-src` 不必多開；腳本本身來自 `www.youtube.com`，所以 `script-src` 有開它。
 *
 * ## 失敗之後可以重試
 * 腳本載入失敗或逾時時，快取的 Promise 會清掉、`<script>` 會拿掉 ——
 * 否則一次網路不穩，這個分頁裡的放大模式就永遠開不起來。
 */

export const YOUTUBE_IFRAME_API_SRC = 'https://www.youtube.com/iframe_api'
export const YOUTUBE_NOCOOKIE_HOST = 'https://www.youtube-nocookie.com'
export const YOUTUBE_API_TIMEOUT_MS = 10_000

/** 用到的那一小部分 API。官方型別套件很大，這裡只宣告真的會呼叫的。 */
export interface YouTubePlayer {
  playVideo(): void
  pauseVideo(): void
  seekTo(seconds: number, allowSeekAhead: boolean): void
  getCurrentTime(): number
  getDuration(): number
  getPlayerState(): number
  destroy(): void
}

export interface YouTubePlayerOptions {
  host?: string
  videoId: string
  width?: string | number
  height?: string | number
  playerVars?: Record<string, string | number>
  events?: {
    onReady?: (event: { target: YouTubePlayer }) => void
    onStateChange?: (event: { data: number; target: YouTubePlayer }) => void
    onError?: (event: { data: number }) => void
  }
}

export interface YouTubeNamespace {
  Player: new (element: HTMLElement | string, options: YouTubePlayerOptions) => YouTubePlayer
  PlayerState: { PLAYING: number; PAUSED: number; ENDED: number; BUFFERING: number }
}

/** `window` 上會被 IFrame API 讀寫的兩個欄位。 */
export interface YouTubeApiWindow {
  YT?: Partial<YouTubeNamespace>
  onYouTubeIframeAPIReady?: () => void
  setTimeout: (fn: () => void, ms: number) => unknown
  clearTimeout: (id: never) => void
}

/** 只需要「建一個 script、放進 head」的 document。 */
export interface ScriptDocument {
  createElement(tag: 'script'): HTMLScriptElement
  head: { append(node: HTMLScriptElement): void }
}

export class YouTubeApiError extends Error {
  constructor(public readonly reason: 'load' | 'timeout') {
    super(reason === 'load' ? 'YouTube 播放器載入失敗' : 'YouTube 播放器載入逾時')
    this.name = 'YouTubeApiError'
  }
}

let pending: Promise<YouTubeNamespace> | null = null

function ready(win: YouTubeApiWindow): YouTubeNamespace | null {
  return win.YT?.Player ? (win.YT as YouTubeNamespace) : null
}

export function loadYouTubeIframeApi(
  options: { doc?: ScriptDocument; win?: YouTubeApiWindow; timeoutMs?: number } = {},
): Promise<YouTubeNamespace> {
  const win = options.win ?? (window as unknown as YouTubeApiWindow)
  const doc: ScriptDocument = options.doc ?? document
  const timeoutMs = options.timeoutMs ?? YOUTUBE_API_TIMEOUT_MS

  const loaded = ready(win)
  if (loaded) return Promise.resolve(loaded)
  if (pending) return pending

  pending = new Promise<YouTubeNamespace>((resolve, reject) => {
    const script = doc.createElement('script')
    script.src = YOUTUBE_IFRAME_API_SRC
    script.async = true

    let settled = false
    const timer = win.setTimeout(() => fail(new YouTubeApiError('timeout')), timeoutMs)

    function fail(error: YouTubeApiError) {
      if (settled) return
      settled = true
      win.clearTimeout(timer as never)
      // 清掉才能重試：下一次呼叫會重新插入腳本
      pending = null
      script.remove()
      reject(error)
    }

    // API 載入完會呼叫這個全域函式。保留別人先掛上去的（雖然本站沒有）。
    const previous = win.onYouTubeIframeAPIReady
    win.onYouTubeIframeAPIReady = () => {
      previous?.()
      if (settled) return
      const api = ready(win)
      if (!api) return fail(new YouTubeApiError('load'))
      settled = true
      win.clearTimeout(timer as never)
      resolve(api)
    }

    script.onerror = () => fail(new YouTubeApiError('load'))
    doc.head.append(script)
  })

  return pending
}

/** 只給測試用：清掉模組層級的快取。 */
export function resetYouTubeIframeApiForTest(): void {
  pending = null
}

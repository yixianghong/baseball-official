import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  loadYouTubeIframeApi,
  resetYouTubeIframeApiForTest,
  YOUTUBE_IFRAME_API_SRC,
  YouTubeApiError,
  type ScriptDocument,
  type YouTubeApiWindow,
} from '../../app/utils/youtube-player'

/**
 * IFrame API 的延遲載入。對應 spec `game-clip-zoom`：
 * 「沒有進入放大模式就不載入腳本」與「播放器載入失敗」。
 */

interface FakeScript {
  src: string
  async: boolean
  onerror: (() => void) | null
  removed: boolean
  remove(): void
}

function fakeEnv() {
  const scripts: FakeScript[] = []
  const doc = {
    createElement: () => {
      const s: FakeScript = {
        src: '',
        async: false,
        onerror: null,
        removed: false,
        remove() {
          this.removed = true
        },
      }
      return s as unknown as HTMLScriptElement
    },
    head: { append: (node: HTMLScriptElement) => scripts.push(node as unknown as FakeScript) },
  } satisfies ScriptDocument
  const win: YouTubeApiWindow = {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
  }
  const fakeApi = {
    Player: vi.fn(),
    PlayerState: { PLAYING: 1, PAUSED: 2, ENDED: 0, BUFFERING: 3 },
  }
  /** 模擬 YouTube 的腳本跑完 */
  const finishLoading = () => {
    win.YT = fakeApi as never
    win.onYouTubeIframeAPIReady?.()
  }
  return { scripts, doc, win, fakeApi, finishLoading }
}

afterEach(() => {
  resetYouTubeIframeApiForTest()
  vi.useRealTimers()
})

describe('loadYouTubeIframeApi', () => {
  it('呼叫之前不會插入任何腳本，呼叫後才插入', () => {
    const env = fakeEnv()
    expect(env.scripts).toHaveLength(0)

    void loadYouTubeIframeApi({ doc: env.doc, win: env.win })
    expect(env.scripts).toHaveLength(1)
    expect(env.scripts[0]!.src).toBe(YOUTUBE_IFRAME_API_SRC)
  })

  it('腳本跑完後回傳 API', async () => {
    const env = fakeEnv()
    const promise = loadYouTubeIframeApi({ doc: env.doc, win: env.win })
    env.finishLoading()
    await expect(promise).resolves.toBe(env.fakeApi)
  })

  it('同時呼叫兩次只插入一個腳本', () => {
    const env = fakeEnv()
    void loadYouTubeIframeApi({ doc: env.doc, win: env.win })
    void loadYouTubeIframeApi({ doc: env.doc, win: env.win })
    expect(env.scripts).toHaveLength(1)
  })

  it('已經載入過就不再插入腳本', async () => {
    const env = fakeEnv()
    env.win.YT = env.fakeApi as never
    await expect(loadYouTubeIframeApi({ doc: env.doc, win: env.win })).resolves.toBe(env.fakeApi)
    expect(env.scripts).toHaveLength(0)
  })

  it('腳本載入失敗時回傳錯誤，並且可以重試', async () => {
    const env = fakeEnv()
    const first = loadYouTubeIframeApi({ doc: env.doc, win: env.win })
    env.scripts[0]!.onerror!()

    await expect(first).rejects.toEqual(new YouTubeApiError('load'))
    expect(env.scripts[0]!.removed).toBe(true)

    // 第二次呼叫會重新插入，而不是拿到上一次失敗的 Promise
    const second = loadYouTubeIframeApi({ doc: env.doc, win: env.win })
    expect(env.scripts).toHaveLength(2)
    env.finishLoading()
    await expect(second).resolves.toBe(env.fakeApi)
  })

  it('逾時視為失敗', async () => {
    vi.useFakeTimers()
    const env = fakeEnv()
    const promise = loadYouTubeIframeApi({ doc: env.doc, win: env.win, timeoutMs: 5000 })
    const assertion = expect(promise).rejects.toEqual(new YouTubeApiError('timeout'))
    vi.advanceTimersByTime(5000)
    await assertion
  })
})

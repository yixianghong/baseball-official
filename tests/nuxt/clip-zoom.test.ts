// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import GameClipZoom from '../../app/components/game/GameClipZoom.vue'

/**
 * 影片「放大看」的覆蓋層（spec `game-clip-zoom`）。
 *
 * YouTube 的 IFrame API 換成假的：這裡要驗的是「我們的控制列有沒有正確地
 * 驅動播放器」，不是 YouTube 本身。
 */
const yt = vi.hoisted(() => {
  const player = {
    playVideo: vi.fn(),
    pauseVideo: vi.fn(),
    seekTo: vi.fn(),
    getCurrentTime: vi.fn(() => 12),
    getDuration: vi.fn(() => 45),
    getPlayerState: vi.fn(() => 1),
    destroy: vi.fn(),
  }
  const state: { options: any; fail: boolean } = { options: null, fail: false }
  const Player = vi.fn(function (_el: unknown, options: any) {
    state.options = options
    return player
  })
  return { player, state, Player }
})

vi.mock('~/utils/youtube-player', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app/utils/youtube-player')>()
  return {
    ...actual,
    loadYouTubeIframeApi: vi.fn(async () => {
      if (yt.state.fail) throw new actual.YouTubeApiError('load')
      return { Player: yt.Player, PlayerState: { PLAYING: 1, PAUSED: 2, ENDED: 0, BUFFERING: 3 } }
    }),
  }
})

const $ = <T extends Element = HTMLElement>(selector: string) =>
  document.body.querySelector<T>(selector)

async function mount() {
  const component = await mountSuspended(GameClipZoom, {
    props: { videoId: 'abc12345678', title: '第 3 局上' },
  })
  await flushPromises()
  return component
}

/** 模擬播放器就緒、開始播放 */
function ready() {
  yt.state.options.events.onReady({ target: yt.player })
  yt.state.options.events.onStateChange({ data: 1, target: yt.player })
}

/** 「手機橫向」的 media query 結果，每個測試自己設定（預設直向）。 */
const media = vi.hoisted(() => ({ overlay: false }))
// 必須回傳真的 ref：模板裡會自動解開，普通的 { value } 物件在模板裡一律為真
mockNuxtImport('useMediaQuery', () => () => ref(media.overlay))

beforeEach(() => {
  media.overlay = false
  yt.state.fail = false
  yt.state.options = null
  vi.clearAllMocks()
})

afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('版面（大版面縮小顯示）', () => {
  it('iframe 的版面固定是 1920×1080 —— YouTube 照這個尺寸挑畫質', async () => {
    await mount()
    const layout = $('[data-testid="zoom-layout"]')!
    expect(layout.style.width).toBe('1920px')
    expect(layout.style.height).toBe('1080px')
  })

  it('手勢層是 HTML 元素，而且只有它設 touch-action: none', async () => {
    // Chrome 不理會 SVG 子元素上的 touch-action，手指一動瀏覽器就接管手勢
    await mount()
    const gesture = $('[data-testid="zoom-gesture"]')!
    expect(gesture).toBeInstanceOf(HTMLDivElement)
    expect(gesture.classList.contains('touch-none')).toBe(true)
  })

  it('從頭自動播放，並帶 nocookie host', async () => {
    await mount()
    expect(yt.state.options.videoId).toBe('abc12345678')
    expect(yt.state.options.playerVars.autoplay).toBe(1)
    expect(yt.state.options.playerVars.start).toBeUndefined()
    expect(yt.state.options.host).toBe('https://www.youtube-nocookie.com')
  })
})

describe('放大模式的播放控制', () => {
  it('暫停後再按播放', async () => {
    await mount()
    ready()
    await flushPromises()

    $<HTMLButtonElement>('button[aria-label="暫停"]')!.click()
    expect(yt.player.pauseVideo).toHaveBeenCalled()

    yt.state.options.events.onStateChange({ data: 2, target: yt.player })
    await flushPromises()
    $<HTMLButtonElement>('button[aria-label="播放"]')!.click()
    expect(yt.player.playVideo).toHaveBeenCalled()
  })

  it('拖動進度條跳到指定秒數', async () => {
    await mount()
    ready()
    await flushPromises()

    const range = $<HTMLInputElement>('input[type="range"]')!
    range.value = '30'
    range.dispatchEvent(new Event('input'))
    range.dispatchEvent(new Event('change'))
    expect(yt.player.seekTo).toHaveBeenCalledWith(30, true)
  })

  it('控制列不在變形容器裡，放大到上限也不會被裁掉', async () => {
    await mount()
    const stage = $('[data-testid="zoom-stage"]')!
    expect(stage.contains($('input[type="range"]'))).toBe(false)
    expect(stage.contains($('button[aria-label="播放"]'))).toBe(false)
  })

  it('顯示目前時間與總長', async () => {
    await mount()
    ready()
    await flushPromises()
    expect($('[data-testid="zoom-time"]')!.textContent).toContain('0:12 / 0:45')
  })
})

describe('離開放大模式', () => {
  it('按關閉：交給 history.back()，由返回事件關掉', async () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    const component = await mount()

    $<HTMLButtonElement>('button:not([aria-label])')!.click()
    expect(back).toHaveBeenCalled()
    expect(component.emitted('close')).toHaveLength(1)
    back.mockRestore()
  })

  it('按返回鍵只關掉放大模式', async () => {
    const component = await mount()
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(component.emitted('close')).toHaveLength(1)
  })

  it('打開時鎖住底下的頁面，關掉後還原（頁面停在原本的位置）', async () => {
    document.documentElement.style.overflow = ''
    const component = await mount()
    expect(document.documentElement.style.overflow).toBe('hidden')

    component.unmount()
    expect(document.documentElement.style.overflow).toBe('')
    expect(yt.player.destroy).toHaveBeenCalled()
  })
})

describe('播放器載入失敗', () => {
  it('顯示無法開啟，並且可以回到一般播放', async () => {
    yt.state.fail = true
    const component = await mount()

    expect(document.body.textContent).toContain('無法播放這段影片')
    const back = Array.from(document.body.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '關閉' && b !== document.body.querySelector('button'),
    )!
    window.history.replaceState({}, '') // 沒有我們那一筆時直接關閉
    back.click()
    expect(component.emitted('close')).toHaveLength(1)
  })
})

/**
 * spec「單點切換播放／暫停」。
 *
 * 時間用自己指定的 `timeStamp`，不靠真的等：判斷看的是事件上的時間差。
 */
describe('單點切換播放／暫停', () => {
  function pointer(type: string, id: number, x: number, y: number, time: number) {
    const event = new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, bubbles: true })
    Object.defineProperty(event, 'timeStamp', { value: time })
    $('[data-testid="zoom-gesture"]')!.dispatchEvent(event)
  }

  /** 一根手指在同一點按下、放開 */
  function tap(time = 1000) {
    pointer('pointerdown', 1, 100, 100, time)
    pointer('pointerup', 1, 100, 100, time + 80)
  }

  async function mountPlaying() {
    await mount()
    ready() // onReady + 狀態變成播放中
    await flushPromises()
  }

  it('播放中點一下：暫停，中央閃暫停圖示', async () => {
    await mountPlaying()
    tap()
    await flushPromises()

    expect(yt.player.pauseVideo).toHaveBeenCalledTimes(1)
    const icon = $('[data-testid="zoom-tap-feedback"]')!
    expect(icon.dataset.icon).toBe('pause')
    // 回饋在變形容器外，不跟著縮放
    expect($('[data-testid="zoom-layout"]')!.contains(icon)).toBe(false)
  })

  it('暫停中點一下：繼續播放，中央閃播放圖示', async () => {
    await mountPlaying()
    yt.state.options.events.onStateChange({ data: 2, target: yt.player })
    await flushPromises()

    tap()
    await flushPromises()
    expect(yt.player.playVideo).toHaveBeenCalledTimes(1)
    expect($('[data-testid="zoom-tap-feedback"]')!.dataset.icon).toBe('play')
  })

  it('拖曳一段距離後放開：播放狀態不變', async () => {
    await mountPlaying()
    pointer('pointerdown', 1, 100, 100, 1000)
    pointer('pointermove', 1, 140, 100, 1040)
    pointer('pointerup', 1, 140, 100, 1080)

    expect(yt.player.pauseVideo).not.toHaveBeenCalled()
    expect(yt.player.playVideo).not.toHaveBeenCalled()
  })

  it('拖出去再拖回原位放開：也不算單點', async () => {
    await mountPlaying()
    pointer('pointerdown', 1, 100, 100, 1000)
    pointer('pointermove', 1, 180, 100, 1040)
    pointer('pointermove', 1, 100, 100, 1080)
    pointer('pointerup', 1, 100, 100, 1100)

    expect(yt.player.pauseVideo).not.toHaveBeenCalled()
  })

  it('兩指縮放後依序放開：播放狀態不變', async () => {
    await mountPlaying()
    pointer('pointerdown', 1, 100, 100, 1000)
    pointer('pointerdown', 2, 200, 100, 1010)
    pointer('pointerup', 2, 200, 100, 1050)
    // 最後這根手指幾乎沒動、時間也很短 —— 只看放開那一刻的話會被當成單點
    pointer('pointerup', 1, 100, 100, 1080)

    expect(yt.player.pauseVideo).not.toHaveBeenCalled()
  })

  it('按住太久才放開：播放狀態不變', async () => {
    await mountPlaying()
    pointer('pointerdown', 1, 100, 100, 1000)
    pointer('pointerup', 1, 100, 100, 1500)

    expect(yt.player.pauseVideo).not.toHaveBeenCalled()
  })

  it('被瀏覽器接管（pointercancel）：播放狀態不變', async () => {
    await mountPlaying()
    pointer('pointerdown', 1, 100, 100, 1000)
    pointer('pointercancel', 1, 100, 100, 1050)

    expect(yt.player.pauseVideo).not.toHaveBeenCalled()
  })

  it('播放器還沒就緒時點一下：不做任何事', async () => {
    await mount() // 不呼叫 ready()
    tap()
    await flushPromises()

    expect(yt.player.pauseVideo).not.toHaveBeenCalled()
    expect(yt.player.playVideo).not.toHaveBeenCalled()
    expect($('[data-testid="zoom-tap-feedback"]')).toBeNull()
  })

  it('提示寫的是單點暫停，不再提點兩下', async () => {
    await mount()
    expect(document.body.textContent).toContain('點一下暫停')
    expect(document.body.textContent).not.toContain('點兩下')
  })
})

/**
 * spec「手機橫向時影片吃滿高度」與「手機橫向播放中自動隱藏介面」。
 */
describe('手機橫向', () => {
  const header = () => $('[data-testid="zoom-header"]')!
  const controls = () => $('[data-testid="zoom-controls"]')!
  const hidden = (el: HTMLElement) => el.classList.contains('opacity-0') && el.hasAttribute('inert')

  function pointer(type: string, id: number, x: number, y: number, time: number) {
    const event = new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, bubbles: true })
    Object.defineProperty(event, 'timeStamp', { value: time })
    $('[data-testid="zoom-gesture"]')!.dispatchEvent(event)
  }

  /** 橫向、播放中，並把計時器換成假的 */
  async function mountLandscapePlaying() {
    media.overlay = true
    await mount()
    vi.useFakeTimers()
    ready()
    await flushPromises()
  }

  it('直向：介面排在影片外，有提示文字，不帶疊加樣式', async () => {
    await mount()
    expect(header().classList.contains('absolute')).toBe(false)
    expect(controls().classList.contains('absolute')).toBe(false)
    expect(document.body.textContent).toContain('點一下暫停')
  })

  it('橫向：標題列與控制列疊在影片上，提示文字消失', async () => {
    media.overlay = true
    await mount()
    expect(header().classList.contains('absolute')).toBe(true)
    expect(controls().classList.contains('absolute')).toBe(true)
    expect(document.body.textContent).not.toContain('點一下暫停')
  })

  it('播放 3 秒沒操作：介面淡出，而且不能用鍵盤聚焦（inert）', async () => {
    await mountLandscapePlaying()
    expect(hidden(controls())).toBe(false)

    vi.advanceTimersByTime(3000)
    await flushPromises()
    expect(hidden(header())).toBe(true)
    expect(hidden(controls())).toBe(true)
  })

  it('介面隱藏時點一下：暫停，介面回來並維持顯示', async () => {
    await mountLandscapePlaying()
    vi.advanceTimersByTime(3000)
    await flushPromises()

    pointer('pointerdown', 1, 100, 100, 1000)
    pointer('pointerup', 1, 100, 100, 1080)
    expect(yt.player.pauseVideo).toHaveBeenCalled()

    yt.state.options.events.onStateChange({ data: 2, target: yt.player })
    vi.advanceTimersByTime(10_000)
    await flushPromises()
    expect(hidden(controls())).toBe(false)
  })

  it('拖進度條時維持顯示，放開後重新計時 3 秒', async () => {
    await mountLandscapePlaying()
    const range = $<HTMLInputElement>('input[type="range"]')!

    vi.advanceTimersByTime(2500)
    range.value = '20'
    range.dispatchEvent(new Event('input'))
    vi.advanceTimersByTime(5000) // 拖的期間不隱藏
    await flushPromises()
    expect(hidden(controls())).toBe(false)

    range.dispatchEvent(new Event('change'))
    vi.advanceTimersByTime(2900)
    await flushPromises()
    expect(hidden(controls())).toBe(false)
    vi.advanceTimersByTime(200)
    await flushPromises()
    expect(hidden(controls())).toBe(true)
  })

  it('手指還在畫面上（拖曳或縮放中）不隱藏，放開後重新計時', async () => {
    await mountLandscapePlaying()
    pointer('pointerdown', 1, 100, 100, 1000)
    pointer('pointermove', 1, 160, 100, 1100)
    vi.advanceTimersByTime(5000)
    await flushPromises()
    expect(hidden(controls())).toBe(false)

    pointer('pointerup', 1, 160, 100, 6100)
    vi.advanceTimersByTime(2900)
    await flushPromises()
    expect(hidden(controls())).toBe(false)
    vi.advanceTimersByTime(200)
    await flushPromises()
    expect(hidden(controls())).toBe(true)
  })

  it('載入失敗時介面與關閉按鈕一直顯示', async () => {
    media.overlay = true
    yt.state.fail = true
    await mount()
    vi.useFakeTimers()
    vi.advanceTimersByTime(10_000)
    await flushPromises()
    expect(hidden(header())).toBe(false)
    expect(document.body.textContent).toContain('無法播放這段影片')
  })

  it('直向播放中 3 秒沒操作：介面維持顯示', async () => {
    await mount()
    vi.useFakeTimers()
    ready()
    vi.advanceTimersByTime(10_000)
    await flushPromises()
    expect(hidden(controls())).toBe(false)
  })
})

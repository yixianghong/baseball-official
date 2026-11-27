// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import GameClips from '../../app/components/game/GameClips.vue'

/**
 * 比賽頁的片段：點縮圖直接開全畫面播放器（spec `game-clip-zoom`
 * 「點縮圖直接以全畫面播放器播放」「沒有播放就不載入播放器」）。
 */
const api = vi.hoisted(() => ({
  load: vi.fn(async () => ({
    Player: vi.fn(function () {
      return { destroy: vi.fn(), getCurrentTime: () => 0, getDuration: () => 0 }
    }),
    PlayerState: {},
  })),
}))

vi.mock('~/utils/youtube-player', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../app/utils/youtube-player')>()),
  loadYouTubeIframeApi: api.load,
}))

const clip = {
  inning: 3,
  half: 'top' as const,
  videoId: 'abc12345678',
  privacy: 'unlisted' as const,
  createdAt: '',
}

const mount = () => mountSuspended(GameClips, { props: { clips: [clip] }, attachTo: document.body })
const player = (c: Awaited<ReturnType<typeof mount>>) => c.findComponent({ name: 'GameClipZoom' })

beforeEach(() => vi.clearAllMocks())
afterEach(() => {
  document.body.innerHTML = ''
})

describe('點縮圖直接開全畫面播放器', () => {
  it('沒點之前不載入任何播放器', async () => {
    const component = await mount()
    expect(api.load).not.toHaveBeenCalled()
    expect(player(component).exists()).toBe(false)
    expect(document.body.querySelector('iframe')).toBeNull()
  })

  it('點縮圖就開播放器，標題是那個半局', async () => {
    const component = await mount()
    await component.find('button[aria-label="播放第 3 局上"]').trigger('click')
    await flushPromises()

    // Lazy 元件是另一個 chunk，要等它載入
    await vi.waitFor(() => expect(player(component).exists()).toBe(true))
    expect(player(component).props('videoId')).toBe('abc12345678')
    expect(player(component).props('title')).toBe('第 3 局上')
  })

  it('頁面上沒有內嵌的 YouTube 播放器，也沒有「放大看」這第二條路', async () => {
    const component = await mount()
    await component.find('button[aria-label="播放第 3 局上"]').trigger('click')
    await vi.waitFor(() => expect(player(component).exists()).toBe(true))

    // 縮圖還在原地，卡片裡沒有換成 iframe
    expect(component.find('li iframe').exists()).toBe(false)
    expect(component.find('li img').exists()).toBe(true)
    expect(component.text()).not.toContain('放大看')
  })

  it('關掉後播放器消失，焦點回到剛剛點的縮圖', async () => {
    const component = await mount()
    const thumb = component.find('button[aria-label="播放第 3 局上"]')
    await thumb.trigger('click')
    await vi.waitFor(() => expect(player(component).exists()).toBe(true))

    player(component).vm.$emit('close')
    await flushPromises()
    expect(player(component).exists()).toBe(false)
    expect(document.activeElement).toBe(thumb.element)
  })
})

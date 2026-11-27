<script setup lang="ts">
import type { GameClip } from '#shared/schemas/game'
import { clipThumbnailUrl, HALF_LABELS, visibleClips } from '#shared/schemas/game'
import { describeHalfInning, playsOf, type Play } from '#shared/schemas/play'

/**
 * 這一場的錄影片段（見 `docs/game-recording-plan.md`）。
 *
 * ## 只有縮圖，點了直接開全畫面播放器
 * 頁面上只畫縮圖，點下去開 `GameClipZoom`：佔滿視窗、可以兩指放大的播放器。
 * 曾經是兩段 —— 先在卡片裡用 YouTube 原生播放器播、播放中再按「放大看」——
 * 同一支影片有兩種播放器可選，操作不夠單純，所以改成只有一條路
 * （`openspec/changes/zoomable-youtube-player/design.md` 的 D7）。
 *
 * 一場最多十四段，頁面上一個 iframe 都不放，手機才撐得住；
 * 播放器的元件與 YouTube IFrame API 都是**第一次點縮圖才載入**。
 *
 * ## 為什麼有些片段不會出現
 * 透過 API 上傳的影片一律是私人的（未通過 YouTube 合規稽核的專案強制如此），
 * 管理者要手動改成公開。私人影片嵌進來只會顯示「無法播放」，而那是訪客
 * 看到的畫面 —— 所以 `visibleClips()` 直接把它們濾掉，寧可少一段也不要
 * 一個壞掉的播放器。
 */
const props = defineProps<{
  clips: GameClip[]
  /** 未開打／進行中說「片段」，已結束說「回放」—— 同一份資料，兩種說法。 */
  finished?: boolean
  /**
   * 這一場的逐打席紀錄。有的話，每一段底下會多一行那半局的賽況。
   *
   * 影片與打席共用 `(inning, half)` 這個身分，所以對得起來 ——
   * 不必另外存一個「這段影片對應哪些打席」的欄位。
   */
  plays?: Play[]
}>()

const clips = computed(() => visibleClips(props.clips))

/**
 * 每一段底下那一行賽況（「#24 三壘安打、#56 三振」）。
 *
 * 一面縮圖牆本來只有「第 3 局上」這種標題，點開之前看不出任何內容 ——
 * 有了這一行，訪客掃一眼就知道哪一段值得點。
 */
function summary(clip: GameClip): string {
  if (!props.plays?.length) return ''
  return describeHalfInning(playsOf(props.plays, clip.inning, clip.half))
}

/** 正在播的那一段。同時只有一個播放器。 */
const playing = ref<GameClip | null>(null)

/** 關掉播放器後焦點回到剛剛點的縮圖，鍵盤使用者才不會被丟回頁首。 */
let opener: HTMLElement | null = null

function play(clip: GameClip, event: MouseEvent) {
  opener = event.currentTarget as HTMLElement
  playing.value = clip
}

function close() {
  playing.value = null
  nextTick(() => opener?.focus())
}

function label(clip: GameClip): string {
  return `第 ${clip.inning} 局${HALF_LABELS[clip.half]}`
}
</script>

<template>
  <section v-if="clips.length" aria-labelledby="clips-heading">
    <h2 id="clips-heading" class="mb-4 text-fluid-xl font-bold">
      {{ finished ? '賽事回放' : '本場影片' }}
    </h2>

    <ul class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <li
        v-for="clip in clips"
        :key="clip.videoId"
        class="surface-card overflow-hidden rounded-xl border border-border bg-surface-raised"
      >
        <div class="relative aspect-video bg-ink">
          <button
            type="button"
            class="group absolute inset-0 size-full"
            :aria-label="`播放${label(clip)}`"
            @click="play(clip, $event)"
          >
            <!--
              縮圖用 `object-cover`：YouTube 的 hqdefault 是 4:3，直接放進
              16:9 的框會上下留黑邊。
            -->
            <img
              :src="clipThumbnailUrl(clip.videoId)"
              alt=""
              loading="lazy"
              class="size-full object-cover"
            />
            <span class="absolute inset-0 bg-ink/25 transition group-hover:bg-ink/10" />
            <span
              class="absolute top-1/2 left-1/2 flex size-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-danger text-white transition group-hover:scale-110"
            >
              <svg class="size-6" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path
                  d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z"
                />
              </svg>
            </span>
          </button>
        </div>

        <div class="px-4 py-3">
          <p class="font-bold">{{ label(clip) }}</p>
          <p v-if="summary(clip)" class="mt-1 text-fluid-sm text-content-muted">
            {{ summary(clip) }}
          </p>
        </div>
      </li>
    </ul>

    <!-- Lazy：播放器元件是第一次點縮圖才載入的獨立 chunk -->
    <LazyGameClipZoom
      v-if="playing"
      :video-id="playing.videoId"
      :title="label(playing)"
      @close="close"
    />
  </section>
</template>

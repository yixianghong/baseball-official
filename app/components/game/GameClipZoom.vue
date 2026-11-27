<script setup lang="ts">
import {
  clampView,
  CONTROLS_HIDE_MS,
  controlsVisible,
  formatClipTime,
  isTap,
  panView,
  pinchGeometry,
  pinchView,
  RESET_VIEW,
  ZOOM_LAYOUT,
  zoomTransform,
  type Point,
  type TouchSession,
  type ZoomView,
} from '~/utils/clip-zoom'
import {
  loadYouTubeIframeApi,
  YOUTUBE_NOCOOKIE_HOST,
  type YouTubePlayer,
} from '~/utils/youtube-player'

/**
 * 影片片段的全畫面播放器，可以兩指放大（spec `game-clip-zoom`，設計見
 * `openspec/changes/zoomable-youtube-player/design.md`）。
 *
 * ## 為什麼 iframe 是 1920×1080 再縮小
 * YouTube 依 iframe **內部**的視窗大小挑畫質。版面固定 1920×1080 才拿得到 1080p，
 * 使用者的放大只是「縮得比較少」—— 實測 iPhone PWA 放大到 4 倍仍是 1080p。
 * 把小 iframe 直接放大的話畫質停在 720p，放大只是放大模糊。
 *
 * ## 為什麼控制列是自己做的
 * 手勢層蓋在 iframe 上面（觸控一旦被 iframe 收走就拿不回來，沒辦法「多指才攔」），
 * 所以 YouTube 自己的按鈕點不到。播放、暫停、拖進度改由 IFrame API 驅動，
 * 控制列放在**變形容器外面**，放大到上限也不會被裁掉。
 *
 * ## 為什麼不是真的全螢幕
 * iPhone 不支援 `<video>` 以外元素的 Fullscreen API，所以這是一個 `fixed inset-0`
 * 的覆蓋層。返回鍵靠 `history.pushState` 一筆：只關掉播放器，不離開比賽頁。
 *
 * 比賽頁上沒有別的播放器 —— 點縮圖就是開這個（design D7），所以一律從頭播。
 *
 * ⚠️ 手勢層必須是 HTML 元素 —— Chrome 不理會 SVG 子元素上的 `touch-action`。
 */
const props = defineProps<{
  videoId: string
  /** 「第 3 局上」—— 標題與無障礙名稱。 */
  title: string
}>()

const emit = defineEmits<{ close: [] }>()

// ---- 播放器 ----

/** YouTube 的 PlayerState：1 = 播放中 */
const PLAYING = 1

const playerHost = ref<HTMLElement | null>(null)
const status = ref<'loading' | 'ready' | 'error'>('loading')
const playing = ref(false)
const currentTime = ref(0)
const duration = ref(0)
/** 拖進度條的期間不要讓輪詢把滑桿拉回去。 */
const seeking = ref(false)

let player: YouTubePlayer | null = null
let poll: ReturnType<typeof setInterval> | null = null

async function createPlayer() {
  status.value = 'loading'
  try {
    const YT = await loadYouTubeIframeApi()
    if (!playerHost.value) return
    player = new YT.Player(playerHost.value, {
      host: YOUTUBE_NOCOOKIE_HOST,
      videoId: props.videoId,
      width: '100%',
      height: '100%',
      playerVars: {
        autoplay: 1,
        rel: 0,
        playsinline: 1,
        enablejsapi: 1,
        origin: window.location.origin,
      },
      events: {
        onReady: () => {
          status.value = 'ready'
          syncTime()
        },
        onStateChange: (event) => {
          playing.value = event.data === PLAYING
        },
        onError: () => {
          status.value = 'error'
        },
      },
    })
    // IFrame API 沒有 timeupdate 事件，只能輪詢
    poll = setInterval(syncTime, 250)
  } catch {
    status.value = 'error'
  }
}

function syncTime() {
  if (!player || seeking.value) return
  currentTime.value = player.getCurrentTime() || 0
  duration.value = player.getDuration() || 0
}

function togglePlay() {
  if (!player) return
  if (playing.value) player.pauseVideo()
  else player.playVideo()
}

function onSeekInput(event: Event) {
  seeking.value = true
  markActive()
  currentTime.value = Number((event.target as HTMLInputElement).value)
}

function onSeekCommit(event: Event) {
  const seconds = Number((event.target as HTMLInputElement).value)
  currentTime.value = seconds
  player?.seekTo(seconds, true)
  seeking.value = false
  markActive()
}

// ---- 縮放與拖曳 ----

const stage = ref<HTMLElement | null>(null)
const size = ref({ width: 0, height: 0 })
const view = ref<ZoomView>({ ...RESET_VIEW })

const transform = computed(() => zoomTransform(view.value, size.value.width))

let resizeObserver: ResizeObserver | null = null

function measure() {
  if (!stage.value) return
  const rect = stage.value.getBoundingClientRect()
  size.value = { width: rect.width, height: rect.height }
  // 轉向或視窗改變大小時，原本的位移可能已經超出範圍
  view.value = clampView(view.value, size.value)
}

const pointers = new Map<number, Point>()
/** 手指還在畫面上（自動隱藏用）。`pointers` 是普通的 Map，不是響應式的，所以另外記。 */
const fingerDown = ref(false)
let gestureStart: { view: ZoomView; mid: Point; distance: number; count: number } | null = null

/**
 * 目前這一段觸碰（第一根手指按下到最後一根離開），放開時用來判斷是不是單點。
 * `origin` 是第一根手指按下的位置，`maxMove` 量的是離它最遠的距離。
 */
let session: (Omit<TouchSession, 'endTime'> & { origin: Point }) | null = null

function localPoint(event: PointerEvent): Point {
  const rect = stage.value!.getBoundingClientRect()
  return { x: event.clientX - rect.left, y: event.clientY - rect.top }
}

/** 以目前的手指重設基準。手指數改變時一定要重設，否則畫面會跳。 */
function resetGestureStart() {
  const points = [...pointers.values()]
  if (points.length === 0) {
    gestureStart = null
    return
  }
  const { mid, distance } =
    points.length >= 2 ? pinchGeometry(points[0]!, points[1]!) : { mid: points[0]!, distance: 0 }
  gestureStart = { view: { ...view.value }, mid, distance, count: points.length }
}

function onPointerDown(event: PointerEvent) {
  ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
  const point = localPoint(event)
  if (pointers.size === 0) {
    session = {
      maxPointers: 0,
      maxMove: 0,
      startTime: event.timeStamp,
      canceled: false,
      origin: point,
    }
  }
  pointers.set(event.pointerId, point)
  fingerDown.value = true
  markActive()
  if (session) session.maxPointers = Math.max(session.maxPointers, pointers.size)
  resetGestureStart()
}

function onPointerMove(event: PointerEvent) {
  if (!pointers.has(event.pointerId) || !gestureStart) return
  const moved = localPoint(event)
  pointers.set(event.pointerId, moved)
  if (session) {
    const distance = Math.hypot(moved.x - session.origin.x, moved.y - session.origin.y)
    session.maxMove = Math.max(session.maxMove, distance)
  }
  const points = [...pointers.values()]

  if (gestureStart.count >= 2 && points.length >= 2) {
    const { mid, distance } = pinchGeometry(points[0]!, points[1]!)
    view.value = pinchView(
      gestureStart.view,
      gestureStart.mid,
      gestureStart.distance,
      mid,
      distance,
      size.value,
    )
  } else if (points.length === 1) {
    const point = points[0]!
    view.value = panView(
      gestureStart.view,
      point.x - gestureStart.mid.x,
      point.y - gestureStart.mid.y,
      size.value,
    )
  }
}

/** `pointercancel` 也走這裡 —— 少了它，被瀏覽器接管的那根手指會永遠留在 Map 裡。 */
function onPointerEnd(event: PointerEvent) {
  if (session && event.type === 'pointercancel') session.canceled = true
  pointers.delete(event.pointerId)
  fingerDown.value = pointers.size > 0
  // 放開才重新開始計時 —— 縮放到一半介面消失，看起來像畫面跳了一下
  markActive()
  resetGestureStart()

  // 最後一根手指離開，這段觸碰結束
  if (pointers.size === 0 && session) {
    const ended = { ...session, endTime: event.timeStamp }
    session = null
    if (isTap(ended)) onTap()
  }
}

// ---- 手機橫向：介面疊在影片上，播放中自動隱藏 ----

/**
 * 「手機橫向」要同時看方向與高度：**桌機視窗幾乎永遠是橫向**，只看方向的話
 * 桌機也會進入疊加版面與自動隱藏（錄影頁踩過同一個坑，見 CLAUDE.md）。
 * 500px 涵蓋所有手機橫向（Pro Max 約 430px 高），又低於平板與桌機。
 */
const overlay = useMediaQuery('(orientation: landscape) and (max-height: 500px)')

/** 最近 `CONTROLS_HIDE_MS` 內有操作。一開始為 true：剛打開時介面要先看得到。 */
const recentlyActive = ref(true)
let hideTimer: ReturnType<typeof setTimeout> | null = null

/** 有操作就重新計時（重設而不是疊加計時器）。 */
function markActive() {
  recentlyActive.value = true
  if (hideTimer) clearTimeout(hideTimer)
  hideTimer = setTimeout(() => (recentlyActive.value = false), CONTROLS_HIDE_MS)
}

const showControls = computed(() =>
  controlsVisible({
    overlay: overlay.value,
    ready: status.value === 'ready',
    playing: playing.value,
    interacting: fingerDown.value || seeking.value,
    recentlyActive: recentlyActive.value,
  }),
)

// 開始播放（包括剛打開時的自動播放、暫停後繼續）時從頭計時 3 秒
watch(playing, (now) => {
  if (now) markActive()
})

// ---- 單點切換播放／暫停 ----

/** 畫面中央閃一下的圖示；`feedbackKey` 讓連點時動畫重新開始。 */
const feedback = ref<'play' | 'pause' | null>(null)
const feedbackKey = ref(0)
let feedbackTimer: ReturnType<typeof setTimeout> | null = null

/**
 * 載入中或失敗時不做事：那時畫面上蓋著狀態訊息，失敗時還有「關閉」按鈕。
 * 圖示依**送出的指令**顯示，不等 YouTube 的 `onStateChange` 回來 ——
 * 等回來那段延遲，正是這個回饋要蓋過去的。
 */
function onTap() {
  if (status.value !== 'ready') return
  feedback.value = playing.value ? 'pause' : 'play'
  feedbackKey.value++
  togglePlay()
  if (feedbackTimer) clearTimeout(feedbackTimer)
  feedbackTimer = setTimeout(() => (feedback.value = null), 500)
}

// ---- 開關與返回鍵 ----

const closeButton = ref<HTMLButtonElement | null>(null)
let pushedHistory = false
let previousOverflow = ''

/**
 * 關閉：如果歷史紀錄上那一筆還在，交給 `history.back()`，由 `popstate` 真正關掉 ——
 * 兩條路（按鈕、返回鍵）走同一個出口，歷史紀錄才不會多留一筆。
 */
function close() {
  if (pushedHistory && window.history.state?.clipZoom) {
    window.history.back()
    return
  }
  emit('close')
}

function onPopState() {
  pushedHistory = false
  emit('close')
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') close()
}

onMounted(async () => {
  // 展開 vue-router 自己的 state，它在 popstate 時要讀那幾個欄位
  window.history.pushState({ ...window.history.state, clipZoom: true }, '')
  pushedHistory = true
  window.addEventListener('popstate', onPopState)
  window.addEventListener('keydown', onKeydown)

  // 覆蓋層打開時鎖住底下的頁面，關掉後頁面停在原本的位置
  previousOverflow = document.documentElement.style.overflow
  document.documentElement.style.overflow = 'hidden'

  measure()
  if (stage.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(measure)
    resizeObserver.observe(stage.value)
  }

  closeButton.value?.focus()
  await createPlayer()
})

onBeforeUnmount(() => {
  window.removeEventListener('popstate', onPopState)
  window.removeEventListener('keydown', onKeydown)
  document.documentElement.style.overflow = previousOverflow
  resizeObserver?.disconnect()
  if (poll) clearInterval(poll)
  if (feedbackTimer) clearTimeout(feedbackTimer)
  if (hideTimer) clearTimeout(hideTimer)
  player?.destroy()
  player = null
})
</script>

<template>
  <Teleport to="body">
    <div
      role="dialog"
      aria-modal="true"
      :aria-label="`播放：${title}`"
      class="fixed inset-0 z-50 flex flex-col bg-black pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] text-white"
    >
      <!--
        手機橫向時標題列與控制列改為疊在影片上（絕對定位 + 漸層）。
        ⚠️ 絕對定位貼的是外框的邊，不會自己避開 safe area —— 橫向時瀏海在左右，
        所以位置要自己加上 env(safe-area-inset-*)。
        隱藏時除了淡出還要 inert：pointer-events 擋得住觸控，擋不住鍵盤 Tab。
      -->
      <div
        data-testid="zoom-header"
        class="flex items-center justify-between gap-3 px-4 py-2 transition-opacity duration-300"
        :class="[
          overlay
            ? 'absolute top-[env(safe-area-inset-top)] right-[env(safe-area-inset-right)] left-[env(safe-area-inset-left)] z-10 bg-linear-to-b from-black/70 to-transparent pb-6'
            : '',
          showControls ? '' : 'opacity-0',
        ]"
        :inert="!showControls"
      >
        <p class="font-bold">{{ title }}</p>
        <button
          ref="closeButton"
          type="button"
          class="rounded-full px-3 py-1.5 text-fluid-sm ring-1 ring-white/40"
          @click="close"
        >
          關閉
        </button>
      </div>

      <!--
        容器查詢：16:9 的框在直向時吃滿寬、橫向時吃滿高，
        用 aspect-ratio 加 max-height 的話，被高度限制住時比例會跑掉。
      -->
      <div class="flex min-h-0 flex-1 items-center justify-center [container-type:size]">
        <div
          ref="stage"
          data-testid="zoom-stage"
          class="relative aspect-video w-[min(100cqw,calc(100cqh*16/9))] overflow-hidden"
        >
          <div
            data-testid="zoom-layout"
            class="absolute top-0 left-0 origin-top-left"
            :style="{
              width: `${ZOOM_LAYOUT.width}px`,
              height: `${ZOOM_LAYOUT.height}px`,
              transform,
            }"
          >
            <div ref="playerHost" class="size-full" />
          </div>

          <!-- 手勢層：必須是 HTML 元素，touch-action 只設在它身上 -->
          <div
            data-testid="zoom-gesture"
            class="absolute inset-0 touch-none select-none"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerEnd"
            @pointercancel="onPointerEnd"
          />

          <!-- 單點的回饋：在變形容器外（不跟著縮放），不擋觸控 -->
          <span
            v-if="feedback"
            :key="feedbackKey"
            data-testid="zoom-tap-feedback"
            :data-icon="feedback"
            class="tap-feedback pointer-events-none absolute top-1/2 left-1/2 flex size-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/50"
            aria-hidden="true"
          >
            <svg v-if="feedback === 'pause'" class="size-7" viewBox="0 0 24 24" fill="currentColor">
              <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />
            </svg>
            <svg v-else class="size-7" viewBox="0 0 24 24" fill="currentColor">
              <path
                d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z"
              />
            </svg>
          </span>

          <div
            v-if="status !== 'ready'"
            class="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/80 p-4 text-center"
          >
            <template v-if="status === 'loading'">
              <p>播放器載入中…</p>
            </template>
            <template v-else>
              <p>無法播放這段影片，請檢查網路後再試一次。</p>
              <button
                type="button"
                class="rounded-full bg-white px-4 py-1.5 font-bold text-ink"
                @click="close"
              >
                關閉
              </button>
            </template>
          </div>
        </div>
      </div>

      <div
        data-testid="zoom-controls"
        class="flex items-center gap-3 px-4 py-3 transition-opacity duration-300"
        :class="[
          overlay
            ? 'absolute right-[env(safe-area-inset-right)] bottom-[env(safe-area-inset-bottom)] left-[env(safe-area-inset-left)] z-10 bg-linear-to-t from-black/70 to-transparent pt-6'
            : '',
          showControls ? '' : 'opacity-0',
        ]"
        :inert="!showControls"
        @pointerdown="markActive"
      >
        <button
          type="button"
          class="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/15"
          :aria-label="playing ? '暫停' : '播放'"
          :disabled="status !== 'ready'"
          @click="togglePlay"
        >
          <svg
            v-if="playing"
            class="size-5"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />
          </svg>
          <svg v-else class="size-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path
              d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z"
            />
          </svg>
        </button>

        <input
          type="range"
          aria-label="播放進度"
          class="min-w-0 flex-1 accent-white"
          min="0"
          :max="duration || 0"
          step="0.1"
          :value="currentTime"
          :disabled="status !== 'ready' || !duration"
          @input="onSeekInput"
          @change="onSeekCommit"
        />

        <span class="shrink-0 text-fluid-sm" data-testid="zoom-time">
          {{ formatClipTime(currentTime) }} / {{ formatClipTime(duration) }}
        </span>
      </div>

      <!-- 橫向時這一行會吃掉一整行影片的高度，資訊量又低，所以不顯示 -->
      <p v-if="!overlay" class="px-4 pb-2 text-center text-xs text-white/60">
        點一下暫停・兩指放大・單指拖曳
      </p>
    </div>
  </Teleport>
</template>

<style scoped>
/* 單點回饋：出現後 0.5 秒淡出並稍微放大，和一般影片 App 一樣 */
.tap-feedback {
  animation: tap-feedback 0.5s ease-out forwards;
}

/*
 * 只動 `scale`：置中用的 `-translate-*-1/2` 在 Tailwind v4 是獨立的 `translate`
 * 屬性，這裡再寫 `transform: translate(...)` 會位移兩次，圖示跑到右下角。
 */
@keyframes tap-feedback {
  from {
    opacity: 1;
    scale: 0.9;
  }
  to {
    opacity: 0;
    scale: 1.15;
  }
}

@media (prefers-reduced-motion: reduce) {
  .tap-feedback {
    animation-duration: 0.01s;
    animation-delay: 0.4s;
  }
}
</style>

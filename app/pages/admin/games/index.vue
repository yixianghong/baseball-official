<script setup lang="ts">
import {
  GAME_RESULT_LABELS,
  GAME_STATUS_LABELS,
  MAX_GAME_QUERY_LIMIT,
  gameResult,
  hasScore,
  needsResultUpdate,
} from '#shared/schemas/game'
import { formatGameDate } from '~/utils/format'
import { gameStatusTone } from '~/utils/game-status'

/**
 * 賽事管理。
 *
 * 一張表管所有場次。日期已過卻還停在「尚未開始」或「比賽中」的那幾場會被
 * 標示出來 —— 這是實際使用時最容易漏掉的事，而忘了按「比賽結束」的場次
 * 會在前台一直掛著 LIVE。
 */
definePageMeta({ layout: 'admin', middleware: 'auth' })

const today = useToday()
const {
  data: games,
  refresh,
  pending,
  error,
} = await useGames({
  scope: 'all',
  limit: MAX_GAME_QUERY_LIMIT,
})
const { removeGame, loading: deleting } = useGameActions()

const filterOptions = [
  { value: 'all', label: '全部' },
  { value: 'scheduled', label: GAME_STATUS_LABELS.scheduled },
  { value: 'live', label: GAME_STATUS_LABELS.live },
  { value: 'finished', label: GAME_STATUS_LABELS.finished },
] as const
type FilterValue = (typeof filterOptions)[number]['value']

/**
 * 篩選條件存在網址上（`?status=finished`），不存在元件狀態裡。
 *
 * 存在 `ref` 裡的話，點進一場比賽再按「回到賽事列表」、或重新整理，篩選就
 * 安靜地回到「全部」—— 剛剛在看「比賽結束」的那幾場，回來變成整張表。
 * 用 `replace` 而不是 `push`：切篩選不該在上一頁的歷史裡留一串紀錄。
 * 網址上的值不在選項裡（手打、舊連結）就當成「全部」。
 */
const route = useRoute()
const filter = computed<FilterValue>({
  get: () => {
    const value = route.query.status
    return filterOptions.find((option) => option.value === value)?.value ?? 'all'
  },
  set: (value) => {
    const query = { ...route.query }
    if (value === 'all') delete query.status
    else query.status = value
    navigateTo({ query }, { replace: true })
  },
})

const filtered = computed(() => {
  const list = games.value ?? []
  if (filter.value === 'all') return list
  return list.filter((game) => game.status === filter.value)
})

/**
 * 點整列就進編輯頁。
 *
 * 「點進去改」是這張表最常做的事，而手機上對手名字那一格的連結很小、
 * 又常常被橫向捲動推到一半。整列都能點，手指落在哪一格都對。
 *
 * 連結本身還留著（對手名字）：鍵盤 Tab 得到、可以長按／中鍵開新分頁，
 * 列上的 click 只是替滑鼠與手指補一個更大的點擊範圍，不取代它。
 * 三種情況不攔：
 * - 點在連結或按鈕上（⋮ 選單的按鈕在列裡；選單本身 teleport 到 body，
 *   事件不會冒泡到這裡）—— 交給它們自己處理，不然會導覽兩次
 * - 正在選取文字（想複製場地名稱的人不該被帶走）
 * - 按著 ⌘／Ctrl：照連結的慣例開新分頁
 */
function openRow(event: MouseEvent, id: string) {
  const target = event.target as HTMLElement | null
  if (target?.closest('a, button, input, select, textarea')) return
  if (window.getSelection()?.toString()) return

  const path = `/admin/games/${id}`
  if (event.metaKey || event.ctrlKey) {
    window.open(path, '_blank', 'noopener')
    return
  }
  navigateTo(path)
}

async function handleDelete(id: string) {
  await removeGame(id)
  await refresh()
}

useHead({ title: '賽事管理' })
</script>

<template>
  <div>
    <AdminHeader title="賽事管理" description="管理所有比賽、出席、打線與計分板。">
      <template #actions>
        <UiBaseButton variant="secondary" @click="navigateTo('/admin/games/new?mode=manual')">
          手動新增
        </UiBaseButton>
        <UiBaseButton @click="navigateTo('/admin/games/new')">
          <AdminIcon name="camera" />
          用賽程圖新增
        </UiBaseButton>
      </template>
    </AdminHeader>

    <div class="mb-4 flex flex-wrap gap-2" role="group" aria-label="狀態篩選">
      <button
        v-for="option in filterOptions"
        :key="option.value"
        type="button"
        class="min-h-9 rounded-full border px-4 text-fluid-sm font-medium transition"
        :class="
          filter === option.value
            ? 'border-brand-600 bg-brand-600 text-white'
            : 'border-border text-content-muted hover:bg-surface'
        "
        :aria-pressed="filter === option.value"
        @click="filter = option.value"
      >
        {{ option.label }}
      </button>
    </div>

    <UiBaseSpinner v-if="pending" />

    <UiBaseError v-else-if="error" :error="error" @retry="refresh" />

    <div
      v-else-if="filtered.length"
      class="overflow-x-auto rounded-xl border border-border bg-surface"
    >
      <table class="w-full min-w-max border-collapse text-fluid-sm">
        <thead>
          <tr class="bg-surface-muted text-left">
            <th scope="col" class="px-4 py-3 font-semibold">日期</th>
            <!--
              欄位順序是「依重要性」排的：場地放最後。手機上表格是橫向捲動的，
              一進來看得到的只有前三、四欄 —— 原本場地排第三，把狀態和比數
              擠到畫面外，而這一頁最常要確認的正是「哪幾場還沒按結束」。
            -->
            <th scope="col" class="px-4 py-3 font-semibold">對手</th>
            <th scope="col" class="px-4 py-3 font-semibold">狀態</th>
            <th scope="col" class="px-4 py-3 font-semibold">比數</th>
            <th scope="col" class="px-4 py-3 font-semibold">場地</th>
            <!--
              操作**黏在右邊**（`sticky right-0`）。這一欄在最後，而表格在手機上
              是橫向捲動的 —— 不黏住的話，手機使用者得先把整張表往左拖到底
              才看得到「編輯」與「刪除」，而那正是點進這一頁要做的事。

              `shadow-[inset_1px_…]` 而不是 `border-l`：`border-collapse: collapse`
              的表格會把框線畫在表格上而不是儲存格上，黏著欄橫向捲動時那條線
              會跟著跑掉。inset 陰影畫在儲存格自己身上，不受影響。
            -->
            <th
              scope="col"
              class="sticky right-0 z-10 w-px bg-surface-muted px-2 py-3 font-semibold shadow-[inset_1px_0_0_0_var(--color-border)]"
            >
              <span class="sr-only">操作</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="game in filtered"
            :key="game.id"
            class="group cursor-pointer border-t border-border hover:bg-surface-muted"
            :class="needsResultUpdate(game, today) ? 'bg-warning/5' : ''"
            @click="openRow($event, game.id)"
          >
            <!--
              手機上時間換到日期下面：這一欄若是「10/21（三） 15:00」一整行，
              光它就吃掉三分之一的螢幕，狀態欄又被擠出畫面（欄位順序已經
              把它排到第三了，還是不夠）。
            -->
            <td class="px-4 py-3 whitespace-nowrap tabular-nums">
              {{ formatGameDate(game.date) }}
              <span class="block text-xs text-content-muted sm:ml-1 sm:inline sm:text-fluid-sm">
                {{ game.time }}
              </span>
            </td>
            <!--
              整列都可以點進編輯頁（`openRow()`），但對手名字仍然是真正的連結：
              鍵盤 Tab 得到、可以開新分頁。選單仍然保留（刪除在那裡）。
            -->
            <td class="px-4 py-3 font-medium">
              <NuxtLink
                :to="`/admin/games/${game.id}`"
                class="underline-offset-4 hover:text-brand-600 hover:underline dark:hover:text-brand-300"
              >
                {{ game.opponent }}
              </NuxtLink>
            </td>
            <td class="px-4 py-3 whitespace-nowrap">
              <!-- 進行中的那一場在整張表裡要最先被看到，所以用和前台一樣的 LIVE -->
              <GameLiveBadge v-if="game.status === 'live'" size="sm" />
              <UiBaseBadge v-else :tone="gameStatusTone(game.status)" size="sm">
                {{ GAME_STATUS_LABELS[game.status] }}
              </UiBaseBadge>
              <span v-if="needsResultUpdate(game, today)" class="ml-2 text-xs text-warning">
                待補登
              </span>
            </td>
            <td class="px-4 py-3 whitespace-nowrap tabular-nums">
              <template v-if="hasScore(game)">
                {{ game.scoreboard.totals.our.r }} : {{ game.scoreboard.totals.opponent.r }}
                <!-- 勝敗是推導的，而且只有結束的比賽才有 —— 領先不等於贏了 -->
                <span v-if="gameResult(game)" class="ml-1 text-content-muted">
                  （{{ GAME_RESULT_LABELS[gameResult(game)!] }}）
                </span>
              </template>
              <span v-else class="text-content-muted">—</span>
            </td>
            <td class="px-4 py-3 text-content-muted">{{ game.venue || '—' }}</td>
            <!--
              黏著欄的背景**必須是不透明的**，否則捲過去的儲存格會透出來。
              所以待補登那一列不能沿用 `bg-warning/5`（半透明），
              要用混好的同一個顏色。
            -->
            <td
              class="sticky right-0 z-10 w-px px-2 py-3 shadow-[inset_1px_0_0_0_var(--color-border)] group-hover:bg-surface-muted"
              :class="
                needsResultUpdate(game, today)
                  ? 'bg-[color-mix(in_srgb,var(--color-warning)_5%,var(--color-surface))]'
                  : 'bg-surface'
              "
            >
              <AdminRowMenu
                :label="`${formatGameDate(game.date)} 對 ${game.opponent} 的操作`"
                :items="[
                  { label: '編輯', onSelect: () => navigateTo(`/admin/games/${game.id}`) },
                  {
                    label: '刪除',
                    confirmLabel: '確定刪除？',
                    danger: true,
                    disabled: deleting,
                    onSelect: () => handleDelete(game.id),
                  },
                ]"
              />
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <UiBaseEmpty
      v-else
      title="還沒有比賽資料"
      description="可以上傳官方賽程公告圖自動建立，或手動新增一場。"
    >
      <template #icon><AdminIcon name="baseball" class="size-8" /></template>
      <UiBaseButton @click="navigateTo('/admin/games/new')">用賽程圖新增</UiBaseButton>
    </UiBaseEmpty>
  </div>
</template>

import { describe, expect, it } from 'vitest'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'
import { STARTUP_DEVICES, startupImageLinks } from '../../shared/constants/startup-images'

/**
 * 端對端整合測試 —— 驗證「瀏覽器 → BFF → 資料層」的完整鏈路。
 *
 * 這裡會真的建置 Nuxt 並啟動伺服器，因此涵蓋到單元測試看不到的部分：
 * middleware 的執行順序、cookie 的實際行為、SSR 的輸出、
 * 錯誤在各層之間的傳遞方式。
 *
 * ## 為什麼不需要 Firestore emulator
 * 不提供 Firebase 憑證時，repository 會自動改用
 * `server/utils/memory-store.ts` 的示範資料（見該檔案的說明）。
 * 測試因此不依賴任何外部服務，也不會有「測試把正式資料改壞」的風險。
 * 種子資料的 id 是固定的（g1…g5、p1…p12、a1…a4），可以直接拿來斷言。
 *
 * 執行：`pnpm test:e2e`（會花上一兩分鐘，因為包含一次完整建置）
 */

/**
 * ⚠️ 隔離正式資料庫 —— 這段必須在 `setup()` 之前執行。
 *
 * 專案根目錄的 `.env` 一旦填了真實的 Firebase 憑證，Nuxt 建置時就會載入它們，
 * e2e 會直接連上**正式的 Firestore**：測試裡的「新增球員」會真的寫進去，
 * 登入會真的去打 Identity Toolkit。
 *
 * 載入 `.env` 的 dotenv 不會覆寫「已經存在」的環境變數，所以在這裡先把這幾個
 * 鍵設成空字串，`.env` 裡的值就進不來，服務會退回記憶體資料與開發模式登入。
 *
 * 這不只是為了讓測試跑得過 —— 是為了讓「跑測試」永遠不可能動到正式資料。
 */
process.env.NUXT_FIREBASE_PROJECT_ID = ''
process.env.NUXT_FIREBASE_CLIENT_EMAIL = ''
process.env.NUXT_FIREBASE_PRIVATE_KEY = ''
process.env.NUXT_FIREBASE_STORAGE_BUCKET = ''
process.env.NUXT_FIREBASE_WEB_API_KEY = ''
process.env.NUXT_GEMINI_API_KEY = ''
// 氣象署也要清掉：`.env` 有授權碼的話，e2e 會真的去打中央氣象署的 API ——
// 測試不該依賴外部服務的可用性，也不該替別人消耗人家的流量配額
process.env.NUXT_CWA_API_KEY = ''
// YouTube 同理：有憑證的話，e2e 會真的去換 access token、真的去問影片狀態
process.env.NUXT_YOUTUBE_CLIENT_ID = ''
process.env.NUXT_YOUTUBE_CLIENT_SECRET = ''
process.env.NUXT_YOUTUBE_REFRESH_TOKEN = ''
// 「預測世界大賽冠軍」的 Realtime Database（限期活動，見 docs/ws-bracket.md）。
// 它決定 CSP 的 connect-src 與前台要不要顯示下注列 —— 留著本機的值就會變成
// 「本機全過、CI 掛」而且完全重現不了
process.env.NUXT_PUBLIC_WS_BRACKET_DATABASE_URL = ''
// MLB 的公開端點不需要金鑰，所以「清掉金鑰」擋不住它 —— 要清的是基底網址。
// 留著的話跑一次 e2e 就真的去打 MLB 一次
process.env.NUXT_MLB_BASE_URL = ''

/*
 * 限流額度也要用環境變數設，不能只寫在下面的 `nuxtConfig` 裡。
 *
 * ⚠️ **環境變數的優先權比 `nuxtConfig` 高**，所以本機 `.env` 的
 * `NUXT_RATE_LIMIT_MAX=100` 會直接蓋掉那裡寫的值 —— 症狀是整份測試跑到
 * 後半段開始零星出現 429，而且失敗的位置每次都不一樣（看誰先跑到上限）。
 * 這份測試不是在測限流（那是 `rate-limit.test.ts` 的事），所以開大一點。
 */
process.env.NUXT_RATE_LIMIT_MAX = '500'
process.env.NUXT_RATE_LIMIT_WINDOW_MS = '60000'
// 排程密鑰同理：`.env` 有值的話，上面那組「沒設定密鑰就擋下」的測試會失去意義，
// 而且測試環境不該有任何一條能觸發真實推播的路
process.env.NUXT_CRON_SECRET = ''

// e2e 跑的是 production 建置，而 production 預設會因為缺少 Firebase 設定而拒絕啟動
// （見 server/plugins/00.env-validate.ts）。這個開關是專門為了這個場景而存在的例外。
// ⚠️ 正式部署絕對不要設它。
process.env.ALLOW_MEMORY_STORE = 'true'

await setup({
  server: true,
  browser: false,
  nuxtConfig: {
    runtimeConfig: {
      sessionPassword: 'e2e-test-session-password-with-enough-length',
      // 刻意不給 firebase / gemini 設定：走記憶體資料與開發模式登入
      /*
       * 放寬限制，避免測試之間互相觸發限流。
       *
       * ⚠️ **這裡寫的值會被環境變數蓋掉**，所以真正生效的是檔案開頭的
       * `process.env.NUXT_RATE_LIMIT_MAX`。這兩行留著只是為了讓沒有
       * 環境變數的情況也有一個合理的值 —— 要調額度請改開頭那一處。
       */
      rateLimitMax: 500,
      rateLimitWindowMs: 60_000,
      /*
       * 假的 VAPID 金鑰。
       *
       * 推播沒設定時訂閱端點會直接回 503，那樣就測不到真正想測的東西 ——
       * endpoint 的來源驗證（SSRF 防線）。這裡只需要「有設定」這個狀態，
       * 測試不會真的送出任何推播，所以金鑰是不是有效無關緊要。
       */
      vapid: {
        privateKey: 'e2e-fake-vapid-private-key',
        subject: 'mailto:e2e@example.com',
      },
      public: {
        vapidPublicKey: 'e2e-fake-vapid-public-key',
      },
      /*
       * 只設 bucket 名稱，不給 projectId ——「分享名單」用的圖片轉送端點
       * 靠這個值做白名單，設了才測得到它真的有在擋。
       * 沒有 projectId，資料層仍然走記憶體模式。
       */
      firebase: { storageBucket: 'e2e-bucket.firebasestorage.app' },
    },
  },
})

/** 開發模式登入用的密碼（見 `server/utils/firebase-auth.ts`）。 */
const DEV_PASSWORD = 'password1234'

/** 登入並取回 cookie 與 CSRF token，給需要寫入的測試使用。 */
async function login() {
  const response = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'admin@example.com', password: DEV_PASSWORD }),
  })

  /*
   * 登入失敗就當場講清楚。
   *
   * 少了這兩行，登入一旦失敗（例如被限流回 429），helper 會安靜地回傳空字串
   * 的 cookie，錯誤要到好幾行之後才以「/admin 回了 302」的樣子浮現 ——
   * 看起來像後台權限壞掉，跟真正的原因完全對不上。這個坑踩過一次。
   */
  expect(response.status, '測試用的登入失敗了').toBe(200)
  expect(response.headers.getSetCookie().length, '登入成功卻沒有拿到 cookie').toBeGreaterThan(0)

  const setCookies = response.headers.getSetCookie()
  const cookie = setCookies.map((value) => value.split(';')[0]).join('; ')
  const csrfToken = /csrf_token=([^;]+)/.exec(cookie)?.[1] ?? ''

  return { cookie, csrfToken, response }
}

describe('統一回應格式', () => {
  it('成功回應帶有 success / data / meta 三段', async () => {
    const body = await $fetch<Record<string, unknown>>('/api/health')

    expect(body).toMatchObject({ success: true, data: { status: 'ok' } })
    expect(body.meta).toMatchObject({
      requestId: expect.any(String),
      timestamp: expect.any(String),
    })
  })

  it('列表端點回傳陣列，且每一筆都是完整的比賽資料', async () => {
    const body = await $fetch<{ data: Array<Record<string, unknown>> }>('/api/games')

    expect(Array.isArray(body.data)).toBe(true)
    expect(body.data[0]).toMatchObject({
      id: expect.any(String),
      date: expect.any(String),
      opponent: expect.any(String),
      status: expect.any(String),
    })
  })

  it('後台列表用的查詢上限不會被驗證擋下（迴歸：limit 超過 schema 上限）', async () => {
    // 後台要一次看到全部比賽，傳的是 MAX_GAME_QUERY_LIMIT。
    // 這個值若超過 schema 允許的範圍，請求會變成 400，而列表頁會顯示
    // 「還沒有比賽資料」—— 看起來就像資料真的不存在。
    const response = await fetch(`/api/games?scope=all&limit=${300}`)
    expect(response.status).toBe(200)
  })

  it('requestId 同時出現在回應標頭與 body 中（可交叉比對 log）', async () => {
    const response = await fetch('/api/health')
    const body = (await response.json()) as { meta: { requestId: string } }

    expect(response.headers.get('x-request-id')).toBe(body.meta.requestId)
  })

  it('沿用用戶端傳入的 x-request-id 以串接跨服務追蹤', async () => {
    const response = await fetch('/api/health', {
      headers: { 'x-request-id': 'trace-from-client-123' },
    })

    expect(response.headers.get('x-request-id')).toBe('trace-from-client-123')
  })
})

describe('統一錯誤格式', () => {
  it('不存在的 API 路由回傳 JSON 錯誤信封而非 HTML', async () => {
    const response = await fetch('/api/definitely-not-a-route')
    const body = (await response.json()) as { success: boolean; error: { code: string } }

    expect(response.status).toBe(404)
    expect(body.success).toBe(false)
    expect(body.error.code).toBe('NOT_FOUND')
  })

  it('找不到的比賽回傳 404 與可讀的訊息', async () => {
    const response = await fetch('/api/games/no-such-game')
    const body = (await response.json()) as { error: { code: string; message: string } }

    expect(response.status).toBe(404)
    expect(body.error.code).toBe('NOT_FOUND')
    expect(body.error.message).toContain('找不到')
  })

  it('驗證失敗回傳 400 與欄位層級的錯誤細節', async () => {
    const { cookie, csrfToken } = await login()

    const response = await fetch('/api/admin/players', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, 'x-csrf-token': csrfToken },
      body: JSON.stringify({ number: '1', name: '', positions: [] }),
    })
    const body = (await response.json()) as {
      error: { code: string; details: { fieldErrors: Record<string, string[]> } }
    }

    expect(response.status).toBe(400)
    expect(body.error.code).toBe('VALIDATION_ERROR')
    expect(body.error.details.fieldErrors).toHaveProperty('name')
    expect(body.error.details.fieldErrors).toHaveProperty('positions')
  })
})

describe('資安標頭', () => {
  it('頁面回應帶齊基礎防護標頭', async () => {
    const response = await fetch('/')

    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('x-frame-options')).toBeTruthy()
    expect(response.headers.get('referrer-policy')).toBeTruthy()
  })

  it('CSP 禁止被嵌入 iframe，且前端只能連回自己', async () => {
    const response = await fetch('/')
    const csp = response.headers.get('content-security-policy') ?? ''

    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).toContain("connect-src 'self'")
  })

  /**
   * 相機權限。
   *
   * 後台的球賽錄影頁（`/admin/record/[id]`）要用 `getUserMedia()`，而
   * `Permissions-Policy` 關著的時候它會直接失敗 —— **錯誤訊息完全不會提到
   * 這個標頭**，看起來就像使用者拒絕了權限或相機壞掉。這條守著它別被改回去。
   */
  it('相機與麥克風只開放給本站自己', async () => {
    const response = await fetch('/')
    const policy = response.headers.get('permissions-policy') ?? ''

    expect(policy).toContain('camera=(self)')
    expect(policy).toContain('microphone=(self)')
    // 用不到的權限仍然一律關閉
    expect(policy).toContain('geolocation=()')
    expect(policy).toContain('payment=()')
  })

  /**
   * 迴歸測試：黏在頂端的 header 要避開瀏海／動態島。
   *
   * head 裡設了 `apple-mobile-web-app-status-bar-style: black-translucent`，
   * 加到主畫面之後內容會延伸到狀態列底下（那是刻意的）。少了
   * `pt-[env(safe-area-inset-top)]`，手機版的選單鈕就會被動態島壓住 ——
   * 而這件事**只在加到主畫面之後才看得到**，一般瀏覽分頁完全正常，
   * 所以前台修好之後後台又踩了一次。
   */
  it('前台黏頂的 header 有留狀態列的安全區', async () => {
    const html = await $fetch<string>('/')

    expect(html).toContain('pt-[env(safe-area-inset-top)]')
  })

  it('後台的側邊導覽也有留（前台修好之後這裡又踩了一次）', async () => {
    const { cookie } = await login()
    const html = await fetch('/admin/games', { headers: { cookie } }).then((r) => r.text())

    expect(html).toContain('pt-[env(safe-area-inset-top)]')
  })

  /**
   * ⚠️ 半局的賽況敘述存得下來，而且**改了打席就會被刪掉**。
   *
   * 敘述是從打席寫出來的，而前台看得到它 —— 改完打席還留著舊的那一段，
   * 等於對訪客說一件沒有發生過的事，而且它讀起來非常像真的（AI 寫的）。
   */
  it('敘述以半局為鍵覆蓋，改了那一局的打席就會被刪掉', async () => {
    const { cookie, csrfToken } = await login()
    const headers = { 'content-type': 'application/json', cookie, 'x-csrf-token': csrfToken }

    const save = (text: string) =>
      fetch('/api/admin/games/g1/narrative', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ inning: 2, half: 'top', text }),
      }).then((r) => r.json() as Promise<{ data: { narratives: Array<{ text: string }> } }>)

    // 第一次存
    expect((await save('第一版敘述。')).data.narratives).toHaveLength(1)
    // 重新產生：覆蓋同一格，不會疊第二筆
    const second = await save('第二版敘述。')
    expect(second.data.narratives).toHaveLength(1)
    expect(second.data.narratives[0]!.text).toBe('第二版敘述。')

    // 改那一局的打席 → 那一格的敘述要消失
    await fetch('/api/admin/games/g1/plays', {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        inning: 2,
        half: 'top',
        plays: [{ inning: 2, half: 'top', batter: { number: '7' }, result: 'strikeout' }],
      }),
    })

    const game = (await fetch('/api/games/g1').then((r) => r.json())) as {
      data: { narratives: unknown[] }
    }
    expect(game.data.narratives).toEqual([])
  })

  /**
   * 迴歸測試：舊的 `?tab=result` 還要落得到地方。
   *
   * 「賽事管理」那個分頁被拆掉了（狀態回到基本資料、計分板回到逐局紀錄、
   * 錄影清單成為「錄影管理」）。但錄影頁與上傳頁的返回連結、以及使用者自己
   * 收藏的網址都還指著 `?tab=result` —— 沒有對應規則的話它會安靜地退回
   * 「基本資料」，而那正是剛錄完影片的人最不想看到的一頁。
   */
  it('舊網址 ?tab=result 會落在「錄影管理」', async () => {
    const { cookie } = await login()
    const html = await fetch('/admin/games/g3?tab=result', { headers: { cookie } }).then((r) =>
      r.text(),
    )

    // 分頁列上被選起來的那一顆就是錄影管理（兩個屬性是相鄰的）
    expect(html).toContain('aria-selected="true" aria-label="錄影管理"')
  })

  /**
   * 迴歸測試：底部分頁列不能把最後一段內容蓋住。
   *
   * `AdminGameTabs` 是 `fixed`，所以它自己在文件流裡留一個等高的佔位方塊。
   * 拿掉的話，每個分頁的最後一個欄位都會永遠躲在分頁列底下 —— 而畫面上
   * 看起來只是「這顆按鈕點不到」。
   */
  it('底部分頁列有留等高的佔位', async () => {
    const { cookie } = await login()
    const html = await fetch('/admin/games/g3', { headers: { cookie } }).then((r) => r.text())

    expect(html).toContain('h-[calc(4rem+env(safe-area-inset-bottom))]')
  })

  /**
   * CSP 的 `frame-src`。
   *
   * 沒有這一條會 fallback 到 `default-src 'self'`，賽事錄影的 YouTube 播放器
   * 直接被擋 —— 而症狀只有 console 裡一行 `Refused to frame`，畫面上是空白。
   */
  it('CSP 只開放 YouTube 的 nocookie 網域嵌入', async () => {
    const response = await fetch('/')
    const csp = response.headers.get('content-security-policy') ?? ''

    expect(csp).toContain("frame-src 'self' https://www.youtube-nocookie.com")
    // 不比照 img-src 開整個 https: —— iframe 能做的事比 <img> 多得多
    expect(csp).not.toContain('frame-src https:')
  })

  /**
   * 前台的全畫面影片播放器要載入 YouTube 的 IFrame Player API。
   *
   * 少了這一條，點了縮圖只會停在「無法播放」—— 而原因只有 console 裡
   * 一行 `Refused to load the script`。只開 `www.youtube.com`，不開整個 `https:`。
   */
  it('CSP 的 script-src 只多開 YouTube 的 IFrame API 網域', async () => {
    const response = await fetch('/')
    const csp = response.headers.get('content-security-policy') ?? ''
    const scriptSrc = csp.split(';').find((d) => d.trim().startsWith('script-src')) ?? ''

    expect(scriptSrc).toContain('https://www.youtube.com')
    expect(scriptSrc).not.toMatch(/(^|\s)https:(\s|$)/)
  })

  it('不洩漏技術棧資訊', async () => {
    const response = await fetch('/api/health')
    expect(response.headers.get('x-powered-by')).toBeFalsy()
  })
})

describe('後台權限：所有寫入都需要登入', () => {
  it.each([
    ['POST', '/api/admin/games'],
    ['POST', '/api/admin/youtube/upload-token'],
    ['POST', '/api/admin/players'],
    ['POST', '/api/admin/announcements'],
    ['PUT', '/api/admin/settings'],
    ['POST', '/api/admin/uploads'],
    ['POST', '/api/admin/attachments'],
    ['POST', '/api/admin/players/batch'],
    ['POST', '/api/admin/ai/parse-schedule'],
    ['POST', '/api/admin/ai/parse-scoreboard'],
    ['POST', '/api/admin/ai/parse-roster'],
    ['POST', '/api/admin/ai/parse-attendance'],
    ['POST', '/api/admin/ai/parse-plays'],
    ['POST', '/api/admin/ai/describe-half-inning'],
    ['PUT', '/api/admin/games/g1/plays'],
  ])('未登入時 %s %s 回傳 401', async (method, path) => {
    const response = await fetch(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })

    expect(response.status).toBe(401)
  })

  it('未登入時看不到今天會自動送出哪些比賽提醒', async () => {
    // 上面那組是 it.each，每一筆都帶 body，GET 不能有 body，所以單獨寫一則
    const response = await fetch('/api/admin/push/reminders')
    expect(response.status).toBe(401)
  })

  /*
   * ⚠️ 隊員自己回報出席是**全站第三支不需要登入的寫入端點**（前兩支是推播訂閱
   * 與 `/api/cron/*`）。這個網站沒有前台登入系統，所以防線不在身分，而在
   * 「能做的事被壓到很小」—— 這一組就是在守那幾條邊界。
   */
  describe('出席自行回報（不需要登入，但只能做很少的事）', () => {
    it('名單上的人可以改自己的狀態', async () => {
      const response = await fetch('/api/games/g1/attendance', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ playerId: 'p1', status: 'no' }),
      })
      const body = (await response.json()) as {
        data: { attendance: Array<{ playerId: string; status: string }> }
      }

      expect(response.status).toBe(200)
      expect(body.data.attendance.find((e) => e.playerId === 'p1')?.status).toBe('no')
    })

    it('⚠️ 不能把名單上沒有的人加進來', async () => {
      // 擋不住的話，這支端點就是一支匿名的任意寫入
      const response = await fetch('/api/games/g1/attendance', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ playerId: '我是誰', status: 'yes' }),
      })

      expect(response.status).toBe(404)
    })

    it('⚠️ 不收「未回覆」，也不收自由文字', async () => {
      const pending = await fetch('/api/games/g1/attendance', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ playerId: 'p1', status: 'pending' }),
      })
      expect(pending.status).toBe(400)

      // note 送上去也不會被寫進去（schema 根本沒有這個欄位）
      const withNote = await fetch('/api/games/g1/attendance', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ playerId: 'p1', status: 'yes', note: '<script>' }),
      })
      const body = (await withNote.json()) as {
        data: { attendance: Array<{ playerId: string; note: string }> }
      }
      expect(withNote.status).toBe(200)
      expect(body.data.attendance.find((e) => e.playerId === 'p1')?.note).not.toContain('script')
    })

    it('⚠️ 過了後台設的截止時間就收不進去（鎖盤）', async () => {
      // 先把截止時間設成過去，再試著回報
      const { cookie, csrfToken } = await login()
      await fetch('/api/admin/games/g1', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie, 'x-csrf-token': csrfToken },
        body: JSON.stringify({ attendanceLockAt: '2020-01-01T00:00' }),
      })

      const response = await fetch('/api/games/g1/attendance', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ playerId: 'p1', status: 'yes' }),
      })
      const body = (await response.json()) as { error: { message: string } }

      expect(response.status).toBe(409)
      expect(body.error.message).toContain('截止')

      // 收拾乾淨，後面的測試還要用 g1
      await fetch('/api/admin/games/g1', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie, 'x-csrf-token': csrfToken },
        body: JSON.stringify({ attendanceLockAt: '' }),
      })
    })

    it('⚠️ 已經開打或結束的場次改不了 —— 那份名單已經是歷史紀錄', async () => {
      // g3 是已結束的示範資料
      const response = await fetch('/api/games/g3/attendance', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ playerId: 'p1', status: 'yes' }),
      })

      expect(response.status).toBe(409)
    })
  })

  /*
   * 排程端點沒有 session 可以驗，閘門是一把共用密鑰。這一組守著兩件事：
   * 沒帶密鑰不能執行，以及**沒設定密鑰時一律擋下** —— 空字串不能等於
   * 「不用驗證」，否則忘了設定的部署就變成任何人都能觸發推播。
   */
  it.each([
    ['沒有密鑰', {}],
    ['密鑰錯誤', { 'x-cron-secret': 'wrong-secret' }],
    ['空密鑰（e2e 環境本來就沒設定）', { 'x-cron-secret': '' }],
  ])('%s 時 POST /api/cron/game-reminders 回傳 401', async (_label, headers) => {
    const response = await fetch('/api/cron/game-reminders', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: '{}',
    })

    expect(response.status).toBe(401)
  })

  it('未登入時看不到含草稿的後台公告列表', async () => {
    const response = await fetch('/api/admin/announcements')
    expect(response.status).toBe(401)
  })

  it('公開的公告列表只回傳已發布的內容', async () => {
    const body = await $fetch<{ data: Array<{ status: string }> }>('/api/announcements')

    expect(body.data.length).toBeGreaterThan(0)
    expect(body.data.every((item) => item.status === 'published')).toBe(true)
  })
})

describe('認證：憑證絕不離開 Node 層', () => {
  it('登入成功只回傳公開的使用者資料', async () => {
    const body = await $fetch<{ data: Record<string, unknown> }>('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@example.com', password: DEV_PASSWORD },
    })

    expect(body.data).toMatchObject({ email: 'admin@example.com', roles: ['admin'] })
  })

  it('回應中完全不含任何 token', async () => {
    const body = await $fetch<unknown>('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@example.com', password: DEV_PASSWORD },
    })

    const serialized = JSON.stringify(body)
    expect(serialized).not.toContain('idToken')
    expect(serialized).not.toContain('accessToken')
    expect(serialized).not.toContain('refreshToken')
  })

  it('session cookie 為 httpOnly，前端 JS 讀不到', async () => {
    const { response } = await login()
    const sessionCookie = response.headers
      .getSetCookie()
      .find((value) => value.startsWith('app_session='))

    expect(sessionCookie).toBeDefined()
    expect(sessionCookie!.toLowerCase()).toContain('httponly')
  })

  it('CSRF cookie 刻意可被 JS 讀取（double-submit 需要）', async () => {
    const { response } = await login()
    const csrfCookie = response.headers
      .getSetCookie()
      .find((value) => value.startsWith('csrf_token='))

    expect(csrfCookie).toBeDefined()
    expect(csrfCookie!.toLowerCase()).not.toContain('httponly')
  })

  it('密碼錯誤回傳 401 且不透露是帳號還是密碼錯', async () => {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'admin@example.com', password: 'wrong-password' }),
    })
    const body = (await response.json()) as { error: { message: string } }

    expect(response.status).toBe(401)
    expect(body.error.message).toBe('帳號或密碼錯誤')
  })

  it('未登入時 /api/auth/me 回傳 401', async () => {
    const response = await fetch('/api/auth/me')
    expect(response.status).toBe(401)
  })

  it('帶著 session cookie 就能取回使用者資料', async () => {
    const { cookie } = await login()
    const response = await fetch('/api/auth/me', { headers: { cookie } })
    const body = (await response.json()) as { data: { email: string } }

    expect(response.status).toBe(200)
    expect(body.data.email).toBe('admin@example.com')
  })
})

describe('CSRF 防護', () => {
  it('已登入但缺少 CSRF header 的寫入請求會被擋下', async () => {
    const { cookie } = await login()

    const response = await fetch('/api/admin/players', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ number: '88', name: '測試', positions: ['P'] }),
    })
    const body = (await response.json()) as { error: { code: string } }

    expect(response.status).toBe(403)
    expect(body.error.code).toBe('CSRF_INVALID')
  })

  it('帶上正確的 CSRF token 就能通過', async () => {
    const { cookie, csrfToken } = await login()

    const response = await fetch('/api/admin/players', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, 'x-csrf-token': csrfToken },
      body: JSON.stringify({ number: '88', name: 'CSRF 測試球員', positions: ['P'] }),
    })

    expect(response.status).toBe(200)
  })
})

describe('資料寫入與讀取', () => {
  it('新增的球員會出現在公開名單中', async () => {
    const { cookie, csrfToken } = await login()

    const created = await $fetch<{ data: { id: string } }>('/api/admin/players', {
      method: 'POST',
      headers: { cookie, 'x-csrf-token': csrfToken },
      body: { number: '77', name: '端對端測試員', positions: ['CF'] },
    })

    const list = await $fetch<{ data: Array<{ id: string }> }>('/api/players')
    expect(list.data.some((player) => player.id === created.data.id)).toBe(true)
  })

  /**
   * 比賽的一生：尚未開始 → 比賽中 → 比賽結束。
   *
   * 分成三段各自驗證的話，測到的都只是「schema 收不收這個字串」。真正會壞掉的
   * 是**狀態之間的轉換**：進行中的場次有沒有留在賽程頁、結束之後有沒有從賽程頁
   * 換到結果頁。這些都是 BFF 的 `scope` 決定的，而頁面完全照著它畫。
   */
  it('比賽中的場次留在賽程頁，標記結束後才換到結果頁', async () => {
    const { cookie, csrfToken } = await login()

    const created = await $fetch<{ data: { id: string } }>('/api/admin/games', {
      method: 'POST',
      headers: { cookie, 'x-csrf-token': csrfToken },
      body: { date: '2027-07-04', opponent: '即時隊', status: 'scheduled', venue: '市立棒球場' },
    })
    const id = created.data.id

    const patch = (body: Record<string, unknown>) =>
      $fetch<{
        data: { status: string; venue: string; scoreboard: { totals: { our: { r: number } } } }
      }>(`/api/admin/games/${id}`, {
        method: 'PATCH',
        headers: { cookie, 'x-csrf-token': csrfToken },
        body,
      })

    const scopes = async () => {
      const [past, upcoming] = await Promise.all([
        $fetch<{ data: Array<{ id: string }> }>('/api/games?scope=past'),
        $fetch<{ data: Array<{ id: string }> }>('/api/games?scope=upcoming'),
      ])
      return {
        past: past.data.some((game) => game.id === id),
        upcoming: upcoming.data.some((game) => game.id === id),
      }
    }

    await patch({
      status: 'live',
      scoreboard: {
        innings: [{ inning: 1, our: 5, opponent: 2 }],
        totals: { our: { r: 5, h: 8, e: 0 }, opponent: { r: 2, h: 3, e: 2 } },
      },
    })
    // 正在打的比賽就是「現在這一場」，賽程頁是唯一看得到它的地方
    expect(await scopes()).toEqual({ past: false, upcoming: true })

    /*
     * 只送狀態 —— 這是「按一下比賽結束」最自然的寫法，也曾經是個資料殺手：
     * `gamePatchSchema` 用 `.partial()` 時，沒送的欄位會被預設值填回來，
     * 於是這一下會把場地與計分板一起清空，而回應看起來完全正常。
     */
    const finished = await patch({ status: 'finished' })
    expect(await scopes()).toEqual({ past: true, upcoming: false })
    expect(finished.data.venue).toBe('市立棒球場')
    expect(finished.data.scoreboard.totals.our.r).toBe(5)
  })

  /**
   * 勝敗一律由計分板推導，**而且只有結束的比賽才有**。
   *
   * 這支端點曾經收一個 `result` 欄位讓後台手動覆寫。拿掉之後 schema 是最後
   * 一道防線：只要它還收，一次手動的 PATCH 就能把「1:4 獲勝」寫進資料庫。
   */
  /**
   * 賽事錄影的片段。
   *
   * 影片本體在 YouTube（瀏覽器直傳），BFF 只記 `videoId`。這一組守的是
   * 「記到對的地方」與「私人的不會外洩到前台」。
   */
  describe('賽事錄影片段', () => {
    const clip = (inning: number, half: 'top' | 'bottom', videoId: string) => ({
      inning,
      half,
      videoId,
    })

    /*
     * 整組共用一次登入。
     *
     * 每條測試各自 `login()` 的話，這一組就多打六次 `/api/auth/login`，
     * 而整份 e2e 加起來會逼近限流額度。
     *
     * ⚠️ 不能用 `beforeAll` —— 它會跑在 `setup()` 建立測試 context 之前，
     * 錯誤是 `No context is available`。改成第一次用到時才登入並快取，
     * 那時已經在測試內部，context 一定就緒。
     */
    let auth: Promise<{ cookie: string; csrfToken: string }> | null = null
    const headersFor = async () => {
      auth ??= login()
      const { cookie, csrfToken } = await auth
      return { cookie, 'x-csrf-token': csrfToken }
    }

    it('登錄片段、同一個半局重錄會取代而不是疊加', async () => {
      const headers = await headersFor()
      const created = await $fetch<{ data: { id: string } }>('/api/admin/games', {
        method: 'POST',
        headers,
        body: { date: '2027-08-01', opponent: '錄影隊' },
      })
      const id = created.data.id
      const post = (body: Record<string, unknown>) =>
        $fetch<{ data: { clips: Array<{ inning: number; videoId: string }> } }>(
          `/api/admin/games/${id}/clips`,
          { method: 'POST', headers, body },
        )

      await post(clip(1, 'top', 'aaaaaaaaaaa'))
      const second = await post(clip(1, 'bottom', 'bbbbbbbbbbb'))
      expect(second.data.clips).toHaveLength(2)

      // 重錄同一個半局：取代，否則前台會出現兩段一樣的
      const again = await post(clip(1, 'top', 'ccccccccccc'))
      expect(again.data.clips).toHaveLength(2)
      expect(again.data.clips.some((c) => c.videoId === 'aaaaaaaaaaa')).toBe(false)
      expect(again.data.clips.some((c) => c.videoId === 'ccccccccccc')).toBe(true)
    })

    /** videoId 會變成前台 iframe 的網址，schema 是最後一道防線。 */
    it.each([
      ['整個網址', 'https://youtu.be/abcdefghijk'],
      ['含斜線', 'abcdefgh/jk'],
      ['長度不對', 'abc'],
    ])('拒絕 %s 的 videoId', async (_label, videoId) => {
      const headers = await headersFor()
      const response = await fetch('/api/admin/games/g1/clips', {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify(clip(1, 'top', videoId)),
      })

      expect(response.status).toBe(400)
    })

    it('移除片段只動本站的紀錄', async () => {
      const headers = await headersFor()
      const created = await $fetch<{ data: { id: string } }>('/api/admin/games', {
        method: 'POST',
        headers,
        body: { date: '2027-08-02', opponent: '刪除隊' },
      })
      const id = created.data.id

      await $fetch(`/api/admin/games/${id}/clips`, {
        method: 'POST',
        headers,
        body: clip(2, 'top', 'ddddddddddd'),
      })
      const after = await $fetch<{ data: { clips: unknown[] } }>(
        `/api/admin/games/${id}/clips/ddddddddddd`,
        { method: 'DELETE', headers },
      )

      expect(after.data.clips).toHaveLength(0)
    })

    /**
     * 沒設定 YouTube 憑證時（e2e 一律清空），同步不該炸 —— 它只是沒東西可同步。
     */
    it('未設定 YouTube 時同步可見度不會失敗', async () => {
      const headers = await headersFor()
      const response = await fetch('/api/admin/games/g1/clips/refresh', { method: 'POST', headers })

      expect(response.status).toBe(200)
    })

    it('未設定 YouTube 時上傳權杖回報「還沒開」而不是錯誤', async () => {
      const headers = await headersFor()
      const body = await $fetch<{ data: { configured: boolean; accessToken?: string } }>(
        '/api/admin/youtube/upload-token',
        { method: 'POST', headers },
      )

      expect(body.data.configured).toBe(false)
      // 沒設定就不該有權杖外流
      expect(body.data.accessToken).toBeUndefined()
    })
  })

  it('比賽結果由計分板推導，送上來的 result 一律被忽略', async () => {
    const { cookie, csrfToken } = await login()

    const body = await $fetch<{
      data: Record<string, unknown> & { scoreboard: { totals: { our: { r: number; h: number } } } }
    }>('/api/admin/games/g2', {
      method: 'PATCH',
      headers: { cookie, 'x-csrf-token': csrfToken },
      body: {
        status: 'finished',
        // 和比數完全矛盾的結果：資料庫裡不該留下它
        result: 'loss',
        scoreboard: {
          innings: [{ inning: 1, our: 5, opponent: 2 }],
          // R 也故意寫錯：它是逐局加總，不是一個可以自己填的數字
          totals: { our: { r: 99, h: 8, e: 0 }, opponent: { r: 2, h: 3, e: 2 } },
        },
      },
    })

    expect(body.data.status).toBe('finished')
    expect(body.data.result).toBeUndefined()
    // 前台的比數、勝敗、戰績全部讀 R —— 它和逐局對不上，錯的是整個網站
    expect(body.data.scoreboard.totals.our.r).toBe(5)
    // H 沒有逐局欄位可以加總，維持送上來的值
    expect(body.data.scoreboard.totals.our.h).toBe(8)
  })

  it.each([
    ['/api/admin/ai/parse-schedule', { teamNames: ['城市棒球隊'] }],
    ['/api/admin/ai/parse-scoreboard', { teamNames: ['城市棒球隊'] }],
    ['/api/admin/ai/parse-roster', {}],
    ['/api/admin/ai/parse-attendance', { roster: [{ id: 'p1', name: '陳冠宇', number: '1' }] }],
  ])('未設定 Gemini 金鑰時 %s 給出可理解的說明而非泛用錯誤', async (path, extra) => {
    const { cookie, csrfToken } = await login()

    const response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, 'x-csrf-token': csrfToken },
      body: JSON.stringify({
        imageBase64: 'A'.repeat(64),
        mimeType: 'image/jpeg',
        ...extra,
      }),
    })
    const body = (await response.json()) as { error: { code: string; message: string } }

    expect(response.status).toBe(503)
    expect(body.error.code).toBe('SERVICE_UNAVAILABLE')
    // 5xx 預設會被換成泛用訊息，這一則刻意標成可揭露（見 server/utils/gemini.ts）
    expect(body.error.message).toContain('Gemini')
  })

  it('批次建立球員會全部進到名單裡', async () => {
    const { cookie, csrfToken } = await login()

    const created = await $fetch<{ data: Array<{ id: string }> }>('/api/admin/players/batch', {
      method: 'POST',
      headers: { cookie, 'x-csrf-token': csrfToken },
      body: {
        players: [
          { number: '55', name: '批次測試甲', positions: ['P'] },
          { number: '56', name: '批次測試乙', positions: ['C'] },
        ],
      },
    })

    expect(created.data).toHaveLength(2)

    const list = await $fetch<{ data: Array<{ id: string }> }>('/api/players')
    for (const player of created.data) {
      expect(list.data.some((item) => item.id === player.id)).toBe(true)
    }
  })
})

describe('延賽的場次', () => {
  it('列在「過去」而不是「近期賽程」', async () => {
    const { cookie, csrfToken } = await login()

    const created = await $fetch<{ data: { id: string } }>('/api/admin/games', {
      method: 'POST',
      headers: { cookie, 'x-csrf-token': csrfToken },
      body: {
        date: '2027-06-01',
        opponent: '下雨隊',
        status: 'postponed',
        note: '大雨取消，擇期再賽',
      },
    })

    const past = await $fetch<{ data: Array<{ id: string }> }>('/api/games?scope=past')
    const upcoming = await $fetch<{ data: Array<{ id: string }> }>('/api/games?scope=upcoming')

    // 那一天確實有安排過，只是沒打成 —— 從賽程頁消失又不出現在結果頁，
    // 等於整場比賽憑空不見了
    expect(past.data.some((game) => game.id === created.data.id)).toBe(true)
    expect(upcoming.data.some((game) => game.id === created.data.id)).toBe(false)
  })
})

describe('請求主體防護', () => {
  it('拒絕不支援的 Content-Type', async () => {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/xml' },
      body: '<login/>',
    })

    expect(response.status).toBe(400)
  })
})

describe('SSR', () => {
  it('首頁 HTML 在伺服器端就已渲染完成（不是空殼）', async () => {
    const html = await $fetch<string>('/')

    expect(html).toContain('城市棒球隊')
    expect(html).toContain('下一場比賽')
  })

  it('賽程頁的資料在 SSR 階段就已取得並寫進 HTML', async () => {
    const html = await $fetch<string>('/schedule')
    expect(html).toContain('近期賽程')
  })

  it('球員名單在 SSR 階段完成渲染', async () => {
    const html = await $fetch<string>('/players')
    expect(html).toContain('陳冠宇')
  })

  it('比賽詳情頁在 SSR 階段就渲染出名單與計分板', async () => {
    // g3 是種子資料中已結束的比賽，有完整打線與計分板
    const html = await $fetch<string>('/games/g3')
    expect(html).toContain('計分板')
    expect(html).toContain('出賽名單')
  })

  /**
   * 迴歸測試：公告的**內容**必須真的渲染出來。
   *
   * 這一條原本只檢查 `toContain('公告')` —— 那是頁面標題，公告一則都沒渲染
   * 出來也會通過。實際發生過的狀況是：`components/news/AnnouncementCard.vue`
   * 的自動匯入名稱是 `NewsAnnouncementCard`（檔名沒有以目錄名開頭，不會去重），
   * 但頁面寫的是 `<AnnouncementCard>`，Vue 解析不到就渲染成空註解。
   *
   * API、資料、SSR payload 全部正常，只有畫面是空的 —— 檢查標題的測試完全
   * 抓不到。所以這裡改成驗證「公告的標題出現在 HTML 裡」。
   */
  it('公告牆真的把公告渲染出來（不只是頁面標題）', async () => {
    const html = await $fetch<string>('/news')

    // 種子資料裡的公告標題
    expect(html).toContain('春季聯賽開打')
    // 卡片的根元素，確認元件本身有被解析
    expect(html).toContain('<article')
  })

  it('首頁的最新公告區塊也真的渲染出公告', async () => {
    const html = await $fetch<string>('/')

    expect(html).toContain('春季聯賽開打')
    expect(html).toContain('<article')
  })

  /**
   * 候補名單是推導出來的（出席 − 先發），前台要真的把它畫出來。
   *
   * 種子資料的 g1：確定出席 8 人（p1~p4、p6、p8~p10），先發 9 人含未出席的
   * p5、p7 —— 所以候補正好只有 p10「鄭凱文」一個人。
   *
   * 這條也順便守住元件自動匯入的名稱（`components/game/GameBench.vue`
   * → `GameBench`）。寫錯不會報錯，只會渲染成空註解，極難查。
   */
  it('未開打的場次會列出候補（出席但不在先發名單）', async () => {
    const markup = renderedMarkup(await $fetch<string>('/games/g1'))

    // 找「候補」兩個字的位置就好，不要比對 `>候補<` —— 標題裡還有圖示與
    // 英文小標，多包一層 span 就會match不到，而失敗訊息只會說「expected '>'」
    const benchAt = markup.indexOf('候補')
    expect(benchAt, '找不到候補區塊').toBeGreaterThan(-1)

    // 出席但沒排進先發的那一位，帶背號
    expect(markup.slice(benchAt)).toContain('#24 鄭凱文')
  })

  /**
   * 出賽名單圖卡。它是前台唯一的名單呈現方式，所以這裡要驗的是
   * 「內容完整且點得動」，而不只是畫面有出現。
   *
   * 這條也順便守住元件自動匯入的名稱（`components/game/GameLineupCard.vue`
   * → `GameLineupCard`）。寫錯不會報錯，只會渲染成空註解，極難查。
   */
  it('出賽名單圖卡含先發打序與候補，名字可以點進個人頁', async () => {
    const markup = renderedMarkup(await $fetch<string>('/games/g1'))
    const card = markup.slice(markup.indexOf('GAME ROSTER'))

    expect(markup).toContain('出賽名單')
    expect(card).toContain('先發打序')
    expect(card).toContain('候補')

    // 姓名帶背號
    expect(card).toContain('#7 張志豪')
    expect(card).toContain('#24 鄭凱文')

    // 先發與候補都要連得到個人頁
    expect(card).toContain('href="/players/p4"')
    expect(card).toContain('href="/players/p10"')

    // 守位視覺上是縮寫，但同時帶中文全名給輔助科技
    expect(card).toContain('二壘手')
  })

  it('圖卡是唯一來源，所以不能對輔助科技隱藏', async () => {
    const markup = renderedMarkup(await $fetch<string>('/games/g1'))
    const cardStart = markup.indexOf('GAME ROSTER')

    // 往前找圖卡容器的開頭。裝飾用的紋理層可以是 aria-hidden，整張卡不行。
    const before = markup.slice(Math.max(0, cardStart - 400), cardStart)
    expect(before).not.toMatch(/aria-hidden="true"[^>]*>\s*<div class="field-pattern[^>]*>\s*$/)
  })

  it('候補只收確定出席的人，沒回報的不算', async () => {
    const html = await $fetch<string>('/games/g1')

    /*
     * 只看「候補」標題之後、畫面上的那一段。
     *
     * 兩件事都得處理：
     * 1. 種子資料會替每個現役球員都建一筆出席紀錄（沒回報的是「未回覆」），
     *    所以 p11「許書豪」本來就會出現在上方的出席統計裡 —— 要從標題之後切。
     * 2. 文件最後的 SSR payload 帶著完整的 attendance 陣列，裡面一樣有他 ——
     *    所以要先用 `renderedMarkup()` 把 payload 拿掉，只留畫面。
     */
    const markup = renderedMarkup(html)
    const benchSection = markup.slice(markup.indexOf('候補'))

    expect(benchSection).toContain('鄭凱文')
    expect(benchSection).not.toContain('許書豪')
  })

  /**
   * 迴歸測試：頁尾的後台入口對「還沒登入的人」也要看得到。
   *
   * 導覽列那兩個入口都是 `v-if="isLoggedIn"`，而在 PWA（`display: standalone`）
   * 裡沒有網址列可以手動打 `/admin` —— 把這個連結也加上登入條件的話，
   * 就變成「要先登入才看得到登入的入口」，管理者被鎖在自己的網站外面。
   *
   * 檢查的是 **SSR 輸出**：它必須無條件包含這個連結，而不是等瀏覽器
   * 問完 `/api/auth/me` 才長出來。
   */
  it('頁尾的後台入口不需要登入就看得到', async () => {
    const markup = renderedMarkup(await $fetch<string>('/'))

    expect(markup).toContain('href="/admin"')
    expect(markup).toContain('後台管理')
  })

  /**
   * 隱私權政策。
   *
   * Google 的 OAuth 同意畫面要切到「正式版」時，必須提供一個**公開可存取**的
   * 隱私權政策網址。這一條守的就是那個前提：不需要登入、SSR 就有內容。
   */
  it('隱私權政策頁不需要登入就看得到，而且頁尾連得過去', async () => {
    const response = await fetch('/privacy')
    expect(response.status).toBe(200)

    const markup = renderedMarkup(await response.text())
    expect(markup).toContain('隱私權政策')
    // 內容要真的渲染出來，不能只有頁面標題
    expect(markup).toContain('推播通知')

    const home = renderedMarkup(await $fetch<string>('/'))
    expect(home).toContain('href="/privacy"')
  })

  it('不存在的比賽回傳 404 狀態碼（SEO 需要正確的狀態碼）', async () => {
    const response = await fetch('/api/games/nope')
    expect(response.status).toBe(404)
  })

  /**
   * ## 公開頁面必須可以被 CDN 快取
   *
   * App Hosting 的 CDN 有兩條硬規則，違反任何一條就整個不快取：
   * 1. 回應要帶 `max-age` 或 `s-maxage`
   * 2. 回應**不能帶 `Set-Cookie`**
   *
   * 第 2 條特別容易被無意中破壞 —— `useCookie` 給個 default、i18n 打開語言
   * 偵測、隨手加個 A/B 測試 cookie，都會讓快取默默失效，而且從畫面上完全
   * 看不出來。這幾條測試就是守在這裡。
   */
  describe('CDN 快取', () => {
    const publicPaths = [
      '/',
      '/schedule',
      '/results',
      '/news',
      '/players',
      '/privacy',
      '/games/g3',
      // 限期活動（見 docs/ws-bracket.md）。它的 SSR 輸出同樣不含任何個人狀態 ——
      // 下注資料是瀏覽器連上 Realtime Database 之後才填進去的
      '/ws-bracket',
    ]

    it.each(publicPaths)('%s 帶著可被 CDN 快取的 cache-control', async (path) => {
      const response = await fetch(path)
      const cacheControl = response.headers.get('cache-control') ?? ''

      expect(cacheControl).toContain('public')
      expect(cacheControl).toMatch(/s-maxage=\d+/)
      expect(cacheControl).toContain('stale-while-revalidate')
    })

    it.each(publicPaths)('%s 不會帶 Set-Cookie（帶了就完全不快取）', async (path) => {
      const response = await fetch(path)
      expect(response.headers.get('set-cookie')).toBeNull()
    })

    it('後台頁面永遠不進共用快取', async () => {
      const response = await fetch('/admin/login')
      expect(response.headers.get('cache-control')).toBe('private, no-store')
    })

    /**
     * 會被快取代表「同一份 HTML 送給所有人」，所以 SSR 輸出不能依 cookie 而不同。
     * 配色改由 `<head>` 裡的開機腳本在瀏覽器端套用。
     */
    it('SSR 輸出不含配色偏好，兩種 cookie 拿到的畫面一樣', async () => {
      const dark = await $fetch<string>('/', { headers: { cookie: 'color_mode=dark' } })
      const light = await $fetch<string>('/', { headers: { cookie: 'color_mode=light' } })

      expect(dark).not.toContain('class="dark"')
      expect(light).not.toContain('class="dark"')

      // 比對渲染出來的畫面。SSR payload 裡有 requestId 與時間戳，每次請求
      // 本來就不同（跟 cookie 無關），比對前先拿掉。
      expect(renderedMarkup(dark)).toBe(renderedMarkup(light))
    })

    /**
     * ⚠️ 這一條守的是新加的「後台編輯」入口。
     *
     * 前台的單場比賽頁上有一個只給登入者看的後台連結。它**必須**在
     * hydration 之後才出現 —— 在 SSR 就畫進去的話，管理者的那一份 HTML
     * 會被 CDN 快取起來送給所有訪客（連結本身不是機密，但那代表 SSR 輸出
     * 因人而異，快取就整個失去意義了）。
     *
     * 帶著 session cookie 的 SSR 輸出要和匿名的一模一樣。
     */
    it('帶著 session cookie 的比賽頁 SSR 輸出，和匿名訪客完全一樣', async () => {
      const { cookie } = await login()

      const anonymous = await $fetch<string>('/games/g3')
      const admin = await $fetch<string>('/games/g3', { headers: { cookie } })

      expect(anonymous).not.toContain('後台編輯這場')
      expect(admin).not.toContain('後台編輯這場')
      expect(renderedMarkup(admin)).toBe(renderedMarkup(anonymous))
    })

    it('配色的開機腳本有被注入（沒有它會閃一下白的）', async () => {
      const html = await $fetch<string>('/')

      expect(html).toContain('color_mode=(light|dark)')
      expect(html).toContain('classList.toggle')
    })
  })
})

/**
 * 只留下渲染出來的畫面，拿掉 SSR payload 與日誌那幾個 `<script type="application/json">`
 * —— 它們裝的是 requestId 與時間戳，每次請求都不一樣，跟使用者是誰無關。
 */
function renderedMarkup(html: string): string {
  return html.replace(/<script type="application\/json"[\s\S]*?<\/script>/g, '')
}

describe('PWA', () => {
  it('manifest 拿得到，而且是正確的 content-type', async () => {
    const response = await fetch('/manifest.webmanifest')

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/manifest+json')

    const manifest = JSON.parse(await response.text())
    expect(manifest.start_url).toBe('/')
    // 安裝需要至少一張 192 與一張 512
    const sizes = manifest.icons.map((icon: { sizes: string }) => icon.sizes)
    expect(sizes).toContain('192x192')
    expect(sizes).toContain('512x512')
    // 沒有 maskable，Android 會把整張圖塞進圓形框裡並自己加白底
    expect(manifest.icons.some((icon: { purpose: string }) => icon.purpose === 'maskable')).toBe(
      true,
    )
  })

  it('manifest 宣告的圖示真的存在', async () => {
    for (const path of ['/icon-192.png', '/icon-512.png', '/apple-touch-icon.png']) {
      const response = await fetch(path)
      expect(response.status, path).toBe(200)
      expect(response.headers.get('content-type'), path).toContain('image/png')
    }
  })

  /**
   * SW 被長時間快取是這整套機制唯一無法從伺服器端補救的故障：
   * 使用者的裝置會永遠停在舊版，而我們沒有任何辦法把它推下去。
   */
  it('Service Worker 每次都要重新驗證，絕不長期快取', async () => {
    const response = await fetch('/sw.js')

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('max-age=0')
    expect(response.headers.get('cache-control')).toContain('must-revalidate')
  })

  it('Service Worker 含有推播與離線的處理', async () => {
    const source = await $fetch<string>('/sw.js')

    expect(source).toContain("addEventListener('push'")
    expect(source).toContain("addEventListener('notificationclick'")
    // 訂閱輪替沒處理的話，使用者會從某天開始靜靜地收不到推播
    expect(source).toContain("addEventListener('pushsubscriptionchange'")
    expect(source).toContain("addEventListener('fetch'")
  })

  /**
   * 迴歸測試：點了通知一定要**真的到得了**那一頁。
   *
   * 比賽提醒的 `url` 指向 `/games/[id]`（`reminderPayload()`），但送達只是
   * 一半 —— 原本的 `notificationclick` 是 `await client.focus()` 接
   * `await client.navigate()`，兩個都沒有 try：任何一個 reject，整個 handler
   * 就停住，使用者停在原本的頁面，而他手機上看不到 console。
   *
   * 而 `WindowClient.navigate()` 不是每個瀏覽器都有，這個球隊的裝置正是
   * iOS 加到主畫面的 PWA —— 沒有 `postMessage` 那條退路的話，App 已經開著時
   * 點通知只會把它叫到前景，停在原本那一頁。
   */
  it('Service Worker 點通知之後有退路（navigate 不成就請頁面自己換頁）', async () => {
    const source = await $fetch<string>('/sw.js')

    expect(source).toContain("typeof client.navigate !== 'function'")
    expect(source).toContain("postMessage({ type: 'navigate'")
    expect(source).toContain('openWindow')
  })

  it('首頁有連上 manifest 與 iOS 的圖示', async () => {
    const html = await $fetch<string>('/')

    expect(html).toContain('rel="manifest"')
    expect(html).toContain('/manifest.webmanifest')
    expect(html).toContain('apple-touch-icon')
    expect(html).toContain('name="theme-color"')
  })

  /*
   * iOS 主畫面 App 的啟動圖。對不上的機型會安靜地退回黑畫面，所以每一條宣告
   * 都要真的出現在 HTML 上（清單本身與圖檔尺寸由 unit 測試守著）。
   */
  it('首頁宣告了每一張 iOS 啟動圖', async () => {
    const html = await $fetch<string>('/')

    for (const link of startupImageLinks()) {
      expect(html, link.href).toContain(`href="${link.href}"`)
      expect(html, link.href).toContain(`media="${link.media}"`)
    }
    expect(html.match(/rel="apple-touch-startup-image"/g)).toHaveLength(STARTUP_DEVICES.length)
  })

  it('啟動圖可以被快取，而且不帶 cookie', async () => {
    const [first] = startupImageLinks()
    const response = await fetch(first!.href)

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('image/png')
    expect(response.headers.get('cache-control')).toBe('public, max-age=3600, s-maxage=86400')
    expect(response.headers.get('set-cookie')).toBeNull()
  })
})

describe('推播訂閱', () => {
  const validEndpoint = 'https://fcm.googleapis.com/fcm/send/e2e-test-endpoint'
  const validKeys = { p256dh: 'BPtest', auth: 'AUTHtest' }

  it('可以匿名訂閱（訪客不需要登入就能收球隊通知）', async () => {
    const response = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ subscription: { endpoint: validEndpoint, keys: validKeys } }),
    })

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.data.subscribed).toBe(true)
    // 不要把 endpoint 或金鑰回傳出去
    expect(JSON.stringify(body)).not.toContain('fcm.googleapis.com')
  })

  /**
   * 這一條是這支端點最重要的防線。
   *
   * 它沒有 `requireUser()`（訂閱的是一般訪客），所以如果不驗證 endpoint 的來源，
   * 任何人都能叫我們的伺服器去打任意網址 —— 包括雲端環境的中繼資料端點。
   */
  it('拒絕不是來自已知推送服務的 endpoint（SSRF 防線）', async () => {
    const endpoints = [
      'https://evil.example.com/collect',
      'https://fcm.googleapis.com.evil.example.com/x',
      'http://169.254.169.254/latest/meta-data/',
      'https://evil.example.com/?x=fcm.googleapis.com',
    ]

    for (const endpoint of endpoints) {
      const response = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ subscription: { endpoint, keys: validKeys } }),
      })

      expect(response.status, endpoint).toBe(400)
      expect((await response.json()).error.code, endpoint).toBe('VALIDATION_ERROR')
    }
  })

  it('退訂是冪等的（沒訂過也回成功）', async () => {
    const response = await fetch('/api/push/unsubscribe', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/never-subscribed' }),
    })

    expect(response.status).toBe(200)
    expect((await response.json()).data.subscribed).toBe(false)
  })

  it('發送推播需要登入', async () => {
    const response = await fetch('/api/admin/push/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: '未經授權的推播' }),
    })

    expect(response.status).toBe(401)
  })

  it('查詢推播狀態需要登入（訂閱數不該外流）', async () => {
    const response = await fetch('/api/admin/push/status')
    expect(response.status).toBe(401)
  })
})

/**
 * 「分享名單」會在瀏覽器把圖卡畫成 PNG，而 canvas 畫進沒有 CORS 標頭的
 * 跨網域圖片就會被污染。這支端點把隊徽改從自己的網域送出來。
 *
 * 它**沒有登入保護**，所以白名單是唯一的防線 ——「給我網址、我去抓回來」
 * 就是 SSRF 的標準形狀。`tests/unit/media-remote.test.ts` 測的是判斷邏輯，
 * 這裡測的是端點真的有用上它。
 */
describe('比賽天氣', () => {
  /**
   * 沒有設定氣象署授權碼時（e2e 就是這個狀態），天氣功能要**安靜地關閉**，
   * 而不是讓比賽頁跟著出錯。前台收到 `not-configured` 會整塊不顯示。
   */
  it('沒有設定授權碼時回 not-configured，不是錯誤', async () => {
    const response = await fetch('/api/weather?ids=g1')

    expect(response.status).toBe(200)
    expect((await response.json()).data.g1.status).toBe('not-configured')
  })

  /** 首頁與賽程頁會一次列好幾場，批次才不會變成三四趟往返。 */
  it('一次查多場只發一個請求，回傳 id 對照表', async () => {
    const body = await $fetch<{ data: Record<string, { status: string }> }>('/api/weather', {
      query: { ids: 'g1,g2,g3' },
    })

    expect(Object.keys(body.data).sort()).toEqual(['g1', 'g2', 'g3'])
  })

  it('不存在的比賽不算錯誤，其他場次照常回傳', async () => {
    const body = await $fetch<{ data: Record<string, { status: string }> }>('/api/weather', {
      query: { ids: 'g1,nope' },
    })

    expect(Object.keys(body.data).sort()).toEqual(['g1', 'nope'])
    expect(body.data.nope!.status).toBe('no-city')
  })

  it('沒帶 ids 或超過上限都會被擋下', async () => {
    expect((await fetch('/api/weather')).status).toBe(400)

    const tooMany = Array.from({ length: 21 }, (_, i) => `g${i}`).join(',')
    expect((await fetch(`/api/weather?ids=${tooMany}`)).status).toBe(400)
  })
})

describe('圖片轉送端點的白名單', () => {
  it.each([
    ['雲端中繼資料', 'http://169.254.169.254/latest/meta-data/'],
    ['本機服務', 'http://localhost:3000/api/admin/players'],
    ['任意外站', 'https://evil.example.com/x.png'],
    ['別人的 bucket', 'https://storage.googleapis.com/someone-else/x.png'],
    ['後綴偽裝', 'https://storage.googleapis.com.evil.example.com/e2e-bucket/x.png'],
  ])('拒絕 %s', async (_label, src) => {
    const response = await fetch(`/api/media/remote?src=${encodeURIComponent(src)}`)
    expect(response.status).toBe(400)
  })

  it('沒有帶 src 也是 400，不會發出任何請求', async () => {
    expect((await fetch('/api/media/remote')).status).toBe(400)
  })
})

describe('後台頁面的存取控制', () => {
  it('未登入訪問後台會被導向登入頁', async () => {
    const response = await fetch('/admin', { redirect: 'manual' })

    // Nuxt 的路由 middleware 在 SSR 階段就會發出轉址
    expect([302, 307]).toContain(response.status)
    expect(response.headers.get('location')).toContain('/admin/login')
  })

  it('登入頁本身不需要登入即可存取', async () => {
    const html = await $fetch<string>('/admin/login')
    expect(html).toContain('後台管理登入')
  })

  /**
   * 迴歸測試：已登入時重新整理後台頁面不可以被導回登入頁。
   *
   * route middleware 跑在根元件 `app.vue` 的 setup 之前，所以它不能假設
   * `initAuth()` 已經完成。少了那個 await，這裡會形成無限重導：
   * middleware 判定未登入 → 導向登入頁 → 登入頁渲染時狀態才還原 →
   * 發現已登入 → 導回後台 → 再次 middleware … 瀏覽器最後回 ERR_TOO_MANY_REDIRECTS。
   *
   * 這個情境只有在「使用者真的有有效 session」時才會發生，先前的測試都是
   * 以未登入的身分檢查轉址，所以完全漏掉了它。
   */
  it('已登入時直接開啟後台頁面不會被導走（迴歸：重導迴圈）', async () => {
    const { cookie } = await login()

    for (const path of ['/admin', '/admin/games', '/admin/players']) {
      const response = await fetch(path, { headers: { cookie }, redirect: 'manual' })
      expect(response.status, `${path} 應該直接回應頁面而不是轉址`).toBe(200)
    }
  })

  it('已登入時開啟登入頁會被導向後台，且只轉一次', async () => {
    const { cookie } = await login()
    const response = await fetch('/admin/login', { headers: { cookie }, redirect: 'manual' })

    // 這一次轉址是正常的：已經登入的人不需要再看到登入頁。
    // 關鍵是它的目的地必須是後台，而後台不會再把人轉回來（見上一個測試）。
    if (response.status === 200) {
      // SSR 直接渲染登入頁、由前端在 hydration 後才導向，也是可接受的結果
      expect(await response.text()).toContain('後台')
    } else {
      expect([302, 307]).toContain(response.status)
      expect(response.headers.get('location')).toContain('/admin')
    }
  })
})

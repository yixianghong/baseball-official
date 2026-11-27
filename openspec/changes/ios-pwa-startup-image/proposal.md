# Proposal

## Why

從 iPhone 主畫面打開 PWA 時，會有一段不短的黑畫面。實測正式站首頁：CDN 沒命中時
TTFB 約 3.0 秒（冷啟動 + SSR），命中時約 0.09 秒。CDN 是 `s-maxage=60,
stale-while-revalidate=600`，超過約 11 分鐘沒人看，下一個打開的人就會撞到冷啟動 ——
而從主畫面打開 App 的人常常就是那「第一個」。

黑畫面發生在 HTML 抵達之前（`sw.js` 的導覽是 network-first，正在等網路），
所以任何放在頁面裡的 splash 元件都來不及出現。這段期間唯一畫得出東西的是
iOS 的系統啟動畫面，而目前沒有設 `apple-touch-startup-image`，所以它是一片純色。
球隊的登錄裝置正是 iPhone 主畫面 App；Android 本來就會用 manifest 的
`background_color` + 圖示自動生成啟動畫面，問題集中在 iOS。

這個變更**不縮短等待時間**，只把那段等待從「看起來像壞掉的黑畫面」換成
「隊徽啟動圖」。

## What Changes

- 新增 iOS 啟動圖：底色 `#071221`、隊徽置中，**只做直向**，涵蓋 iPhone 11 之後
  仍在使用的機型，共 11 種螢幕尺寸（含 SE 第 2、3 代與 iPhone Air）
- 啟動圖由腳本從既有的 `public/icon-512.png` 產生，不手工製作；換隊徽時重跑即可
- 全站 `<head>` 宣告對應的 `apple-touch-startup-image`，每一條以
  `device-width`／`device-height`／`-webkit-device-pixel-ratio`／`orientation`
  精確比對（414×896 有 @2x 與 @3x 兩種，必須靠 DPR 區分）
- 啟動圖比照現有圖示給予快取標頭

**不做**（刻意排除）：

- 橫向啟動圖（一般是直向打開再轉橫；之後要補可以另開變更）
- iPad
- 會動的識別動畫（需要改 `sw.js` 的導覽策略，代價不成比例）
- 縮短冷啟動本身（例如用排程預熱首頁的 CDN 快取）

**需要實機驗證、結果可能影響推出方式的兩件事**：

1. 已經加到主畫面的捷徑會不會抓到新的啟動圖，還是要移除後重新加入
   （若需要重加，要在群組通知隊員）
2. 冷啟動那約 3 秒裡，啟動圖是否一路撐到頁面第一次繪製，
   還是中間仍會閃一段黑

## Capabilities

### New Capabilities

- `pwa-launch-screen`：PWA 從主畫面啟動、頁面尚未繪製之前顯示的畫面 ——
  支援哪些裝置、畫面內容、以及啟動圖如何產生與維護

### Modified Capabilities

（無）

## Impact

- `nuxt.config.ts`：`app.head.link` 新增約 11 條 `apple-touch-startup-image`
  （每一頁的 HTML 因此多幾 KB；非 iOS 瀏覽器不會下載這些圖）；
  `nitro.routeRules` 新增啟動圖的快取標頭
- `public/`：新增約 11 張 PNG 啟動圖
- `scripts/`：新增產生啟動圖的腳本（可能需要新增一個影像處理的 devDependency）
- CSP 不需調整（同源圖片）
- 維護成本：之後的新 iPhone 機型若螢幕尺寸不同，需要回來補一列；
  對不上的機型會安靜地退回純色畫面，不會出錯

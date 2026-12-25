# 十三支 (`chinese-poker`) 專案交接

## 目標與使用情境
- 撲克牌類家族第二款作品（沿用 `big-two` 母版），提供 4 人十三支（單機／同機傳玩／線上 P2P 混搭、AI Lv.1–Lv.6、Mental Poker SRA 加密發牌＋SHA-256 Commit-Reveal 同步鎖定防偷看＋局後驗牌、「◎ 評估」、完整變體規則與短碼同步、10 題經典擺牌題庫、牌譜匯出與手動貼上還原、18 語系與 `offline.html`）。

## 使用者已確認的偏好、專案例外及原因
- 階段二並行衝刺十三支與撿紅點，授權完成實作與 6 道品質驗收後直接執行 `git & gh`（`peterkuo/chinese-poker` + GitHub Pages）並同步更新公開清單 `webApps`。
- 專案例外：`p2p-net.js` 排除於 `offline.html`（離線單檔停用線上房並提示需使用連網版）；`offline.html` 保留 R042 `moreAppsLink`（`https://peterkuo.github.io/webApps/`）單一白名單外連（僅點擊開啟）。

## 檔案分工、資料保存、版本與快取機制
- 沿用母版共用模組：`qr.js`、`poker-cards.js`、`mental-poker.js`、`p2p-net.js`（獨立房號前綴 `taione-cpk-`，`filterSpectatorMessage` 額外過濾未鎖定前之 `cp_reveal_private` 與 `arranging` 態 sync 內容）。
- 十三支核心與 UI：`chinese-poker-core.js`（含純 JS 同步 SHA-256 Commit-Reveal、精確特殊牌型回溯檢查、10 題題庫、`CHINESE-POKER-RECORD v1`）、`chinese-poker-ai.js`（結構化 3-5-5 組合枚舉＋高頭墩種子搜尋＋CRN 蒙地卡羅 EV 精算）、`app.js`、`locales.js`、`style.css`、`index.html`。
- 基礎設施：`version.js`（`v001`）、`sw.js`、`site.js`（GoatCounter `/chinese-poker/`）、`download.js`（`Ctrl+S`/`⌘S`）、`versions.js`、`offline.html`、`icons/app-{180,192,512}.png`。
- 資料保存：`localStorage` key `chinese-poker:state:v1`（`schemaVersion: 1`，`try/catch` 安全包裝，單／多人累計戰績分離保存）。

## 單檔離線版產生與驗收、授權和素材來源
- `node tools/offline.mjs` 產生 `offline.html`（含 MIT License 全文、18 語系、純 SVG 牌面與內建 SHA-256，零外部資源）。
- 全素材均為自製零依賴程式碼，採 MIT License（Copyright (c) 2026 TaiOne）。

## 本機預覽、測試、建置及發布指令
```powershell
node tools/gen-icons.mjs
node tools/prepare-preview.mjs
node tools/preview.mjs
node --test tools/verify.mjs
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/test-crypto-p2p.mjs
node tools/test-mutation.mjs
node tools/calibrate-levels.mjs --deals 64
node tools/test-e2e-edge.mjs
```

## 狀態（v002 預覽待確認發布）
- `v002`：修復 6 類按鈕無作用／靜默問題（◎ 評估自動切頁、點頭／中／尾墩選目標墩實際生效、結算復盤可叫回結算並停用無效鈕、擺牌全程支援悔棋／前進、模式 P2P 套用與空房號防呆、排序涵蓋三墩、手機牌桌新增快捷工具列），並補上 Gate 6 Button Liveness Audit 與跨撲克家族自檢提案 `R093`（`#2765`）。
- `v001`（`f4510b8`）：已發布至 `peterkuo/chinese-poker` 與 `webApps v133`。

## 待實機人工驗證項目
- iPhone Safari / 主畫面安裝實機頂部模糊與安全區確認
- 跨裝置公網 WebRTC（PeerJS Cloud）實機 NAT 穿透連線測試（已完成本機 `BroadcastChannel` 雙分頁 P2P E2E）
- Android Chrome 安裝與四色花色實機色覺檢視

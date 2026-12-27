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

## 狀態（2026-12-27 `v007` Wave 2 撲克家族對齊）
- `v007`（2026-12-27）：
  - **`R163` 綠絨桌校準護眼主題**：於「？」外觀偏好新增 6 組校準色票（暖米白／柔暖羊皮紙／森霧淺綠／霧石淺灰／松林深墨／胡桃暗木）＋自訂 `<input type="color">`（自動亮度對比 ≥ 7:1），持久化至 `chinese-poker:state:v1`、18 語系完整；深色模式全面 token 化（攤牌花色與狀態膠囊依 `--suit-*`／`--pill-on-*`／`--warn-*` 自動提亮，牌桌撲克牌面維持獨立高對比白卡面）。
  - **`P2P 連線` 入口收斂至 `☰ 模式`「連線大廳」**：單機首屏維持純淨無連線按鈕，`#p2pLobbyBox` 補上「連線大廳」標題並保留完整 Mental Poker (SRA) + Commit-Reveal 流程。
  - **桌機可拖拉側欄 ＋ 語言下拉移入「？」（R100）**：`>= 960px` 新增垂直分隔線 `#sideResizer`（`col-resize`、雙擊還原、`localStorage` 記憶、夾限 `300px`～`min(50vw, 640px)`）與 `#paneSide` `container-type: inline-size` 縮放；`#language` 移入 `#helpDialog` 並補上 R105 `@media screen { [hidden] }`、R115 `.room-input`、R154 `#appToast` 預設隱藏＋頂部安全區、R161 `tr()` 空字串 fallback。
  - **驗收全過**：`offline.mjs` 重建、`verify.mjs`（16/16）、`stability-lint`（0 error / 0 warn）、`stability-smoke`（8/8）、`differential` / `properties` / `crypto-p2p` / `state-test`（1000 games）、`test-e2e-edge.mjs`（errors=0）。

## 狀態（2026-12-27 UI/Layout 規範對齊）
- `layout-spec-fix`（對齊最新 `POKER-GAME-SPEC.md` 五大版面規範）：
  1. **桌機 >= 960px 左側 100% 全滿屏大牌桌（`style.css`）**：套用 CSS Grid ＋ `.workspace { display: contents }`，將 `.topbar` 收進右側欄（`308px–344px`）最上方（零重複 DOM id、不影響手機頂列），左側 `1280×800` 牌桌滿高 `782px`；並將桌機牌面改為視窗自適應放大（三墩 `slotW=91px`、手牌 `trayW=60px` 單排鋪滿，垂直／水平 `0px` 溢出）。
  2. **18 語系家別方位補齊與防截字（`locales.js`、`app.js`、`style.css`）**：補齊 15 個語系的 `you` / `west` / `north` / `east`（全 18 語系齊備）與 `close`；修正 `zh-TW`/`zh-CN` `lanePairBreakdown` 缺少 `{lane}` 佔位符（`stability-lint` 歸零）；`.self-chip .seat-name` 取消 `max-width` 防止截斷「南家（你）」/`South (You)`；紀錄 `.rl-top` 去除 `.slice(0, 2)` 並改為自動換行完整顯示方位名稱。
  3. **消除偽按鈕＋結算彈窗 `×` 關閉鍵（`index.html`、`style.css`、`app.js`）**：確認 `#evalStatusTag` 為真 `<button>` 雙向切換開關；將 `#resultStepLabel` 自 `.status-pill.on` 改為靜態 `.step-label` 避免偽按鈕誤導；結算彈窗 `#roundResult` 補上右上角低調 `×` 關閉鍵 `#resultCloseBtn`（支援 RTL `inset-inline-end`），關閉後可檢視殘餘牌面並以「查看結算」重開；`.pcard-svg` 補上 `pointer-events: none`。
  4. **驗證補強（`tools/test-e2e-edge.mjs`）**：修復 `finally` 吞掉例外之問題，新增桌機左側滿屏對齊、牌面放大、無垂直溢出、手牌中心點 `elementFromPoint` Hit-Test、`#seat0Name` 未截字、`#evalStatusTag` 真 `<button>`、`#resultCloseBtn` 開關與手機頂列位置斷言。
  5. **驗收**：`offline.mjs` 重建；`verify.mjs` 16/16、`stability-lint` 0 error / 0 warn、`test-e2e-edge.mjs` 全數 PASS（`desktop tableH=782 slotW=91 trayW=60`, `mobile=0px`, `errors=0`）。
- `v005`（`bba5ade`）：將評估面板右上角 `#evalStatusTag`（「關閉／分析中」）由不可點擊 `<span>` 改為真正可點擊切換的 `<button>`（與工具列 `◎ 評估` 雙向同步，消除 False Affordance），並補齊 `POKER-GAME-SPEC.md` 偽按鈕防呆條文與 Edge E2E 點擊驗證（`verify.mjs` 16/16 + E2E 0 errors）。
- `v004`（`d7c8e73`，封存於 `history/v004.html`）：
  1. 結算畫面「頭墩 / 中墩 / 尾墩」升級為 **4 家強弱排行（`#1`～`#4`）＋當前玩家（南家）對西／北／東三家本墩兩兩勝負明細**（方案 A）；「全部」維持四家三墩總覽。
  2. 玩家（座位 0）統一標示為 **「南家（你）」／`South (You)`**，與西家／北家／東家在牌桌、計分板、紀錄與結算一致對齊，並同步寫入 `POKER-GAME-SPEC.md`、`MAHJONG-GAME-SPEC.md` 及登記全面體檢提案 `R104`（`#2782`）。
  3. 驗收：`verify.mjs` 16/16、`test-e2e-edge.mjs`（含南家標示＋逐墩排行＋兩兩明細切換）0 errors 全數通過。
- `v003`（`4a83c07`，封存於 `history/v003.html`）：依 `docs/REVIEW.md` 修繕關鍵 Bug 與 Top 3：
  1. **擺牌期悔棋與 P2P 同步修正（`app.js`）**：`handleUndo()` 在自擺期（`arranging` 且未鎖定）改為所有模式單機即時退回，不再誤彈同意視窗；修正 `cp_undo_req` / `cp_undo_ack` 不再誤 pop 對手本機 `undoStack`。
  2. **拆層快取 `◎ Eval` 消卡頓 ＋ 建議防連點（`chinese-poker-ai.js`、`app.js`）**：新增 `evaluateHandBase()` 與 `evaluateCurrentAgainstBase()`，依手牌＋規則快取 Top-3 與 CRN 模擬世界，未擺滿 13 張前 0ms 複用快取不再每步重算；`#suggestBtn` 計算時顯示「計算中…」防連點。
  3. **版號同步、減法瘦身與手機熱區 44px（`index.html`、`style.css`、`app.js`、`locales.js`）**：`boot()` 動態將 `RELEASE` 寫入 `#version`；`#modeDialog` 17 項細部規則收進 `<details>` 摺疊並移除重複外觀設定；非 AI 局自動隱藏頂欄 `#levelSelect`；點墩標題在選牌時直接放入；手機 `.mq-btn` 拉高至 40px、`.act-btn` 調回 44px、`.tray-hand` 固定 `min-height: 139px` 防跳動，清空補 R099 Undo 提示。
  4. **攤牌花色著色 ＋「這手牌換你擺」連結分享（`chinese-poker-core.js`、`app.js`、`style.css`）**：`#showdownHands` 牌面文字依紅黑／四色模式即時著色；新增 `encodeHand`/`decodeHand`/`dealChallengeHands` 支援 `#h=` 同牌挑戰分享連結與 QR Code。
  5. **驗收**：重建 `offline.html`；`verify.mjs` 16/16、`differential`、`properties`、`crypto-p2p`、`mutation`（12/12 KILLED）、`test-e2e-edge.mjs`（0 errors）、`stability-lint`（0 error / 0 warn）、`stability-smoke`（5/5 gates）全數通過。
- `v002`（七點式靜態審查 ＋ 千局壓測加固）：
  - 修復 9 項穩定性／資訊隔離／狀態機問題（採最小局部 Diff）：
    1. `chinese-poker-core.js`：新增單一權威 `sanitizeStateForPlayer(state, playerId)`（清空全域 `seed`/`deck`/`wall`/`stock`/`undoStack`/`redoStack`/`commitSalts` 與他家 `initialHands`/`drafts`/`committedSettings`/`players[].hand`，並保留 `handCounts`/`committedMask`）、`validateSettingForHand` 驗證 P2P 揭牌持有權與牌數；`verifyCommitment` 防護畸形 `setting` 崩潰；`settleRound` 消除 `pairResults[j][i]` 的 `-0`。
    2. `p2p-net.js`：`filterSpectatorMessage` 封鎖 `cp_deal_private`、並套用 `sanitizeStateForPlayer` 與側通道欄位剝除；`close()` 將 `heartbeatTimer` 歸零。
    3. `app.js`：`finalizeRound()` 防重複結算雙重計分；Undo/Redo 快照補齊 `commitHashes`/`commitSalts`/`cryptoProof`/`cryptoVerified`/`roundNum`/`roundHistory`/`showdownStep`/`showdownHidden` 並同步 `persist()`，且 P2P 鎖定後禁止單邊悔棋防死鎖；新增集中式 `cleanup()`、`controllerEpoch`、`seq` 單調序號（`acceptSyncSeq`）與 `resetRemoteSeatsToAi()`，修補 P2P 切回單機/離線卡死與 `reconnectTimers` 洩漏；`onPeerJoin` 支援 `reconnectToken` 續接原席且新真人接手預鎖 AI 席時清空舊 commit；`cp_commit`/`cp_reveal_req`/`cp_reveal_private`/`cp_showdown`/`cp_deal_private` 補齊 `roundId`/`seq`/座位與牌面持有權校驗（客端揭牌改 `sendTo` 房主、客端禁本地 `startNewRound`）；`ioImportBtn` 重置舊回合暫存狀態；掛載 `pagehide` 自動 `cleanup()`。
  - 驗收：`node tools/state-test.mjs` → `PASS: [chinese-poker] 1000 games, 0 errors`；`offline.mjs` 重建；`verify.mjs` 16/16、`stability-lint` 0 error / 0 warn、`differential`/`properties`/`crypto-p2p`/`mutation`（12/12 KILLED）與 `test-e2e-edge.mjs`（0 errors）全過。
  - [KNOWN_BUGS_CANDIDATE] [P2P 切回單機與真人補位死鎖] P2P 房主切回單機／離線或斷線未將 `remote` 席重設回 `'ai'`，導致本地結算永久等待；或開房預鎖 AI 席後真人加入未清空該席舊 commit／草稿，導致真人無法提交並被 AI 代打 -> 離開 P2P／切換模式必集中執行 `cleanup()` 與 `resetRemoteSeatsToAi()`，真人接手 AI 席時若非重連（`reconnectToken` 不符）必清空該席 pre-commit 與草稿。
- `v002`：修復 6 類按鈕無作用／靜默問題（◎ 評估自動切頁、點頭／中／尾墩選目標墩實際生效、結算復盤可叫回結算並停用無效鈕、擺牌全程支援悔棋／前進、模式 P2P 套用與空房號防呆、排序涵蓋三墩、手機牌桌新增快捷工具列），並補上 Gate 6 Button Liveness Audit 與跨撲克家族自檢提案 `R093`（`#2765`）。
- `v001`（`f4510b8`）：已發布至 `peterkuo/chinese-poker` 與 `webApps v133`。

## 待實機人工驗證項目
- iPhone Safari / 主畫面安裝實機頂部模糊與安全區確認
- 跨裝置公網 WebRTC（PeerJS Cloud）實機 NAT 穿透連線測試（已完成本機 `BroadcastChannel` 雙分頁 P2P E2E）
- Android Chrome 安裝與四色花色實機色覺檢視

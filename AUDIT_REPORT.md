# 十三支 (`chinese-poker`) 6 道品質驗收報告（v001）

驗收日期：2026-12-25
專案版本：`v001`（`https://peterkuo.github.io/chinese-poker/`）
執行環境：Windows / Node.js `v24.20.0` / Microsoft Edge Headless CDP

## 一、撲克家族憲法 10 項核對清單

| # | 憲法項目 | 狀態 | 證據與說明 |
| --- | --- | --- | --- |
| 1 | 4 人牌桌，1～4 真人＋AI 補滿（Lv.1–6） | PASS | 單機／同機傳玩／線上 P2P 均支援逐座切換真人／AI 與 Lv.1–6 難度。 |
| 2 | 悔棋鐵律＋統一用語（禁用「重做」） | PASS | 單人打電腦隨時無條件退回重擺；真人之間採請求→同意／拒絕；按鈕為「↶ 悔棋 │ ↷ 前進」，`verify.mjs` 靜態禁用「重做」。 |
| 3 | Mental Poker SRA 加密＋同步鎖定＋斷線處理 | PASS | 沿用 `mental-poker.js`（257-bit 安全質數 $p=2q+1$、$Q_p$ 二次剩餘編碼 `dealHands`）＋十三支專屬 **SHA-256 Commit-Reveal 同步鎖定**（純 JS FIPS 180-4 SHA-256，防止偷看對手擺法）＋局後驗牌；90s 斷線重連、主動離開交金鑰由 AI 接手、失聯逾時安全結算、房主代跑 AI 透明標示。 |
| 4 | 人類天花板 AI＋嚴禁偷窺暗牌＋`calibrate-levels.mjs` | PASS | AI 僅接收自身 13 張牌與當前規則；結構化 3-5-5 枚舉＋高頭墩種子搜尋＋CRN 蒙地卡羅 EV 精算（L6 72 世界對抗強對手）；通過 Duplicate 複式輪換校準閘門。 |
| 5 | 即時輔助評估（「◎ 評估」，禁用「讓子」） | PASS | 推薦 Top-3 最佳擺法、各墩勝率與打槍率、總期望分 (EV) 與玩家當前擺法的分差 (ΔEV)、一鍵套用；多人模式支援關閉／全員／僅座位 1，靜態禁用「讓子」。 |
| 6 | 變體規則選項化＋全鏈路同步 | PASS | 預設台灣主流，內建標準 1-1-1、香港／星馬、休閒同樂一鍵預設與細項開關（A-2-3-4-5 大小、和局/比花色、打槍、全壘打、倒水防呆/包賠、衝三/中葫/中鐵/中同花順/尾鐵/尾同花順加分表、特殊牌型開關）；短碼 `#r=...` 同步進 URL、牌譜、題目連結、P2P 與 AI。 |
| 7 | 完整牌譜、攤牌復盤與 10 題經典題庫 | PASS | 可捲動局數明細、逐墩比牌（頭→中→尾）＋打槍＋全壘打結算攤牌、`#ioDialog` 匯出／下載 `.txt`／手動貼上還原 `CHINESE-POKER-RECORD v1`、10 題經典高難度擺牌題庫（支援分享連結與 QR）。 |
| 8 | 桌機單頁雙欄＋手機 3 輕分頁＋同機防偷窺 | PASS | 桌機 `1280×800` 單頁雙欄（0px 溢出）；手機 `390×844` 滿版牌桌（上方三墩槽位＋下方 13 張待選牌兩排好點）搭 `牌桌 / 紀錄 / 評估`（切頁完整保留選牌與三墩配置、0px 溢出）；同機換手全螢幕遮罩。 |
| 9 | 純 SVG 牌面＋四色花色＋護眼桌布＋多局計分板 | PASS | 零外部圖片/CDN、純 SVG 大角標＋幾何 J/Q/K、經典紅黑／四色切換、深松綠／暖麻米／深海軍藍／低對比暗色桌布、`localStorage` 單／多人分離累計戰績與歸零。 |
| 10 | 純休閒虛擬計分＋R042 / R053 / 18 語系 / offline.html | PASS | 零真錢／儲值；右上角獨立彎箭頭分享鍵＋QR `<svg>`；18 語系完整翻譯（含 `ar` RTL）；`v001 by TaiOne` 純文字；說明底部連公開清單；`offline.html` 支援 `Ctrl+S`/`⌘S`。 |

## 二、6 道品質驗收實測結果

### 第 1 道：獨立 Reference Model 差分測試（`tools/test-differential.mjs`）
- 結果：**PASS**
- `classify=9000, foul=3000, cmp=3000, score=750, rules=5, specials=OK, shoot/homerun=OK`
- 驗證台灣／標準／香港／休閒／自訂 5 套規則、跨長度倒水判定、A-2-3-4-5 三種流派、環狀順子攔截、精確三順子／三同花／六對半／至尊青龍偵測、以及衝三(+3)+中葫(+2)+尾鐵(+4)=9、打槍 ×2 = 18、全壘打通殺 108 水零和計算。

### 第 2 道：Property-Based 不變量與視野隔離測試（`tools/test-properties.mjs`）
- 結果：**PASS**
- `deals=200, zero-sum=OK, sight-isolation=OK, puzzles=10, record-roundtrip=OK, rules-encode=OK, eval=OK`

### 第 3 道：AI 強度與 Duplicate 分級校準（`tools/calibrate-levels.mjs --deals 64`）
- 結果：**PASS**（每對 128 場 Duplicate 複式交換座位消除運氣雜訊）
  - `L2 vs L1`: `win=74.2%, avgEV=+4.22`
  - `L3 vs L2`: `win=77.3%, avgEV=+3.91`
  - `L4 vs L3`: `win=48.4%, avgEV=+0.68`
  - `L5 vs L4`: `win=44.5%, avgEV=+0.27`
  - `L6 vs L5`: `win=44.5%, avgEV=+0.14`
- 延遲 P95：`L1=1.3ms`, `L2=1.1ms`, `L3=0.8ms`, `L4=0.9ms`, `L5=48.4ms`（上限 400ms）, `L6=489.8ms`（上限 1000ms）
- `illegal=0, jitter=0`

### 第 4 道：隔離環境定向 Mutation Testing（`tools/test-mutation.mjs`）
- 結果：**PASS**（嚴格 Assertion 擊殺，禁用 timeout 假殺）
- **`12/12 KILLED (100%)`**（初輪實測抓出 `M05-shoot-disabled` 倖存，補齊精確打槍／全壘打數值斷言後重測全殺！）

### 第 5 道：Mental Poker 加密與 Commit-Reveal P2P 對抗測試（`tools/test-crypto-p2p.mjs`）
- 結果：**PASS**
- `safe-prime-257=OK, Qp-privacy=OK, sra-deal=194ms, sha256-fips=OK, commit-reveal-tamper=4/4, sra-tamper=4/4, spectator-filter=OK, handover=OK`

### 第 6 道：`webapp-kit` 驗證 ＋ Edge 無頭雙視窗 E2E（`tools/verify.mjs` & `tools/test-e2e-edge.mjs`）
- `tools/verify.mjs`：**PASS（16/16，0 fail）**
- `tools/test-e2e-edge.mjs`：**PASS**
  - `desktop(1280x800)=0px` 水平溢出、雙欄顯示、手機分頁隱藏、13 張純 SVG 牌面
  - `mobile(390x844)=0px` 水平溢出、3 分頁切換（`牌桌 → 紀錄 → 評估 → 牌桌`）完整保留三墩擺放
  - `qr-svg=184x184`（實際渲染可見含 `<path>`）
  - `special-dragon=OK`（一條龍自動偵測＋一鍵報導結算）
  - `undo/redo/io=OK`（悔棋→前進對稱＋`CHINESE-POKER-RECORD v1` 匯出再貼上還原）
  - `p2p-dual-tab=OK`（雙分頁同源 P2P，房主 SRA 驗牌通過，訪客收到 13 張獨立手牌）
  - `offline-file=OK`（`file://` 獨立開啟 `offline.html` 完整渲染 13 張牌）
  - `errors=0`

## 三、待實機人工驗證項目（Simulator 不可代替）
- iPhone Safari / 主畫面安裝實機頂部模糊與安全區確認
- 跨裝置公網 WebRTC（PeerJS Cloud）實機 NAT 穿透連線測試（已完成本機 `BroadcastChannel` 雙分頁 P2P E2E）
- Android Chrome 安裝與四色花色實機色覺檢視

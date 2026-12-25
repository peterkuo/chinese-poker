# Chinese Poker (`chinese-poker`) 專案規範

本專案為**撲克牌類家族第二款作品（十三支）**，以母版 `big-two` 為藍本，遵循：
- [webapp-kit 共用規範](../webapp-kit/AGENTS.md)
- [撲克牌類遊戲共通規範](../webapp-kit/docs/POKER-GAME-SPEC.md)
- [撲克牌類共享知識庫](../webapp-kit/docs/KNOWLEDGE-POKER.md)

## 專案定位與專屬設定
- 專案路徑：`C:\projects\webApp\chinese-poker`（獨立 Git 儲存庫，預設分支 `main`）
- 公開網址：`https://peterkuo.github.io/chinese-poker/`
- 定位：純休閒免費娛樂（零真錢、零儲值、零賭博導流），純虛擬計分。
- 視覺與裝置：桌機 `1280×800` 單頁雙欄；手機 `390×844` 滿版牌桌搭底部 3 輕分頁（`牌桌 / 紀錄 / 評估`），切頁保留三墩擺牌與選取狀態、0px 水平溢出；純 SVG 零外部圖片/CDN。
- 共用模組（沿用自 `big-two` 母版）：`qr.js`、`poker-cards.js`、`mental-poker.js`、`p2p-net.js`（獨立房號前綴 `taione-cpk-`，支援 Commit-Reveal 觀戰過濾，排除於 `offline.html`）。
- 專案例外：`offline.html` 保留 R042 `moreAppsLink`（`https://peterkuo.github.io/webApps/`），僅於使用者主動點擊另開分頁時連線；`p2p-net.js` 僅於連網版載入，離線單檔停用線上房並提示需使用連網版。

## 常用指令
```powershell
node tools/gen-icons.mjs
node tools/prepare-preview.mjs
node tools/preview.mjs
node --test tools/verify.mjs
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/test-crypto-p2p.mjs
node tools/test-mutation.mjs
node tools/calibrate-levels.mjs --deals 48
node tools/test-e2e-edge.mjs
```

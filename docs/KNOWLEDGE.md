# 十三支 (`chinese-poker`) 專案知識庫

> 本專案為撲克牌類家族第二款作品，跨遊戲共通憲法請參閱 [撲克牌類共享知識庫](../../webapp-kit/docs/KNOWLEDGE-POKER.md) 與 [POKER-GAME-SPEC.md](../../webapp-kit/docs/POKER-GAME-SPEC.md)。本檔僅收錄十三支獨有決策與實作細節。
> 最後壓縮日期：2026-12-25

## ⚠️ 待裁決衝突／待確認是否過時

（目前無）

## 🎯 第一層：願景、憲法與真人原話（神聖不可動區）

- **角色定位**：撲克牌類家族第二款作品（方案 A 階段二），嚴格對齊 `big-two` 母版與 `POKER-GAME-SPEC.md` 10 項憲法核對清單。
- **核心原則**：純休閒免費娛樂、零真錢賭博邊界，純虛擬計分。
- **真人授權原話（2026-12-25）**：啟動階段二並行衝刺十三支與撿紅點，完成實作與 6 道品質驗收後直接執行 `git & gh`（`peterkuo/chinese-poker` + GitHub Pages）並同步更新公開清單 `webApps`。

## 💡 第二層：給人看的技術真相與決策依據

1. **發牌零信任＋擺牌防偷看雙重保護**：線上 P2P 採母版 `mental-poker.js` 257-bit SRA 可交換加密發每人 13 張手牌，再疊加十三支專屬的 **SHA-256 Commit-Reveal 同步鎖定**（純 JS 同步 FIPS 180-4 SHA-256，可在非 HTTPS 區網與 `file://` 運作）：所有玩家先廣播 commitment hash，全員鎖定後才揭露三墩並驗證 hash 与 13 張守恆，防止先鎖定者被偷看後改擺。
2. **「三順子」與「三同花」必須精確拆解驗證**：十三支特殊牌型若只看點數直方圖容易誤判（例如帶重牌無法拆出 3-5-5 順子）；本實作採精確 DFS 回溯驗證 `findThreeStraightsSplit`、`findThreeFlushesSplit` 與 `hasThreeStraightFlushes`，並由獨立 Reference Model 交叉差分測試。
3. **CRN + 高頭墩種子搜尋壓低雜訊與避免遺漏神操作**：十三支 13 張共有 72,072 種 3-5-5 分堆；單純從尾墩貪婪選牌容易漏掉「拆鐵支湊衝三 A + 尾同花順」等高 EV 解法。L6 透過「高頭墩種子搜尋（衝三與高對優先）+ 72 組 CRN 模擬對抗強對手啟發式」達成高穩定度且 P95 僅 ~490ms。
4. **避免 JS `-0` 污染分數與嚴格比對**：零和結算中對零取負會產生 `-0`，實作端統一 `res.delta === 0 ? 0 : -res.delta`，避免顯示 `-0` 或觸發 `Object.is` 測試失敗。

## ⭐ 第三層：核心決策與踩坑解法

- **跨長度（3 張 vs 5 張）倒水判定**：重疊比較鍵相等時（例如頭墩 A-A-K vs 中墩 A-A-K-5-4），5 張墩因額外踢腳勝出，不算頭墩倒水；但頭墩 A-A-K vs 中墩 A-A-Q-5-4 則 K > Q 判定頭墩倒水。
- **零和打槍與全壘打**：每對玩家 `(i, j)` 得分互為相反數，全壘打同樣對三家兩兩互反加倍或加分，確保 4 家總和恆等於 `0`。
- **靜態規範踩坑避雷**：`verify.mjs` 檢查 `offline.html` 不可出現 `location.reload` 字串（全域錯誤逃生改用 `location.replace(location.href)`），且 `zh-TW`/`zh-CN` 的 `fixedVersion` 須明確包含 `HTML` 字樣。

## 📥 第四層：近期收件區（待壓縮）

（目前無）

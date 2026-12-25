# Chinese Poker

Live app: https://peterkuo.github.io/chinese-poker/
Public app directory: https://peterkuo.github.io/webApps/

A minimalist, zero-dependency 4-player **Chinese Poker** (十三支 / Pusoy / Capsa Susun) web app designed for casual entertainment using virtual scoring only (no real money, deposits, or gambling).

## Features

- **Flexible 4-Player Tables**: Play Solo vs AI, Pass & Play (with fullscreen anti-peek handoff curtain), or Online P2P mixed with AI fill-in seats (Lv.1–Lv.6).
- **Intuitive 3-5-5 Arrangement**: Tap to fill Front (3), Middle (5), and Back (5) slots, tap two placed cards to swap, drag-and-drop, one-tap Smart Sort (rank or suit), instant foul prevention (Front ≤ Middle ≤ Back), and automatic special-hand detection (Royal Dragon, Dragon, Three Straight Flushes, Six Pairs, Three Straights, Three Flushes, and more).
- **Zero-Trust Online P2P**: 4-character room codes, QR invites (`?room=XXXX`), up to 8 read-only spectators, Mental Poker commutative SRA shuffling (`dealHands`), **SHA-256 Commit-Reveal simultaneous locking** (prevents peeking before showdown), post-round key proof verification, 90-second reconnect window, voluntary AI handover, and transparent host-delegated AI labeling.
- **Human-Ceiling AI & Real-Time Evaluation (`◎ Eval`)**: Strict information isolation (AI never sees opponents' hidden cards), structured 3-5-5 candidate enumeration with pruning, Common Random Numbers (CRN) Monte Carlo EV simulation (factoring bonuses, scoops/shoots, homeruns, and specials), calibrated Lv.1–Lv.6 ladder, and live comparison against your current arrangement.
- **Rule Variants (Synced Everywhere)**: Taiwan Default, Standard 1-1-1, Hong Kong/SEA, and Casual presets plus switches for A-2-3-4-5 straight ranking, bonus tables, shoot/homerun multipliers, foul handling, tie-breaking, and special hands. Rules are synced across URLs, game records, puzzles, P2P lobbies, and AI.
- **Records, Showdown & Puzzles**: Round-by-round showdown comparisons (Front → Middle → Back + shoots/homeruns), persistent multi-round scoreboard (separate solo/multiplayer), record export/import with paste-to-restore (`CHINESE-POKER-RECORD v1`), and 10 classic high-difficulty arrangement puzzles with shareable links and QR codes.
- **Offline & 18 Languages**: Pure SVG cards (classic red/black or colorblind-friendly 4-color suits), 4 restful felt themes, dual-pane desktop / 3-tab mobile layout, 18 localized languages (including Arabic RTL), and a self-contained downloadable `offline.html` (`Ctrl+S` / `⌘S`).

## Install on Home Screen & Offline Use

- **iPhone / iPad (Safari)**: Open the live URL, tap **Share → Add to Home Screen** (enable **Open as Web App** if shown). Installed copies update manually from **? → Check for updates and install**.
- **Android (Chrome)**: Open the live URL, tap **More → Install and create shortcut → Install** (or **Add to Home screen**).
- **Offline HTML**: Use **? → Download offline HTML** or press `Ctrl+S` / `⌘S` for a fixed-version standalone file (online P2P rooms require the live web version).

## Privacy & Analytics

All game state and cumulative scores stay locally in your browser. Online page views on `https://peterkuo.github.io/chinese-poker/` send a single anonymous cookieless hit to GoatCounter without URL parameters, room codes, hands, or personal input. Offline files and local previews send nothing.

## Development

```sh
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

## Author & License

I write under the pen name **TaiOne**, which sounds like Taiwan. Hope you enjoy these little tools and grow a bit fonder of Taiwan too.

Released under the [MIT License](./LICENSE). Copyright (c) 2026 TaiOne.

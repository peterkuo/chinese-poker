// Gate 6: Real Headless Microsoft Edge CDP Dual-Viewport & Dual-Tab P2P E2E Verification
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAllowedPreviewFile } from './preview.mjs';

const EDGE_PATHS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
];
const BROWSER = EDGE_PATHS.find(p => existsSync(p));
if (!BROWSER) throw new Error('No Chromium/Edge binary found for E2E.');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml'
};

function startStaticServer(rootDir) {
  const server = createServer(async (req, res) => {
    const p = new URL(req.url, 'http://127.0.0.1').pathname;
    const file = p === '/' ? 'index.html' : p.slice(1);
    if (isAllowedPreviewFile(file)) {
      try {
        const data = await readFile(join(rootDir, file));
        res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(data);
        return;
      } catch { /* fallthrough */ }
    }
    res.writeHead(404).end();
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('Eval error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result?.value;
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

const wait = ms => new Promise(r => setTimeout(r, ms));
const rootDir = resolve('.');
const { server, url } = await startStaticServer(rootDir);
const userData = mkdtempSync(join(tmpdir(), 'cpk-edge-'));
const debugPort = 9322 + Math.floor(Math.random() * 400);
const proc = spawn(BROWSER, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${userData}`,
  'about:blank'
], { stdio: 'ignore' });

async function getJSON(u) {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(u); if (r.ok) return r.json(); } catch { /* retry */ }
    await wait(150);
  }
  throw new Error('CDP endpoint timeout: ' + u);
}

async function openTab(targetUrl) {
  const res = await fetch(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' });
  const info = await res.json();
  const c = new CDPClient(info.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Network.enable');
  await c.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {});
  await c.send('Page.setDownloadBehavior', { behavior: 'deny' }).catch(() => {});
  return { client: c, id: info.id };
}

try {
  await getJSON(`http://127.0.0.1:${debugPort}/json/version`);
  const errors = [];
  const watch = (c, label) => {
    c.ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') errors.push(`[${label}] exception: ${m.params?.exceptionDetails?.text}`);
      if (m.method === 'Runtime.consoleAPICalled' && m.params?.type === 'error') errors.push(`[${label}] console.error: ${JSON.stringify(m.params.args)}`);
    });
  };

  // 1. Desktop 1280x800 dual-pane + special detect + eval + QR + showdown + undo/redo + IO
  const desk = await openTab(url + '?lang=zh-TW');
  watch(desk.client, 'desktop');
  await desk.client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await wait(700);

  const dInfo = await desk.client.eval(`(() => {
    const tbl = document.querySelector('.pane-table').getBoundingClientRect();
    const top = document.querySelector('.topbar').getBoundingClientRect();
    const side = document.querySelector('.pane-side').getBoundingClientRect();
    const slot = document.querySelector('.slot-empty, .slot-card-btn')?.getBoundingClientRect();
    const trayCard = document.querySelector('#trayHand .tray-card-btn')?.getBoundingClientRect();
    const felt = document.querySelector('.table-felt');
    const seat0 = document.getElementById('seat0Name')?.getBoundingClientRect();
    const hitTray = trayCard ? document.elementFromPoint(trayCard.left + trayCard.width / 2, trayCard.top + trayCard.height / 2) : null;
    return {
      lang: document.documentElement.lang,
      version: document.getElementById('version')?.textContent,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      hasSide: getComputedStyle(document.querySelector('.pane-side')).display !== 'none',
      mobileTabsHidden: getComputedStyle(document.querySelector('.mobile-tabs')).display === 'none',
      traySvgCount: document.querySelectorAll('#trayHand svg.pcard-svg').length,
      undoText: document.getElementById('undoBtn')?.textContent,
      fwdText: document.getElementById('redoBtn')?.textContent,
      moreAppsHref: document.getElementById('moreAppsLink')?.href,
      tableTop: Math.round(tbl.top),
      topbarTop: Math.round(top.top),
      tableRight: Math.round(tbl.right),
      topbarLeft: Math.round(top.left),
      sideLeft: Math.round(side.left),
      tableHeight: Math.round(tbl.height),
      feltOverflowY: felt ? felt.scrollHeight > felt.clientHeight + 2 : false,
      slotW: slot ? Math.round(slot.width) : 0,
      trayCardW: trayCard ? Math.round(trayCard.width) : 0,
      trayHitOk: !!(hitTray && hitTray.closest('#trayHand .tray-card-btn')),
      seat0W: seat0 ? Math.round(seat0.width) : 0,
      seat0Clipped: (() => { const el = document.getElementById('seat0Name'); return el ? el.scrollWidth > el.clientWidth + 1 : true; })(),
      evalTagIsButton: document.getElementById('evalStatusTag')?.tagName === 'BUTTON',
      hasResultCloseBtn: document.getElementById('resultCloseBtn')?.tagName === 'BUTTON'
    };
  })()`);
  assert.equal(dInfo.lang, 'zh-TW');
  assert.match(dInfo.version, /^v\d{3,} by TaiOne$/);
  assert.equal(dInfo.overflow, false, 'Desktop horizontal overflow!');
  assert.equal(dInfo.hasSide, true);
  assert.equal(dInfo.mobileTabsHidden, true);
  assert.equal(dInfo.traySvgCount, 13, 'Must render 13 SVG cards in tray');
  assert.ok(Math.abs(dInfo.tableTop - dInfo.topbarTop) <= 2, `Desktop left table top (${dInfo.tableTop}) must align with right topbar top (${dInfo.topbarTop})`);
  assert.ok(dInfo.tableRight <= dInfo.topbarLeft + 2, `Desktop left table (${dInfo.tableRight}) must sit left of topbar (${dInfo.topbarLeft})`);
  assert.ok(dInfo.tableHeight >= 760, `Desktop table height must span full viewport height, got ${dInfo.tableHeight}`);
  assert.equal(dInfo.feltOverflowY, false, 'Desktop table-felt must not overflow vertically at 1280x800');
  assert.ok(dInfo.slotW >= 80, `Desktop lane cards should scale up comfortably (>=80px), got ${dInfo.slotW}px`);
  assert.equal(dInfo.trayHitOk, true, 'Desktop tray card center must pass elementFromPoint hit-test');
  assert.equal(dInfo.seat0Clipped, false, 'Player seat compass label must not be truncated');
  assert.equal(dInfo.evalTagIsButton, true, '#evalStatusTag must be a real <button>');
  assert.equal(dInfo.hasResultCloseBtn, true, '#resultCloseBtn must be a real <button>');

  // Verify R163 shell swatches + dark-mode tokens + custom contrast + Online Lobby in Mode menu + sidebar resizer
  await desk.client.eval(`document.getElementById('help').click()`);
  await wait(120);
  const darkCheck = await desk.client.eval(`(() => {
    document.querySelector('#helpShellSwatches [data-swatch="pineDark"]').click();
    const cs = getComputedStyle(document.documentElement);
    const cardBg = document.querySelector('#trayHand svg.pcard-svg rect')?.getAttribute('fill');
    const langInHelp = !!document.querySelector('#helpDialog #language');
    return { shell: document.documentElement.dataset.shell, tone: document.documentElement.dataset.themeTone, bg: cs.getPropertyValue('--bg').trim(), suitRed: cs.getPropertyValue('--suit-red').trim(), cardBg, langInHelp };
  })()`);
  assert.equal(darkCheck.shell, 'pineDark');
  assert.equal(darkCheck.tone, 'dark');
  assert.equal(darkCheck.bg, '#17211d');
  assert.equal(darkCheck.suitRed, '#ff8c82');
  assert.equal(darkCheck.cardBg, '#fbfaf6', 'Playing card face must stay high-contrast light');
  assert.equal(darkCheck.langInHelp, true, '#language must be inside #helpDialog');
  await desk.client.eval(`document.querySelector('#helpShellSwatches [data-swatch="warm"]').click(); document.getElementById('helpDialog').close();`);
  const lobbyCheck = await desk.client.eval(`(() => {
    const homeP2P = [...document.querySelectorAll('.topbar button, .mobile-quickbar button, .side-toolbar button')].some(b => /p2p|連線/i.test(b.textContent || ''));
    document.getElementById('modeBtn').click();
    const title = document.querySelector('#p2pLobbyBox .p2p-lobby-title')?.textContent || '';
    document.querySelector('#modeSegRow [data-mode="p2p"]').click();
    const visible = !document.getElementById('p2pLobbyBox').hidden;
    document.getElementById('modeDialog').close();
    const sideW0 = Math.round(document.getElementById('paneSide').getBoundingClientRect().width);
    const resizerOk = getComputedStyle(document.getElementById('sideResizer')).display !== 'none';
    return { homeP2P, title, visible, sideW0, resizerOk };
  })()`);
  assert.equal(lobbyCheck.homeP2P, false, 'Solo screen must not expose P2P button outside Mode menu');
  assert.ok(lobbyCheck.title.includes('連線大廳'), 'Mode dialog P2P box must have Online Lobby heading');
  assert.equal(lobbyCheck.visible, true, 'Online Lobby must open when P2P mode is selected');
  assert.equal(lobbyCheck.resizerOk, true, 'Desktop sidebar resizer must be visible');
  assert.match(dInfo.undoText, /悔棋/);
  assert.match(dInfo.fwdText, /前進/);
  assert.doesNotMatch(dInfo.fwdText, /重做/);
  assert.equal(dInfo.moreAppsHref, 'https://peterkuo.github.io/webApps/');

  // Button Liveness Audit (POKER-GAME-SPEC Gate 6):
  // (a) Clicking Back lane header then tapping tray card must fill BACK (not Front!)
  await desk.client.eval(`document.getElementById('laneHeadBack').click(); document.querySelector('#trayHand .tray-card-btn').click();`);
  await wait(120);
  const afterBackPick = await desk.client.eval(`({ placed: window.ChinesePokerApp.getState().placed, undoDisabled: document.getElementById('undoBtn').disabled })`);
  assert.equal(afterBackPick.placed.back.length, 1, 'Clicking Back lane header must direct tapped cards to Back lane');
  assert.equal(afterBackPick.placed.front.length, 0);
  assert.equal(afterBackPick.undoDisabled, false, 'Undo button must be enabled during arrangement');
  // (b) Undo during arrangement removes that card, Forward restores it
  await desk.client.eval(`document.getElementById('undoBtn').click()`);
  await wait(80);
  assert.equal(await desk.client.eval(`window.ChinesePokerApp.getState().placed.back.length`), 0);
  await desk.client.eval(`document.getElementById('redoBtn').click()`);
  await wait(80);
  assert.equal(await desk.client.eval(`window.ChinesePokerApp.getState().placed.back.length`), 1);

  // (c) Clicking Eval button while desktop right pane is on Record must AUTO-SWITCH to Eval tab!
  assert.equal(await desk.client.eval(`document.getElementById('paneSide').getAttribute('data-side-tab')`), 'record');
  await desk.client.eval(`document.getElementById('evalToggleBtn').click();`);
  await wait(450);
  assert.equal(await desk.client.eval(`document.getElementById('paneSide').getAttribute('data-side-tab')`), 'eval', 'Eval button must auto-switch right pane to Eval tab');
  const evalTxt = await desk.client.eval(`document.getElementById('evalBody').textContent`);
  assert.ok(evalTxt.includes('EV'), 'Eval panel should display EV analysis');
  // Clicking #evalStatusTag directly toggles Eval off and back on (no false affordance!)
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(80);
  assert.equal(await desk.client.eval(`window.ChinesePokerApp.getState().evalOpen`), false, 'Clicking #evalStatusTag must toggle Eval off');
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`window.ChinesePokerApp.getState().evalOpen`), true, 'Clicking #evalStatusTag must toggle Eval back on');

  // (d) Mode dialog empty room code Join button must show toast (never silent)
  await desk.client.eval(`document.getElementById('modeBtn').click(); document.querySelector('#modeSegRow [data-mode="p2p"]').click(); document.getElementById('joinRoomBtn').click();`);
  await wait(120);
  const toastAfterEmptyJoin = await desk.client.eval(`document.getElementById('appToast').textContent`);
  assert.ok(toastAfterEmptyJoin.length > 0, 'Empty room Join must show toast feedback');
  await desk.client.eval(`document.getElementById('modeDialog').close()`);

  // Share Dialog QR <svg> check
  await desk.client.eval(`document.getElementById('shareBtn').click()`);
  await wait(200);
  const qrCheck = await desk.client.eval(`(() => {
    const svg = document.querySelector('#shareQrBox svg');
    if (!svg) return { ok: false };
    const r = svg.getBoundingClientRect();
    return { ok: r.width >= 100 && r.height >= 100 && !!svg.querySelector('path'), w: r.width, h: r.height };
  })()`);
  assert.equal(qrCheck.ok, true, 'QR <svg> must render visibly');
  await desk.client.eval(`document.getElementById('shareDialog').close()`);

  // Load Dragon puzzle (p5-three-straights) -> verify auto-detection banner & one-tap declare showdown
  await desk.client.eval(`window.ChinesePokerApp.loadPuzzle('p5-three-straights')`);
  await wait(200);
  assert.equal(await desk.client.eval(`!document.getElementById('specialBanner').hidden`), true, 'Dragon special banner must appear');
  await desk.client.eval(`document.getElementById('declareSpecialBtn').click();`);
  await wait(150);
  await desk.client.eval(`document.getElementById('submitBtn').click();`);
  await wait(250);
  assert.equal(await desk.client.eval(`window.ChinesePokerApp.getState().phase`), 'ended');

  // (e) Showdown Review button hides overlay, disables invalid actions, and turns submitBtn into "Show Result" to reopen!
  await desk.client.eval(`document.getElementById('resultReplayBtn').click()`);
  await wait(120);
  const reviewCheck = await desk.client.eval(`({
    overlayHidden: document.getElementById('roundResult').hidden,
    submitDisabled: document.getElementById('submitBtn').disabled,
    suggestDisabled: document.getElementById('suggestBtn').disabled,
    clearDisabled: document.getElementById('clearBtn').disabled
  })`);
  assert.equal(reviewCheck.overlayHidden, true);
  assert.equal(reviewCheck.submitDisabled, false, 'Submit button must become enabled "Show Result" during review');
  assert.equal(reviewCheck.suggestDisabled, true, 'Suggest button must be disabled in ended phase');
  assert.equal(reviewCheck.clearDisabled, true, 'Clear button must be disabled in ended phase');
  await desk.client.eval(`document.getElementById('submitBtn').click()`);
  await wait(100);
  assert.equal(await desk.client.eval(`document.getElementById('roundResult').hidden`), false, 'Clicking "Show Result" must reopen showdown overlay');
  // Close showdown overlay via the new subtle × close button
  await desk.client.eval(`document.getElementById('resultCloseBtn').click()`);
  await wait(100);
  assert.equal(await desk.client.eval(`document.getElementById('roundResult').hidden`), true, 'Clicking #resultCloseBtn (×) must close showdown overlay');
  await desk.client.eval(`document.getElementById('submitBtn').click()`);
  await wait(100);
  assert.equal(await desk.client.eval(`document.getElementById('roundResult').hidden`), false, 'Reopening showdown overlay after × close must work');

  // (f) Plan A: Showdown Front/Middle/Back tabs switch to 4-player ranking + pairwise breakdown, and South seat is labeled
  assert.match(await desk.client.eval(`document.getElementById('seat0Name').textContent`), /南家/, 'Player seat 0 must display South compass direction');
  await desk.client.eval(`document.querySelector('.step-btn[data-step="0"]').click()`);
  await wait(100);
  const laneRankCheck = await desk.client.eval(`({
    rankRows: document.querySelectorAll('#showdownHands .sd-rank-row').length,
    pairChips: document.querySelectorAll('#showdownHands .sd-pair-chip').length,
    hasMeHighlight: !!document.querySelector('#showdownHands .sd-rank-row.is-me')
  })`);
  assert.equal(laneRankCheck.rankRows, 4, 'Single-lane showdown must render 4 ranked players');
  assert.equal(laneRankCheck.pairChips, 3, 'Single-lane showdown must show 3 pairwise comparisons vs opponents');
  assert.equal(laneRankCheck.hasMeHighlight, true, 'Current player row must be highlighted');
  await desk.client.eval(`document.querySelector('.step-btn[data-step="all"]').click()`);
  await wait(80);
  assert.equal(await desk.client.eval(`document.querySelectorAll('#showdownHands .sd-player').length`), 4, 'All tab must restore 4 full player cards');

  // Undo -> Forward symmetry
  await desk.client.eval(`document.getElementById('undoBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`window.ChinesePokerApp.getState().phase`), 'arranging');
  await desk.client.eval(`document.getElementById('redoBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`window.ChinesePokerApp.getState().phase`), 'ended');

  // Record IO export -> paste import roundtrip
  await desk.client.eval(`document.getElementById('ioBtn').click()`);
  await wait(150);
  const recTxt = await desk.client.eval(`document.getElementById('ioTextarea').value`);
  assert.match(recTxt, /^CHINESE-POKER-RECORD v1/);
  await desk.client.eval(`document.getElementById('ioImportBtn').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`window.ChinesePokerApp.getState().phase`), 'ended');

  // 2. Mobile 390x844 full-viewport + 3 tabs preserve placed cards + 0px horizontal overflow
  const mob = await openTab(url + '?lang=zh-TW');
  watch(mob.client, 'mobile');
  await mob.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await wait(600);
  const mInfo = await mob.client.eval(`(() => {
    const tbl = document.querySelector('.pane-table').getBoundingClientRect();
    const top = document.querySelector('.topbar').getBoundingClientRect();
    const seatEl = document.getElementById('seat0Name');
    return {
      ov: document.documentElement.scrollWidth - window.innerWidth,
      topAboveTable: top.bottom <= tbl.top + 4,
      seat0Clipped: seatEl ? seatEl.scrollWidth > seatEl.clientWidth + 1 : true
    };
  })()`);
  const mOv0 = mInfo.ov;
  assert.ok(mOv0 <= 0, `Mobile table overflow: ${mOv0}px`);
  assert.equal(mInfo.topAboveTable, true, 'Mobile topbar must remain above the table');
  assert.equal(mInfo.seat0Clipped, false, 'Mobile South seat label must not be truncated');

  // Place 3 cards into Front lane, switch Record -> Eval -> Table, assert preserved!
  await mob.client.eval(`const bs = document.querySelectorAll('#trayHand .tray-card-btn'); bs[0].click(); bs[1].click(); bs[2].click();`);
  await wait(150);
  const placedBefore = await mob.client.eval(`window.ChinesePokerApp.getState().placed`);
  assert.equal(placedBefore.front.length, 3);
  await mob.client.eval(`document.getElementById('tabRecord').click()`);
  await wait(120);
  assert.ok((await mob.client.eval(`document.documentElement.scrollWidth - window.innerWidth`)) <= 0, 'Mobile record overflow');
  await mob.client.eval(`document.getElementById('tabEval').click()`);
  await wait(120);
  assert.ok((await mob.client.eval(`document.documentElement.scrollWidth - window.innerWidth`)) <= 0, 'Mobile eval overflow');
  await mob.client.eval(`document.getElementById('tabTable').click()`);
  await wait(120);
  const placedAfter = await mob.client.eval(`window.ChinesePokerApp.getState().placed`);
  assert.deepEqual(placedAfter, placedBefore, 'Mobile tab switch must preserve 3-5-5 arrangement!');

  // 3. Dual-tab P2P (Mental Poker SRA deal + Commit-Reveal)
  const host = await openTab(url + '?lang=en');
  const guest = await openTab(url + '?lang=en');
  watch(host.client, 'p2p-host');
  watch(guest.client, 'p2p-guest');
  await wait(450);
  await host.client.eval(`window.ChinesePokerApp.startLocalP2P({ isHost: true, roomCode: 'CP88', role: 'player' })`);
  await wait(600);
  await guest.client.eval(`window.ChinesePokerApp.startLocalP2P({ isHost: false, roomCode: 'CP88', role: 'player' })`);
  await wait(600);
  const hs = await host.client.eval(`window.ChinesePokerApp.getState()`);
  const gs = await guest.client.eval(`window.ChinesePokerApp.getState()`);
  assert.equal(hs.room, 'CP88');
  assert.equal(gs.room, 'CP88');
  assert.equal(gs.handCount, 13, 'P2P guest must receive 13 private SRA-dealt cards');
  assert.equal(hs.cryptoVerified, true, 'Host SRA proof must verify cleanly');

  // 4. Standalone offline.html (file://)
  const off = await openTab('file:///' + join(rootDir, 'offline.html').replaceAll('\\', '/'));
  watch(off.client, 'offline');
  await wait(450);
  assert.equal(await off.client.eval(`document.querySelectorAll('#trayHand svg.pcard-svg').length`), 13);

  assert.equal(errors.length, 0, 'Browser errors detected:\n' + errors.join('\n'));
  console.log(`PASS e2e-edge: desktop(1280x800)=0px tableH=${dInfo.tableHeight} slotW=${dInfo.slotW} trayW=${dInfo.trayCardW}, mobile(390x844)=${mOv0}px, 3-tabs-keep-lanes=OK, qr-svg=${qrCheck.w}x${qrCheck.h}, eval-toggle=OK, close-x=OK, special-dragon=OK, undo/redo/io=OK, p2p-dual-tab=OK, offline-file=OK, errors=0`);
  desk.client.close(); mob.client.close(); host.client.close(); guest.client.close(); off.client.close();
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  try { proc.kill('SIGKILL'); } catch { /* ignore */ }
  server.close();
  await wait(250);
  try { rmSync(userData, { recursive: true, force: true }); } catch { /* ignore */ }
  process.exit(process.exitCode || 0);
}

// Gate 3: Duplicate Rotation Calibration Gate for Chinese Poker Lv.1–Lv.6
// Uses same deals rotated across seats so card luck cancels out completely.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('../chinese-poker-core.js');
const AI = require('../chinese-poker-ai.js');

const args = process.argv.slice(2);
const dealsIdx = args.indexOf('--deals');
const DEALS = dealsIdx >= 0 ? Math.max(8, Number(args[dealsIdx + 1]) || 48) : 48;

const rules = C.normalizeRules(C.RULE_PRESETS.taiwan);
const rng = C.createRng(20261225);
const dealPool = Array.from({ length: DEALS }, () => C.dealFourHands(rng));

let illegalCount = 0;
const latencies = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };

function timedChoose(hand, lv, seed) {
  const t0 = performance.now();
  const s = AI.chooseSetting(hand, lv, rules, C.createRng(seed));
  latencies[lv].push(performance.now() - t0);
  if (s.special) {
    const det = C.detectSpecialHand(hand, rules);
    if (!det || det.id !== s.special) illegalCount++;
  } else {
    const chk = C.checkFoul(s, rules);
    if (chk.foul) illegalCount++;
  }
  return s;
}

// Run adjacent level matchups using Duplicate rotation (2v2: A on seats 0,2 vs B on 1,3, then swapped!)
const summary = [];
for (let lo = 1; lo <= 5; lo++) {
  const hi = lo + 1;
  let hiTotal = 0;
  let hiWins = 0;
  let matches = 0;
  for (let d = 0; d < DEALS; d++) {
    const hands = dealPool[d];
    const settingLo = hands.map((h, i) => timedChoose(h, lo, 1000 * d + 100 * lo + i));
    const settingHi = hands.map((h, i) => timedChoose(h, hi, 1000 * d + 100 * hi + i));
    // Orientation 1: hi on 0,2 ; lo on 1,3
    const r1 = C.settleRound([settingHi[0], settingLo[1], settingHi[2], settingLo[3]], rules);
    const ev1 = r1.totals[0] + r1.totals[2];
    hiTotal += ev1;
    if (ev1 > 0) hiWins++;
    matches++;
    // Orientation 2: lo on 0,2 ; hi on 1,3
    const r2 = C.settleRound([settingLo[0], settingHi[1], settingLo[2], settingHi[3]], rules);
    const ev2 = r2.totals[1] + r2.totals[3];
    hiTotal += ev2;
    if (ev2 > 0) hiWins++;
    matches++;
  }
  const avgEV = hiTotal / (matches * 2); // per seat of hi
  const winPct = (hiWins / matches) * 100;
  summary.push({ pair: `L${hi} vs L${lo}`, winPct, avgEV });
}

function p95(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
}

// Check determinism / stability for L4-L6
let jitter = 0;
for (let i = 0; i < 6; i++) {
  const h = dealPool[i][0];
  for (const lv of [4, 5, 6]) {
    const a = C.canonicalSetting(AI.chooseSetting(h, lv, rules, C.createRng(77)));
    const b = C.canonicalSetting(AI.chooseSetting(h, lv, rules, C.createRng(77)));
    if (a !== b) jitter++;
  }
}

console.log(`Calibration deals=${DEALS} (duplicate pairs=${DEALS * 2}/matchup)`);
for (const row of summary) {
  console.log(`  ${row.pair}: win=${row.winPct.toFixed(1)}%, avgEV=${row.avgEV >= 0 ? '+' : ''}${row.avgEV.toFixed(2)}`);
}
const latStr = [1, 2, 3, 4, 5, 6].map(lv => `L${lv}=${p95(latencies[lv]).toFixed(1)}ms`).join(', ');
console.log(`  P95 latency: ${latStr}`);
console.log(`  illegal=${illegalCount}, jitter=${jitter}`);

assert.equal(illegalCount, 0, 'AI produced illegal/foul arrangement!');
assert.equal(jitter, 0, 'L4-L6 must be deterministic under identical state!');
for (const row of summary) {
  assert.ok(row.avgEV >= 0, `Calibration inversion: ${row.pair} avgEV=${row.avgEV.toFixed(2)}`);
}
for (let lv = 1; lv <= 5; lv++) {
  assert.ok(p95(latencies[lv]) <= 400, `L${lv} P95 exceeded 400ms: ${p95(latencies[lv]).toFixed(1)}ms`);
}
assert.ok(p95(latencies[6]) <= 1000, `L6 P95 exceeded 1000ms: ${p95(latencies[6]).toFixed(1)}ms`);
console.log('PASS calibrate-levels');

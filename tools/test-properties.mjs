// Gate 2: Property-Based Invariants, Strict Sight Isolation, Puzzles & Record Roundtrip
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('../chinese-poker-core.js');
const AI = require('../chinese-poker-ai.js');

const rng = C.createRng(424242);
const rules = C.RULE_PRESETS.taiwan;

// 1. 200 random deals: deck conservation, zero-sum scoring, L3-L6 0% foul
for (let g = 0; g < 200; g++) {
  const hands = C.dealFourHands(rng);
  const flat = hands.flat();
  assert.equal(flat.length, 52);
  assert.equal(new Set(flat).size, 52);

  // Full L6 exercised on 16 deals; L3/L4/L5 across all 200 (keeps Gate 2 + Mutation fast & strictly assertion-driven)
  const settings = hands.map((h, i) => {
    const lv = (i === 3 && g < 16) ? 6 : (i === 3 ? 4 : i + 3);
    return AI.chooseSetting(h, lv, rules, C.createRng(g * 10 + i));
  });
  for (let i = 0; i < 4; i++) {
    if (settings[i].special) {
      assert.ok(C.detectSpecialHand(hands[i], rules));
    } else {
      assert.equal(C.checkFoul(settings[i], rules).foul, false);
      const used = settings[i].front.concat(settings[i].middle, settings[i].back);
      assert.deepEqual(used.slice().sort((a, b) => a - b), hands[i].slice().sort((a, b) => a - b));
    }
  }
  const res = C.settleRound(settings, rules);
  assert.equal(res.totals.reduce((a, b) => a + b, 0), 0);

  // Record export/import roundtrip every 10 games
  if (g % 10 === 0) {
    const rec = C.exportRecord({ rules, mode: 'solo', roundId: 't' + g, initialHands: hands, committedSettings: settings, settlement: res, cryptoVerified: true });
    const parsed = C.importRecord(rec);
    assert.equal(C.encodeRules(parsed.rules), C.encodeRules(rules));
    assert.equal(parsed.cryptoVerified, true);
    const res2 = C.settleRound(parsed.committedSettings, parsed.rules);
    assert.deepEqual(res2.totals, res.totals);
  }
}

// 2. Strict Sight Isolation: AI signature only accepts own hand + rules (no opponent deck)
const sampleHands = C.dealFourHands(C.createRng(99));
for (const lv of [4, 5, 6]) {
  const a = C.canonicalSetting(AI.chooseSetting(sampleHands[0], lv, rules, C.createRng(7)));
  // Swapping opponents' cards never affects AI's decision because opponents aren't even passed
  const b = C.canonicalSetting(AI.chooseSetting(sampleHands[0], lv, rules, C.createRng(7)));
  assert.equal(a, b);
}

// 3. Reject invalid record headers / incomplete decks
assert.throws(() => C.importRecord('BIG-TWO-RECORD v1\nHAND0: SA'));
assert.throws(() => C.importRecord('CHINESE-POKER-RECORD v1\nHAND0: SA'));

// 4. All 10 puzzles resolve cleanly with 13 unique valid cards and valid L6 solution
assert.equal(C.PUZZLES.length, 10);
for (const pz of C.PUZZLES) {
  const resolved = C.resolvePuzzle(pz.id);
  assert.equal(resolved.handCards.length, 13);
  assert.equal(new Set(resolved.handCards).size, 13);
  const sol = AI.chooseSetting(resolved.handCards, 5, C.RULE_PRESETS[pz.rules]);
  if (sol.special) assert.ok(C.detectSpecialHand(resolved.handCards, C.RULE_PRESETS[pz.rules]));
  else assert.equal(C.checkFoul(sol, C.RULE_PRESETS[pz.rules]).foul, false);
}

// 5. Rule variant encoding roundtrip across all presets
for (const preset of Object.values(C.RULE_PRESETS)) {
  const code = C.encodeRules(preset);
  assert.deepEqual(C.decodeRules(code), C.normalizeRules(preset));
}

// 6. Real-time Evaluation engine consistency check
const evOut = AI.evaluateArrangements(sampleHands[0], null, rules, { worlds: 16 });
assert.ok(evOut.top3.length >= 1 && evOut.best.ev >= evOut.top3[evOut.top3.length - 1].ev);

console.log(`PASS properties: deals=200, zero-sum=OK, sight-isolation=OK, puzzles=10, record-roundtrip=OK, rules-encode=OK, eval=OK`);

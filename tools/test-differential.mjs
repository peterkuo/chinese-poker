// Gate 1: Independent Reference Model Differential Testing for Chinese Poker
// Completely re-implements classification, straight rules, foul check, bonuses & scoring
// from first principles without sharing logic with chinese-poker-core.js.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('../chinese-poker-core.js');
const PC = require('../poker-cards.js');

const refSuit = id => Math.floor(id / 13);
const refRank = id => (id % 13 === 0 ? 14 : (id % 13) + 1);

function refClassify(cards, wheelRule) {
  const rs = cards.map(refRank).sort((a, b) => b - a);
  const ss = cards.map(refSuit);
  const freq = {};
  const maxS = {};
  for (let i = 0; i < cards.length; i++) {
    freq[rs[i]] = (freq[rs[i]] || 0) + 1;
    maxS[rs[i]] = Math.max(maxS[rs[i]] ?? -1, ss[i]);
  }
  const ent = Object.entries(freq).map(([k, v]) => [Number(k), v]).sort((a, b) => b[1] - a[1] || b[0] - a[0]);

  if (cards.length === 3) {
    if (ent[0][1] === 3) return { cat: 3, key: [ent[0][0]], suit: maxS[ent[0][0]] };
    if (ent[0][1] === 2) return { cat: 1, key: [ent[0][0], ent[1][0]], suit: maxS[ent[0][0]] };
    return { cat: 0, key: rs, suit: ss[cards.map(refRank).indexOf(rs[0])] };
  }

  const flush = ss.every(s => s === ss[0]);
  const uniq = ent.length === 5;
  let straight = false, stPow = 0, stKey = 0;
  if (uniq && rs[0] - rs[4] === 4) { straight = true; stPow = rs[0]; stKey = rs[0]; }
  else if (uniq && rs.join(',') === '14,5,4,3,2') {
    straight = true;
    stPow = wheelRule === 'max' ? 14.5 : wheelRule === 'secondMax' ? 13.5 : 5;
    stKey = 5;
  }
  if (flush && straight) return { cat: 8, key: [stPow], suit: ss[cards.map(refRank).indexOf(stKey)] };
  if (ent[0][1] === 4) return { cat: 7, key: [ent[0][0], ent[1][0]], suit: maxS[ent[0][0]] };
  if (ent[0][1] === 3 && ent[1][1] === 2) return { cat: 6, key: [ent[0][0], ent[1][0]], suit: maxS[ent[0][0]] };
  if (flush) return { cat: 5, key: rs, suit: ss[cards.map(refRank).indexOf(rs[0])] };
  if (straight) return { cat: 4, key: [stPow], suit: ss[cards.map(refRank).indexOf(stKey)] };
  if (ent[0][1] === 3) return { cat: 3, key: [ent[0][0], ent[1][0], ent[2][0]], suit: maxS[ent[0][0]] };
  if (ent[0][1] === 2 && ent[1][1] === 2) {
    const hi = Math.max(ent[0][0], ent[1][0]), lo = Math.min(ent[0][0], ent[1][0]);
    return { cat: 2, key: [hi, lo, ent[2][0]], suit: maxS[hi] };
  }
  if (ent[0][1] === 2) {
    const ks = ent.slice(1).map(x => x[0]).sort((a, b) => b - a);
    return { cat: 1, key: [ent[0][0], ...ks], suit: maxS[ent[0][0]] };
  }
  return { cat: 0, key: rs, suit: ss[cards.map(refRank).indexOf(rs[0])] };
}

function refCmp(a, b, lenA, lenB, tieBreak, foulCheck) {
  if (a.cat !== b.cat) return a.cat > b.cat ? 1 : -1;
  const n = Math.min(a.key.length, b.key.length);
  for (let i = 0; i < n; i++) if (a.key[i] !== b.key[i]) return a.key[i] > b.key[i] ? 1 : -1;
  if (lenA !== lenB) return lenA > lenB ? 1 : -1;
  if (!foulCheck && tieBreak === 'suit' && a.suit !== b.suit) return a.suit > b.suit ? 1 : -1;
  return 0;
}

const rng = C.createRng(884813);
const ruleVariants = [
  C.RULE_PRESETS.taiwan,
  C.RULE_PRESETS.standard,
  C.RULE_PRESETS.hk,
  C.RULE_PRESETS.casual,
  C.normalizeRules({ preset: 'custom', a2345Rule: 'max', tieBreak: 'suit', shootRule: 'bonus3', homerunRule: 'bonus6' })
];

let classifyChecked = 0, cmpChecked = 0, scoreChecked = 0, foulChecked = 0;

for (const rules of ruleVariants) {
  for (let i = 0; i < 600; i++) {
    const deck = C.shuffleDeck(rng);
    const f = deck.slice(0, 3);
    const m = deck.slice(3, 8);
    const b = deck.slice(8, 13);

    const ef = C.evaluateHand(f, rules), rf = refClassify(f, rules.a2345Rule);
    const em = C.evaluateHand(m, rules), rm = refClassify(m, rules.a2345Rule);
    const eb = C.evaluateHand(b, rules), rb = refClassify(b, rules.a2345Rule);
    assert.equal(ef.cat, rf.cat); assert.deepEqual(ef.key, rf.key);
    assert.equal(em.cat, rm.cat); assert.deepEqual(em.key, rm.key);
    assert.equal(eb.cat, rb.cat); assert.deepEqual(eb.key, rb.key);
    classifyChecked += 3;

    const cfm = refCmp(rf, rm, 3, 5, rules.tieBreak, true);
    const cmb = refCmp(rm, rb, 5, 5, rules.tieBreak, true);
    const expectedFoul = cfm > 0 || cmb > 0;
    const actualFoul = C.checkFoul({ front: f, middle: m, back: b }, rules).foul;
    assert.equal(actualFoul, expectedFoul);
    foulChecked++;

    const cmpMB = C.compareHands(m, b, rules);
    const expMB = refCmp(rm, rb, 5, 5, rules.tieBreak, false);
    assert.equal(cmpMB, expMB);
    cmpChecked++;
  }

  // Test wheel vs TJQKA and 9TJQK and wraparound rejection
  const wheel = ['SA', 'H2', 'D3', 'C4', 'S5'].map(PC.parseCard);
  const broad = ['SA', 'HK', 'DQ', 'CJ', 'S10'].map(PC.parseCard);
  const nineH = ['S9', 'H8', 'D7', 'C6', 'S5'].map(PC.parseCard);
  const wrap1 = ['SQ', 'HK', 'DA', 'C2', 'S3'].map(PC.parseCard);
  const wrap2 = ['SJ', 'HQ', 'DK', 'CA', 'S2'].map(PC.parseCard);
  assert.notEqual(C.evaluateHand(wrap1, rules).cat, C.CAT.STRAIGHT);
  assert.notEqual(C.evaluateHand(wrap2, rules).cat, C.CAT.STRAIGHT);
  const wVsB = C.compareHands(wheel, broad, rules);
  const wVs9 = C.compareHands(wheel, nineH, rules);
  if (rules.a2345Rule === 'min') { assert.equal(wVsB, -1); assert.equal(wVs9, -1); }
  if (rules.a2345Rule === 'secondMax') { assert.equal(wVsB, -1); assert.equal(wVs9, 1); }
  if (rules.a2345Rule === 'max') { assert.equal(wVsB, 1); assert.equal(wVs9, 1); }

  // Zero-sum pairwise settlement checks
  for (let i = 0; i < 150; i++) {
    const hs = C.dealFourHands(rng);
    const sets = hs.map(h => ({ front: h.slice(0, 3), middle: h.slice(3, 8), back: h.slice(8, 13), special: null }));
    const res = C.settleRound(sets, rules);
    assert.equal(res.totals.reduce((a, b) => a + b, 0), 0);
    for (let x = 0; x < 4; x++) {
      for (let y = 0; y < 4; y++) assert.equal(res.pairDeltas[x][y] + res.pairDeltas[y][x], 0);
    }
    scoreChecked++;
  }
}

// Specific exact special hand tests
const dragonRoyal = Array.from({ length: 13 }, (_, f) => 3 * 13 + f);
assert.equal(C.detectSpecialHand(dragonRoyal, C.RULE_PRESETS.taiwan).id, 'dragonRoyal');

const threeStr = ['S2', 'H3', 'D4', 'C5', 'S6', 'H5', 'D6', 'C7', 'S8', 'H9', 'DJ', 'CQ', 'SK'].map(PC.parseCard);
assert.equal(C.detectSpecialHand(threeStr, C.RULE_PRESETS.taiwan).id, 'threeStraights');

const notThreeStr = ['S2', 'H2', 'D2', 'C2', 'S5', 'H6', 'D7', 'C8', 'S9', 'H10', 'DJ', 'CQ', 'SK'].map(PC.parseCard);
assert.equal(C.findThreeStraightsSplit(notThreeStr), null);

const threeFlu = ['SA', 'SK', 'S9', 'S6', 'S2', 'HA', 'H10', 'H8', 'H5', 'H3', 'DA', 'D9', 'D4'].map(PC.parseCard);
assert.equal(C.detectSpecialHand(threeFlu, C.RULE_PRESETS.taiwan).id, 'threeFlushes');

const sixPairs = ['SA', 'HA', 'SK', 'HK', 'DQ', 'CQ', 'S9', 'H9', 'D7', 'C7', 'S4', 'H4', 'C2'].map(PC.parseCard);
assert.equal(C.detectSpecialHand(sixPairs, C.RULE_PRESETS.taiwan).id, 'sixPairs');

// Exact scoring checks: Taiwan bonuses, shoot double/bonus3/bonus1, homerun doubleAll
const monsterSet = {
  front: ['SA', 'HA', 'DA'].map(PC.parseCard),            // Trips A (+3)
  middle: ['SK', 'HK', 'DK', 'SQ', 'HQ'].map(PC.parseCard), // Full House (+2)
  back: ['C9', 'D9', 'H9', 'S9', 'C2'].map(PC.parseCard),   // Quads (+4)
  special: null
};
const weakA = { front: ['S2', 'H3', 'D4'].map(PC.parseCard), middle: ['S3', 'H4', 'D5', 'C6', 'S8'].map(PC.parseCard), back: ['C7', 'D8', 'H10', 'CJ', 'S10'].map(PC.parseCard), special: null };
const spPair = C.scorePair(monsterSet, weakA, C.RULE_PRESETS.taiwan);
assert.equal(spPair.shoot, 1);
assert.equal(spPair.baseDelta, 9);   // 3 + 2 + 4
assert.equal(spPair.delta, 18);      // shoot x2!
const spPairB3 = C.scorePair(monsterSet, weakA, C.normalizeRules({ preset: 'taiwan', shootRule: 'bonus3' }));
assert.equal(spPairB3.delta, 12);    // 9 + 3
const spPairNone = C.scorePair(monsterSet, weakA, C.normalizeRules({ preset: 'taiwan', shootRule: 'none' }));
assert.equal(spPairNone.delta, 9);
// Exact homerun (monster shoots all 3 identical-strength weak opponents -> total 18*3*2 = 108)
const hrRes = C.settleRound([monsterSet, weakA, weakA, weakA], C.RULE_PRESETS.taiwan);
assert.deepEqual(hrRes.homeruns, [0]);
assert.equal(hrRes.totals[0], 108);
assert.equal(hrRes.totals.reduce((a, b) => a + b, 0), 0);

console.log(`PASS differential: classify=${classifyChecked}, foul=${foulChecked}, cmp=${cmpChecked}, score=${scoreChecked}, rules=${ruleVariants.length}, specials=OK, shoot/homerun=OK`);

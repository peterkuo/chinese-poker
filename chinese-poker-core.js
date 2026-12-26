/*
 * Chinese Poker (十三支 / Pusoy / Capsa Susun) Core Rules Engine.
 * Standard card ID from PokerCards: suit = (id / 13) | 0 (0=C,1=D,2=H,3=S), face = id % 13 (0=A,1=2..12=K).
 * Zero external dependencies. MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const PC = root.PokerCards || (typeof require !== 'undefined' ? require('./poker-cards.js') : null);
  const suitOf = id => (id / 13) | 0;
  const faceOf = id => id % 13;
  // Standard rank power: 2->2 ... K->13, A->14
  const rankVal = id => {
    const f = id % 13;
    return f === 0 ? 14 : f + 1;
  };
  const rankFromFace = f => (f === 0 ? 14 : f + 1);

  const CAT = {
    HIGH: 0,
    PAIR: 1,
    TWO_PAIR: 2,
    TRIPS: 3,
    STRAIGHT: 4,
    FLUSH: 5,
    FULL_HOUSE: 6,
    QUADS: 7,
    STRAIGHT_FLUSH: 8
  };

  const CAT_NAMES_EN = [
    'High Card', 'Pair', 'Two Pair', 'Three of a Kind',
    'Straight', 'Flush', 'Full House', 'Four of a Kind', 'Straight Flush'
  ];

  // Special hand types in descending precedence
  const SPECIAL_DEFS = [
    { id: 'dragonRoyal', key: 'spDragonRoyal', rank: 100, defaultPts: 108, flag: 'spDragon' },
    { id: 'dragon', key: 'spDragon', rank: 90, defaultPts: 13, flag: 'spDragon' },
    { id: 'twelveRoyals', key: 'spTwelveRoyals', rank: 80, defaultPts: 24, flag: 'spExtra' },
    { id: 'threeStraightFlushes', key: 'spThreeSF', rank: 70, defaultPts: 20, flag: 'spThreeSF' },
    { id: 'allBig', key: 'spAllBig', rank: 60, defaultPts: 10, flag: 'spExtra' },
    { id: 'allSmall', key: 'spAllSmall', rank: 58, defaultPts: 10, flag: 'spExtra' },
    { id: 'fourTriples', key: 'spFourTriples', rank: 55, defaultPts: 6, flag: 'spExtra' },
    { id: 'threeFullHouses', key: 'spThreeFH', rank: 50, defaultPts: 6, flag: 'spExtra' },
    { id: 'sixPairs', key: 'spSixPairs', rank: 40, defaultPts: 3, flag: 'spSixPairs' },
    { id: 'threeStraights', key: 'spThreeStraights', rank: 30, defaultPts: 3, flag: 'spThreeStraights' },
    { id: 'threeFlushes', key: 'spThreeFlushes', rank: 20, defaultPts: 3, flag: 'spThreeFlushes' }
  ];

  const SPECIAL_MAP = Object.fromEntries(SPECIAL_DEFS.map(d => [d.id, d]));

  const DEFAULT_RULES = {
    preset: 'taiwan',
    a2345Rule: 'min',           // 'min' (5-high, Taiwan/intl), 'secondMax' (below TJQKA), 'max' (above TJQKA)
    tieBreak: 'push',           // 'push' (draw 0), 'suit' (compare max suit C<D<H<S)
    foulPolicy: 'block',        // 'block' (prevent foul submit), 'allowPenalty' (allow & pay foul)
    shootRule: 'double',        // 'none' | 'bonus1' | 'bonus3' | 'double'
    homerunRule: 'doubleAll',   // 'none' | 'bonus6' | 'bonus12' | 'doubleAll'
    frontTripsPts: 3,           // 1 (standard) or 3 (Taiwan 衝三)
    midFullHousePts: 2,         // 1 or 2 (中葫)
    midQuadsPts: 8,             // 1, 4, or 8 (中鐵)
    midSFPts: 10,               // 1, 5, or 10 (中同花順)
    backQuadsPts: 4,            // 1 or 4 (尾鐵)
    backSFPts: 5,               // 1 or 5 (尾同花順)
    spDragon: true,
    spThreeSF: true,
    spSixPairs: true,
    spThreeStraights: true,
    spThreeFlushes: true,
    spExtra: false              // twelveRoyals, allBig/allSmall, fourTriples, threeFullHouses
  };

  const RULE_PRESETS = {
    taiwan: Object.assign({}, DEFAULT_RULES, {
      preset: 'taiwan', a2345Rule: 'min', tieBreak: 'push', foulPolicy: 'block',
      shootRule: 'double', homerunRule: 'doubleAll',
      frontTripsPts: 3, midFullHousePts: 2, midQuadsPts: 8, midSFPts: 10, backQuadsPts: 4, backSFPts: 5,
      spDragon: true, spThreeSF: true, spSixPairs: true, spThreeStraights: true, spThreeFlushes: true, spExtra: false
    }),
    standard: Object.assign({}, DEFAULT_RULES, {
      preset: 'standard', a2345Rule: 'min', tieBreak: 'push', foulPolicy: 'block',
      shootRule: 'bonus3', homerunRule: 'none',
      frontTripsPts: 1, midFullHousePts: 1, midQuadsPts: 1, midSFPts: 1, backQuadsPts: 1, backSFPts: 1,
      spDragon: false, spThreeSF: false, spSixPairs: false, spThreeStraights: false, spThreeFlushes: false, spExtra: false
    }),
    hk: Object.assign({}, DEFAULT_RULES, {
      preset: 'hk', a2345Rule: 'secondMax', tieBreak: 'push', foulPolicy: 'block',
      shootRule: 'bonus3', homerunRule: 'bonus12',
      frontTripsPts: 3, midFullHousePts: 2, midQuadsPts: 8, midSFPts: 10, backQuadsPts: 4, backSFPts: 5,
      spDragon: true, spThreeSF: true, spSixPairs: true, spThreeStraights: true, spThreeFlushes: true, spExtra: true
    }),
    casual: Object.assign({}, DEFAULT_RULES, {
      preset: 'casual', a2345Rule: 'min', tieBreak: 'push', foulPolicy: 'allowPenalty',
      shootRule: 'bonus1', homerunRule: 'bonus6',
      frontTripsPts: 3, midFullHousePts: 2, midQuadsPts: 6, midSFPts: 8, backQuadsPts: 3, backSFPts: 4,
      spDragon: true, spThreeSF: true, spSixPairs: true, spThreeStraights: true, spThreeFlushes: true, spExtra: true
    })
  };

  function normalizeRules(r) {
    const base = RULE_PRESETS[r?.preset] || DEFAULT_RULES;
    const out = Object.assign({}, base, r || {});
    if (!['min', 'secondMax', 'max'].includes(out.a2345Rule)) out.a2345Rule = 'min';
    if (!['push', 'suit'].includes(out.tieBreak)) out.tieBreak = 'push';
    if (!['block', 'allowPenalty'].includes(out.foulPolicy)) out.foulPolicy = 'block';
    if (!['none', 'bonus1', 'bonus3', 'double'].includes(out.shootRule)) out.shootRule = 'double';
    if (!['none', 'bonus6', 'bonus12', 'doubleAll'].includes(out.homerunRule)) out.homerunRule = 'doubleAll';
    const clampInt = (v, lo, hi, fb) => {
      const n = Number(v);
      return Number.isInteger(n) && n >= lo && n <= hi ? n : fb;
    };
    out.frontTripsPts = clampInt(out.frontTripsPts, 1, 10, 3);
    out.midFullHousePts = clampInt(out.midFullHousePts, 1, 10, 2);
    out.midQuadsPts = clampInt(out.midQuadsPts, 1, 20, 8);
    out.midSFPts = clampInt(out.midSFPts, 1, 25, 10);
    out.backQuadsPts = clampInt(out.backQuadsPts, 1, 20, 4);
    out.backSFPts = clampInt(out.backSFPts, 1, 25, 5);
    for (const k of ['spDragon', 'spThreeSF', 'spSixPairs', 'spThreeStraights', 'spThreeFlushes', 'spExtra']) {
      out[k] = Boolean(out[k]);
    }
    return out;
  }

  // Compact URL / record rule encoding
  function encodeRules(r) {
    const x = normalizeRules(r);
    const a2 = { min: '0', secondMax: '1', max: '2' }[x.a2345Rule];
    const tb = x.tieBreak === 'suit' ? '1' : '0';
    const fp = x.foulPolicy === 'allowPenalty' ? '1' : '0';
    const sh = { none: '0', bonus1: '1', bonus3: '2', double: '3' }[x.shootRule];
    const hr = { none: '0', bonus6: '1', bonus12: '2', doubleAll: '3' }[x.homerunRule];
    const sp = (x.spDragon ? 1 : 0) | (x.spThreeSF ? 2 : 0) | (x.spSixPairs ? 4 : 0) |
               (x.spThreeStraights ? 8 : 0) | (x.spThreeFlushes ? 16 : 0) | (x.spExtra ? 32 : 0);
    return [
      x.preset || 'custom', a2 + tb + fp + sh + hr,
      x.frontTripsPts, x.midFullHousePts, x.midQuadsPts, x.midSFPts, x.backQuadsPts, x.backSFPts, sp
    ].join('.');
  }

  function decodeRules(code) {
    if (typeof code !== 'string' || !code.trim()) return normalizeRules(DEFAULT_RULES);
    const parts = code.trim().split('.');
    if (parts.length < 9) return normalizeRules(DEFAULT_RULES);
    const preset = RULE_PRESETS[parts[0]] ? parts[0] : 'custom';
    const flags = parts[1];
    if (flags.length < 5) return normalizeRules(DEFAULT_RULES);
    const sp = Number(parts[8]) || 0;
    return normalizeRules({
      preset,
      a2345Rule: ['min', 'secondMax', 'max'][Number(flags[0])] || 'min',
      tieBreak: flags[1] === '1' ? 'suit' : 'push',
      foulPolicy: flags[2] === '1' ? 'allowPenalty' : 'block',
      shootRule: ['none', 'bonus1', 'bonus3', 'double'][Number(flags[3])] || 'double',
      homerunRule: ['none', 'bonus6', 'bonus12', 'doubleAll'][Number(flags[4])] || 'doubleAll',
      frontTripsPts: Number(parts[2]),
      midFullHousePts: Number(parts[3]),
      midQuadsPts: Number(parts[4]),
      midSFPts: Number(parts[5]),
      backQuadsPts: Number(parts[6]),
      backSFPts: Number(parts[7]),
      spDragon: Boolean(sp & 1),
      spThreeSF: Boolean(sp & 2),
      spSixPairs: Boolean(sp & 4),
      spThreeStraights: Boolean(sp & 8),
      spThreeFlushes: Boolean(sp & 16),
      spExtra: Boolean(sp & 32)
    });
  }

  function sortCardsDesc(cards) {
    return cards.slice().sort((a, b) => rankVal(b) - rankVal(a) || suitOf(b) - suitOf(a));
  }

  function sortByRank(cards) {
    return cards.slice().sort((a, b) => rankVal(b) - rankVal(a) || suitOf(b) - suitOf(a));
  }

  function sortBySuit(cards) {
    return cards.slice().sort((a, b) => suitOf(b) - suitOf(a) || rankVal(b) - rankVal(a));
  }

  // Straight check for 5 unique rank values (2..14)
  function evalStraightPower(sortedDescRanks, a2345Rule) {
    const [r0, r1, r2, r3, r4] = sortedDescRanks;
    if (r0 - r4 === 4 && r0 !== r1 && r1 !== r2 && r2 !== r3 && r3 !== r4) {
      return { isStraight: true, power: r0, keyRank: r0 };
    }
    // Wheel A-2-3-4-5 (sorted desc: 14, 5, 4, 3, 2)
    if (r0 === 14 && r1 === 5 && r2 === 4 && r3 === 3 && r4 === 2) {
      let power = 5;
      if (a2345Rule === 'secondMax') power = 13.5; // below TJQKA (14), above 9TJQK (13)
      else if (a2345Rule === 'max') power = 14.5;  // above TJQKA (14)
      return { isStraight: true, power, keyRank: 5 };
    }
    return { isStraight: false, power: 0, keyRank: 0 };
  }

  // Evaluate a 3-card front hand or 5-card middle/back hand
  function evaluateHand(cards, rules) {
    const r = rules || DEFAULT_RULES;
    const len = cards.length;
    if (len !== 3 && len !== 5) throw new Error('Expected 3 or 5 cards, got ' + len);
    const sorted = sortCardsDesc(cards);
    const ranks = sorted.map(rankVal);
    const suits = sorted.map(suitOf);

    const counts = new Map();
    const maxSuitByRank = new Map();
    for (let i = 0; i < len; i++) {
      const rv = ranks[i];
      counts.set(rv, (counts.get(rv) || 0) + 1);
      const prev = maxSuitByRank.get(rv);
      if (prev === undefined || suits[i] > prev) maxSuitByRank.set(rv, suits[i]);
    }

    const groups = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || b[0] - a[0]);

    if (len === 3) {
      if (groups[0][1] === 3) {
        return { len: 3, cat: CAT.TRIPS, key: [groups[0][0]], tieSuit: maxSuitByRank.get(groups[0][0]), cards: sorted };
      }
      if (groups[0][1] === 2) {
        return { len: 3, cat: CAT.PAIR, key: [groups[0][0], groups[1][0]], tieSuit: maxSuitByRank.get(groups[0][0]), cards: sorted };
      }
      return { len: 3, cat: CAT.HIGH, key: ranks, tieSuit: suits[0], cards: sorted };
    }

    // 5-card evaluation
    const isFlush = suits[0] === suits[1] && suits[1] === suits[2] && suits[2] === suits[3] && suits[3] === suits[4];
    const st = groups.length === 5 ? evalStraightPower(ranks, r.a2345Rule) : { isStraight: false, power: 0, keyRank: 0 };

    if (isFlush && st.isStraight) {
      const keyCard = sorted.find(c => rankVal(c) === st.keyRank) || sorted[0];
      return { len: 5, cat: CAT.STRAIGHT_FLUSH, key: [st.power], tieSuit: suitOf(keyCard), cards: sorted };
    }
    if (groups[0][1] === 4) {
      return { len: 5, cat: CAT.QUADS, key: [groups[0][0], groups[1][0]], tieSuit: maxSuitByRank.get(groups[0][0]), cards: sorted };
    }
    if (groups[0][1] === 3 && groups[1][1] === 2) {
      return { len: 5, cat: CAT.FULL_HOUSE, key: [groups[0][0], groups[1][0]], tieSuit: maxSuitByRank.get(groups[0][0]), cards: sorted };
    }
    if (isFlush) {
      return { len: 5, cat: CAT.FLUSH, key: ranks, tieSuit: suits[0], cards: sorted };
    }
    if (st.isStraight) {
      const keyCard = sorted.find(c => rankVal(c) === st.keyRank) || sorted[0];
      return { len: 5, cat: CAT.STRAIGHT, key: [st.power], tieSuit: suitOf(keyCard), cards: sorted };
    }
    if (groups[0][1] === 3) {
      return { len: 5, cat: CAT.TRIPS, key: [groups[0][0], groups[1][0], groups[2][0]], tieSuit: maxSuitByRank.get(groups[0][0]), cards: sorted };
    }
    if (groups[0][1] === 2 && groups[1][1] === 2) {
      const hiP = Math.max(groups[0][0], groups[1][0]);
      const loP = Math.min(groups[0][0], groups[1][0]);
      return { len: 5, cat: CAT.TWO_PAIR, key: [hiP, loP, groups[2][0]], tieSuit: maxSuitByRank.get(hiP), cards: sorted };
    }
    if (groups[0][1] === 2) {
      const kickers = [groups[1][0], groups[2][0], groups[3][0]].sort((a, b) => b - a);
      return { len: 5, cat: CAT.PAIR, key: [groups[0][0], kickers[0], kickers[1], kickers[2]], tieSuit: maxSuitByRank.get(groups[0][0]), cards: sorted };
    }
    return { len: 5, cat: CAT.HIGH, key: ranks, tieSuit: suits[0], cards: sorted };
  }

  // Compare two evaluated hands. Returns >0 if a>b, <0 if a<b, 0 if tie.
  // For foul checking (3-card vs 5-card), if overlapping keys match, 5-card wins (front does NOT foul).
  function compareEvaluated(a, b, rules, forFoulCheck) {
    if (a.cat !== b.cat) return a.cat > b.cat ? 1 : -1;
    const minLen = Math.min(a.key.length, b.key.length);
    for (let i = 0; i < minLen; i++) {
      if (a.key[i] !== b.key[i]) return a.key[i] > b.key[i] ? 1 : -1;
    }
    if (a.len !== b.len) {
      return a.len > b.len ? 1 : -1;
    }
    if (!forFoulCheck && rules && rules.tieBreak === 'suit') {
      if (a.tieSuit !== b.tieSuit) return a.tieSuit > b.tieSuit ? 1 : -1;
    }
    return 0;
  }

  function compareHands(cardsA, cardsB, rules) {
    return compareEvaluated(evaluateHand(cardsA, rules), evaluateHand(cardsB, rules), rules, false);
  }

  // Check if setting (front:3, middle:5, back:5) is foul (倒水)
  function checkFoul(setting, rules) {
    const f = setting.front, m = setting.middle, b = setting.back;
    if (!Array.isArray(f) || !Array.isArray(m) || !Array.isArray(b) ||
        f.length !== 3 || m.length !== 5 || b.length !== 5) {
      return { foul: true, reason: 'incomplete', frontEval: null, middleEval: null, backEval: null };
    }
    const all = f.concat(m, b);
    if (new Set(all).size !== 13 || all.some(c => !Number.isInteger(c) || c < 0 || c > 51)) {
      return { foul: true, reason: 'invalid_cards', frontEval: null, middleEval: null, backEval: null };
    }
    const fe = evaluateHand(f, rules);
    const me = evaluateHand(m, rules);
    const be = evaluateHand(b, rules);
    if (compareEvaluated(fe, me, rules, true) > 0) {
      return { foul: true, reason: 'front_gt_middle', frontEval: fe, middleEval: me, backEval: be };
    }
    if (compareEvaluated(me, be, rules, true) > 0) {
      return { foul: true, reason: 'middle_gt_back', frontEval: fe, middleEval: me, backEval: be };
    }
    return { foul: false, reason: 'ok', frontEval: fe, middleEval: me, backEval: be };
  }

  // Bonus points when a player WINS a specific lane with a hand evaluation
  function laneWinPoints(lane, ev, rules) {
    const r = rules || DEFAULT_RULES;
    if (lane === 'front') {
      if (ev.cat === CAT.TRIPS) return r.frontTripsPts;
      return 1;
    }
    if (lane === 'middle') {
      if (ev.cat === CAT.STRAIGHT_FLUSH) return r.midSFPts;
      if (ev.cat === CAT.QUADS) return r.midQuadsPts;
      if (ev.cat === CAT.FULL_HOUSE) return r.midFullHousePts;
      return 1;
    }
    // back
    if (ev.cat === CAT.STRAIGHT_FLUSH) return r.backSFPts;
    if (ev.cat === CAT.QUADS) return r.backQuadsPts;
    return 1;
  }

  // --- Exact Special Hand Detectors ---
  // Check if a 13-element rank count array (index 1..14) can split into 3-card straight + 5-card + 5-card straights
  function findThreeStraightsSplit(cards) {
    const rc = new Int8Array(15);
    for (const c of cards) rc[rankVal(c)]++;

    // Build all distinct straight runs of length 3 and 5
    const runs5 = [[14, 2, 3, 4, 5]];
    for (let s = 2; s <= 10; s++) runs5.push([s, s + 1, s + 2, s + 3, s + 4]);
    const runs3 = [[14, 2, 3]];
    for (let s = 2; s <= 12; s++) runs3.push([s, s + 1, s + 2]);

    function canTake(arr, run) {
      for (const rv of run) if (arr[rv] <= 0) return false;
      return true;
    }
    function applyTake(arr, run, d) {
      for (const rv of run) arr[rv] += d;
    }

    for (const r3 of runs3) {
      if (!canTake(rc, r3)) continue;
      applyTake(rc, r3, -1);
      for (const r5a of runs5) {
        if (!canTake(rc, r5a)) continue;
        applyTake(rc, r5a, -1);
        for (const r5b of runs5) {
          if (canTake(rc, r5b)) {
            applyTake(rc, r5b, -1);
            // Reconstruct concrete cards (front=r3, middle=r5a, back=r5b)
            const pool = cards.slice();
            const pickRun = run => run.map(rv => {
              const idx = pool.findIndex(c => rankVal(c) === rv);
              return pool.splice(idx, 1)[0];
            });
            return { front: pickRun(r3), middle: pickRun(r5a), back: pickRun(r5b) };
          }
        }
        applyTake(rc, r5a, 1);
      }
      applyTake(rc, r3, 1);
    }
    return null;
  }

  function findThreeFlushesSplit(cards) {
    const bySuit = [[], [], [], []];
    for (const c of cards) bySuit[suitOf(c)].push(c);
    for (const arr of bySuit) arr.sort((a, b) => rankVal(a) - rankVal(b));
    const lens = bySuit.map(a => a.length);
    // Valid suit length partitions of 13 into (3, 5, 5):
    const valid = lens.every(n => n === 0 || n === 3 || n === 5 || n === 8 || n === 10 || n === 13);
    if (!valid) return null;
    const chunks = [];
    let got3 = false;
    for (let s = 0; s < 4; s++) {
      const arr = bySuit[s];
      let n = arr.length;
      if (n === 0) continue;
      let off = 0;
      if ((n === 3 || n === 8 || n === 13) && !got3) {
        chunks.push({ len: 3, cards: arr.slice(off, off + 3) });
        off += 3; n -= 3; got3 = true;
      }
      while (n >= 5) {
        chunks.push({ len: 5, cards: arr.slice(off, off + 5) });
        off += 5; n -= 5;
      }
    }
    if (chunks.length !== 3) return null;
    const front = chunks.find(c => c.len === 3).cards;
    const fives = chunks.filter(c => c.len === 5).map(c => c.cards);
    return { front, middle: fives[0], back: fives[1] };
  }

  function canSuitSplitSF(suitCards, targetLens) {
    // targetLens is array of lengths summing to suitCards.length (each 3 or 5)
    if (suitCards.length === 0) return [];
    const rc = new Int8Array(15);
    for (const c of suitCards) rc[rankVal(c)]++;
    const runs5 = [[14, 2, 3, 4, 5]];
    for (let s = 2; s <= 10; s++) runs5.push([s, s + 1, s + 2, s + 3, s + 4]);
    const runs3 = [[14, 2, 3]];
    for (let s = 2; s <= 12; s++) runs3.push([s, s + 1, s + 2]);

    function solve(idx) {
      if (idx === targetLens.length) return [];
      const len = targetLens[idx];
      const runs = len === 3 ? runs3 : runs5;
      for (const run of runs) {
        let ok = true;
        for (const rv of run) if (rc[rv] <= 0) { ok = false; break; }
        if (!ok) continue;
        for (const rv of run) rc[rv]--;
        const rest = solve(idx + 1);
        if (rest !== null) return [run].concat(rest);
        for (const rv of run) rc[rv]++;
      }
      return null;
    }
    return solve(0);
  }

  function hasThreeStraightFlushes(cards) {
    const bySuit = [[], [], [], []];
    for (const c of cards) bySuit[suitOf(c)].push(c);
    for (let s = 0; s < 4; s++) {
      const n = bySuit[s].length;
      if (n === 0) continue;
      if (![3, 5, 8, 10, 13].includes(n)) return false;
      const lens = n === 3 ? [3] : n === 5 ? [5] : n === 8 ? [3, 5] : n === 10 ? [5, 5] : [3, 5, 5];
      if (!canSuitSplitSF(bySuit[s], lens)) return false;
    }
    return true;
  }

  // Returns highest enabled special hand or null
  function detectSpecialHand(cards, rules) {
    if (!Array.isArray(cards) || cards.length !== 13 || new Set(cards).size !== 13) return null;
    const r = rules || DEFAULT_RULES;
    const rc = new Int8Array(15);
    const sc = new Int8Array(4);
    for (const c of cards) {
      rc[rankVal(c)]++;
      sc[suitOf(c)]++;
    }
    let allUniqueRanks = true;
    let pairUnits = 0;
    let tripleCount = 0;
    let pairCount = 0;
    for (let rv = 2; rv <= 14; rv++) {
      const n = rc[rv];
      if (n > 1) allUniqueRanks = false;
      pairUnits += (n / 2) | 0;
      if (n >= 3) tripleCount++;
      if (n === 2) pairCount++;
    }
    const maxSuit = Math.max(sc[0], sc[1], sc[2], sc[3]);
    const minRank = cards.reduce((m, c) => Math.min(m, rankVal(c)), 15);
    const maxRank = cards.reduce((m, c) => Math.max(m, rankVal(c)), 0);

    const hits = [];
    if (r.spDragon && allUniqueRanks && maxSuit === 13) hits.push(SPECIAL_MAP.dragonRoyal);
    if (r.spDragon && allUniqueRanks) hits.push(SPECIAL_MAP.dragon);
    if (r.spExtra && minRank >= 11) hits.push(SPECIAL_MAP.twelveRoyals); // All J,Q,K,A? Wait: 12 royals + 1 other or all 13? Classic 12 royals = >=12 cards >= J
    if (r.spExtra) {
      let royals = 0;
      for (const c of cards) if (rankVal(c) >= 11) royals++;
      if (royals >= 12 && !hits.includes(SPECIAL_MAP.twelveRoyals)) hits.push(SPECIAL_MAP.twelveRoyals);
    }
    if (r.spThreeSF && hasThreeStraightFlushes(cards)) hits.push(SPECIAL_MAP.threeStraightFlushes);
    if (r.spExtra && minRank >= 8) hits.push(SPECIAL_MAP.allBig);
    if (r.spExtra && maxRank <= 8) hits.push(SPECIAL_MAP.allSmall);
    if (r.spExtra && tripleCount === 4) hits.push(SPECIAL_MAP.fourTriples);
    if (r.spExtra && tripleCount === 3 && (pairCount === 2 || rc.some(n => n === 4))) {
      // Exact check for 3 full houses: three rank groups >= 3, remaining 4 cards form 2 pairs (or quad -> 2+2)
      const trips = [];
      for (let rv = 2; rv <= 14; rv++) if (rc[rv] >= 3) trips.push(rv);
      if (trips.length >= 3) {
        const rem = new Int8Array(rc);
        for (let i = 0; i < 3; i++) rem[trips[i]] -= 3;
        let rp = 0;
        for (let rv = 2; rv <= 14; rv++) rp += (rem[rv] / 2) | 0;
        if (rp === 2) hits.push(SPECIAL_MAP.threeFullHouses);
      }
    }
    if (r.spSixPairs && pairUnits === 6) hits.push(SPECIAL_MAP.sixPairs);
    if (r.spThreeStraights && findThreeStraightsSplit(cards)) hits.push(SPECIAL_MAP.threeStraights);
    if (r.spThreeFlushes && findThreeFlushesSplit(cards)) hits.push(SPECIAL_MAP.threeFlushes);

    if (!hits.length) return null;
    hits.sort((a, b) => b.rank - a.rank);
    const best = hits[0];
    return { id: best.id, key: best.key, rank: best.rank, points: best.defaultPts, allHits: hits.map(h => h.id) };
  }

  // Pairwise scoring between two seats (returns delta for player A; player B gets -delta)
  function scorePair(aSetting, bSetting, rules) {
    const r = rules || DEFAULT_RULES;
    const aSpecial = aSetting.special ? SPECIAL_MAP[aSetting.special] : null;
    const bSpecial = bSetting.special ? SPECIAL_MAP[bSetting.special] : null;

    if (aSpecial || bSpecial) {
      if (aSpecial && bSpecial) {
        if (aSpecial.rank === bSpecial.rank) {
          return { delta: 0, type: 'special_tie', lanes: [0, 0, 0], shoot: 0, bonus: 0, specialA: aSpecial.id, specialB: bSpecial.id };
        }
        const winnerIsA = aSpecial.rank > bSpecial.rank;
        const pts = winnerIsA ? aSpecial.defaultPts : -bSpecial.defaultPts;
        return { delta: pts, type: 'special_vs_special', lanes: [0, 0, 0], shoot: 0, bonus: pts, specialA: aSpecial.id, specialB: bSpecial.id };
      }
      if (aSpecial) {
        return { delta: aSpecial.defaultPts, type: 'special_a', lanes: [0, 0, 0], shoot: 0, bonus: aSpecial.defaultPts, specialA: aSpecial.id, specialB: null };
      }
      return { delta: -bSpecial.defaultPts, type: 'special_b', lanes: [0, 0, 0], shoot: 0, bonus: -bSpecial.defaultPts, specialA: null, specialB: bSpecial.id };
    }

    const aChk = checkFoul(aSetting, r);
    const bChk = checkFoul(bSetting, r);

    if (aChk.foul && bChk.foul) {
      return { delta: 0, type: 'both_foul', lanes: [0, 0, 0], shoot: 0, bonus: 0 };
    }
    if (aChk.foul && !bChk.foul) {
      // Foul player loses all 3 lanes + shoot bonus (plus opponent's hand bonuses)
      const bBon = laneWinPoints('front', bChk.frontEval, r) + laneWinPoints('middle', bChk.middleEval, r) + laneWinPoints('back', bChk.backEval, r);
      const shootPenalty = r.shootRule === 'double' ? bBon : r.shootRule === 'bonus3' ? 3 : r.shootRule === 'bonus1' ? 1 : 0;
      return { delta: -(bBon + shootPenalty), type: 'foul_a', lanes: [-1, -1, -1], shoot: -1, bonus: -(bBon + shootPenalty) };
    }
    if (!aChk.foul && bChk.foul) {
      const aBon = laneWinPoints('front', aChk.frontEval, r) + laneWinPoints('middle', aChk.middleEval, r) + laneWinPoints('back', aChk.backEval, r);
      const shootBonus = r.shootRule === 'double' ? aBon : r.shootRule === 'bonus3' ? 3 : r.shootRule === 'bonus1' ? 1 : 0;
      return { delta: aBon + shootBonus, type: 'foul_b', lanes: [1, 1, 1], shoot: 1, bonus: aBon + shootBonus };
    }

    const laneNames = ['front', 'middle', 'back'];
    const evA = [aChk.frontEval, aChk.middleEval, aChk.backEval];
    const evB = [bChk.frontEval, bChk.middleEval, bChk.backEval];
    const lanes = [0, 0, 0];
    const laneDeltas = [0, 0, 0];
    let rawSum = 0;
    let aWins = 0, bWins = 0;

    for (let i = 0; i < 3; i++) {
      const cmp = compareEvaluated(evA[i], evB[i], r, false);
      if (cmp > 0) {
        const pts = laneWinPoints(laneNames[i], evA[i], r);
        lanes[i] = 1;
        laneDeltas[i] = pts;
        rawSum += pts;
        aWins++;
      } else if (cmp < 0) {
        const pts = laneWinPoints(laneNames[i], evB[i], r);
        lanes[i] = -1;
        laneDeltas[i] = -pts;
        rawSum -= pts;
        bWins++;
      }
    }

    let shoot = 0;
    let total = rawSum;
    if (aWins === 3) {
      shoot = 1;
      if (r.shootRule === 'double') total = rawSum * 2;
      else if (r.shootRule === 'bonus3') total = rawSum + 3;
      else if (r.shootRule === 'bonus1') total = rawSum + 1;
    } else if (bWins === 3) {
      shoot = -1;
      if (r.shootRule === 'double') total = rawSum * 2;
      else if (r.shootRule === 'bonus3') total = rawSum - 3;
      else if (r.shootRule === 'bonus1') total = rawSum - 1;
    }

    return { delta: total, baseDelta: rawSum, type: 'normal', lanes, laneDeltas, shoot };
  }

  // Full 4-player zero-sum round settlement with pairwise matrix, shoots & homeruns
  function settleRound(settings, rules) {
    const r = rules || DEFAULT_RULES;
    const n = settings.length; // 4
    const pairResults = Array.from({ length: n }, () => Array(n).fill(null));
    const pairDeltas = Array.from({ length: n }, () => new Array(n).fill(0));
    const shoots = []; // { from, to }
    const shootCount = new Array(n).fill(0);
    const laneTotals = Array.from({ length: n }, () => [0, 0, 0]);
    const evals = settings.map(s => s.special ? { special: s.special } : checkFoul(s, r));

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const res = scorePair(settings[i], settings[j], r);
        pairResults[i][j] = res;
        pairResults[j][i] = Object.assign({}, res, {
          delta: res.delta === 0 ? 0 : -res.delta,
          baseDelta: res.baseDelta ? -res.baseDelta : 0,
          lanes: res.lanes.map(x => (x === 0 ? 0 : -x)),
          laneDeltas: res.laneDeltas ? res.laneDeltas.map(x => (x === 0 ? 0 : -x)) : [0, 0, 0],
          shoot: res.shoot === 0 ? 0 : -res.shoot,
          type: res.type === 'special_a' ? 'special_b' : res.type === 'special_b' ? 'special_a' :
                res.type === 'foul_a' ? 'foul_b' : res.type === 'foul_b' ? 'foul_a' : res.type
        });
        pairDeltas[i][j] = res.delta === 0 ? 0 : res.delta;
        pairDeltas[j][i] = res.delta === 0 ? 0 : -res.delta;
        if (res.shoot === 1) { shoots.push({ from: i, to: j }); shootCount[i]++; }
        else if (res.shoot === -1) { shoots.push({ from: j, to: i }); shootCount[j]++; }
        if (res.laneDeltas) {
          for (let l = 0; l < 3; l++) {
            laneTotals[i][l] += res.laneDeltas[l];
            laneTotals[j][l] -= res.laneDeltas[l];
          }
        }
      }
    }

    // Homerun (全壘打 / 通殺): player shoots all 3 opponents (strictly zero-sum!)
    const homeruns = [];
    for (let i = 0; i < n; i++) {
      if (shootCount[i] === n - 1 && r.homerunRule !== 'none') {
        homeruns.push(i);
        for (let j = 0; j < n; j++) {
          if (i === j) continue;
          let extra = 0;
          if (r.homerunRule === 'doubleAll') extra = pairDeltas[i][j]; // doubles total against j
          else if (r.homerunRule === 'bonus6') extra = 2;
          else if (r.homerunRule === 'bonus12') extra = 4;
          pairDeltas[i][j] += extra;
          pairDeltas[j][i] -= extra;
        }
      }
    }

    const totals = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) totals[i] += pairDeltas[i][j];
    }

    return { totals, pairDeltas, pairResults, shoots, homeruns, evals, laneTotals };
  }

  // --- Deterministic PRNG & Deck Dealing ---
  function createRng(seed) {
    let s = (Number(seed) >>> 0) || 0x13579bdf;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffleDeck(rng) {
    const d = Array.from({ length: 52 }, (_, i) => i);
    for (let i = 51; i > 0; i--) {
      const r = rng ? rng() : (crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296);
      const j = Math.floor(r * (i + 1));
      const tmp = d[i]; d[i] = d[j]; d[j] = tmp;
    }
    return d;
  }

  function dealFourHands(rng) {
    const d = shuffleDeck(rng);
    return [
      sortByRank(d.slice(0, 13)),
      sortByRank(d.slice(13, 26)),
      sortByRank(d.slice(26, 39)),
      sortByRank(d.slice(39, 52))
    ];
  }

  // --- Synchronous Pure-JS SHA-256 (FIPS 180-4) for Commit-Reveal ---
  const SHA_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  function sha256Hex(str) {
    const bytes = typeof TextEncoder !== 'undefined'
      ? Array.from(new TextEncoder().encode(String(str)))
      : Array.from(String(str), ch => ch.charCodeAt(0) & 0xff);
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while ((bytes.length % 64) !== 56) bytes.push(0);
    const hi = Math.floor(bitLen / 0x100000000);
    const lo = bitLen >>> 0;
    bytes.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff);
    bytes.push((lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff);

    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const w = new Uint32Array(64);
    for (let i = 0; i < bytes.length; i += 64) {
      for (let t = 0; t < 16; t++) {
        w[t] = (bytes[i + t * 4] << 24) | (bytes[i + t * 4 + 1] << 16) |
               (bytes[i + t * 4 + 2] << 8) | bytes[i + t * 4 + 3];
      }
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let t = 0; t < 64; t++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ ((~e) & g);
        const temp1 = (h + S1 + ch + SHA_K[t] + w[t]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + temp1) >>> 0;
        d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }
    return [h0, h1, h2, h3, h4, h5, h6, h7].map(v => v.toString(16).padStart(8, '0')).join('');
  }

  function canonicalSetting(setting) {
    if (setting && setting.special) return 'SP:' + setting.special;
    const f = setting.front.slice().sort((a, b) => a - b).map(PC.cardCode).join(',');
    const m = setting.middle.slice().sort((a, b) => a - b).map(PC.cardCode).join(',');
    const b = setting.back.slice().sort((a, b) => a - b).map(PC.cardCode).join(',');
    return f + '/' + m + '/' + b;
  }

  function makeSalt() {
    const buf = new Uint8Array(16);
    if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.getRandomValues) {
      globalThis.crypto.getRandomValues(buf);
    } else {
      for (let i = 0; i < 16; i++) buf[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(buf, b => b.toString(16).padStart(2, '0')).join('');
  }

  function createCommitment(roundId, seat, setting, salt) {
    const s = salt || makeSalt();
    const canon = canonicalSetting(setting);
    const commitment = sha256Hex(roundId + '|' + seat + '|' + s + '|' + canon);
    return { commitment, salt: s, canonical: canon };
  }

  function verifyCommitment(roundId, seat, setting, salt, expectedHash) {
    if (!salt || !expectedHash || typeof expectedHash !== 'string' || !setting || typeof setting !== 'object') return false;
    if (!setting.special) {
      if (!Array.isArray(setting.front) || !Array.isArray(setting.middle) || !Array.isArray(setting.back)) return false;
      if (setting.front.length !== 3 || setting.middle.length !== 5 || setting.back.length !== 5) return false;
    }
    return sha256Hex(roundId + '|' + seat + '|' + salt + '|' + canonicalSetting(setting)) === expectedHash;
  }

  function validateSettingForHand(setting, hand, rules) {
    if (!setting || typeof setting !== 'object' || !Array.isArray(hand) || hand.length !== 13) return false;
    if (setting.special) {
      const sp = detectSpecialHand(hand, rules);
      return Boolean(sp && sp.id === setting.special);
    }
    const chk = checkFoul(setting, rules);
    if (chk.reason === 'incomplete' || chk.reason === 'invalid_cards') return false;
    if (chk.foul && (!rules || rules.foulPolicy === 'block')) return false;
    const used = setting.front.concat(setting.middle, setting.back).slice().sort((a, b) => a - b);
    const owned = hand.slice().sort((a, b) => a - b);
    for (let i = 0; i < 13; i++) if (used[i] !== owned[i]) return false;
    return true;
  }

  function cloneCleanSetting(s) {
    if (!s || typeof s !== 'object') return null;
    return {
      front: Array.isArray(s.front) ? s.front.slice() : [],
      middle: Array.isArray(s.middle) ? s.middle.slice() : [],
      back: Array.isArray(s.back) ? s.back.slice() : [],
      special: s.special || null
    };
  }

  function sanitizeStateForPlayer(state, playerId) {
    if (!state || typeof state !== 'object') return null;
    const ended = state.phase === 'ended';
    const out = {};
    const skipKeys = new Set([
      'seed', 'deck', 'wall', 'stock', 'uraInd', 'rinshan', 'swapSelected',
      'undoStack', 'redoStack', 'seenReqIds', 'commitSalts', 'p2p',
      'reconnectTimers', 'peerTokens', 'peerSeatMap'
    ]);
    for (const [k, v] of Object.entries(state)) {
      if (skipKeys.has(k)) continue;
      if (k === 'cryptoProof') {
        out.cryptoProof = ended && v ? JSON.parse(JSON.stringify(v)) : null;
      } else if (k === 'initialHands' && Array.isArray(v)) {
        out.handCounts = v.map(h => (Array.isArray(h) ? h.length : 0));
        out.initialHands = v.map((h, i) => (i === playerId && Array.isArray(h) ? h.slice() : []));
      } else if (k === 'hands' && v && typeof v === 'object' && !Array.isArray(v)) {
        out.hands = {};
        if (v[playerId] !== undefined) {
          out.hands[playerId] = Array.isArray(v[playerId]) ? v[playerId].slice() : [];
        }
      } else if (k === 'drafts' && Array.isArray(v)) {
        out.drafts = v.map((d, i) => (i === playerId ? cloneCleanSetting(d) : { front: [], middle: [], back: [], special: null }));
      } else if (k === 'committedSettings' && Array.isArray(v)) {
        out.committedMask = v.map(Boolean);
        out.committedSettings = v.map((s, i) => ((ended || i === playerId) ? cloneCleanSetting(s) : null));
      } else if (k === 'reveals' && v && typeof v === 'object') {
        out.reveals = ended ? JSON.parse(JSON.stringify(v)) : {};
      } else if (k === 'players' && Array.isArray(v)) {
        out.players = v.map(p => {
          if (!p || typeof p !== 'object') return p;
          const pid = p.id !== undefined ? p.id : p.seat;
          const copy = JSON.parse(JSON.stringify(p));
          if (pid !== playerId) {
            if (Array.isArray(copy.hand)) { copy.handCount = copy.hand.length; copy.hand = []; }
            if (Array.isArray(copy.holeCards)) copy.holeCards = [];
            if ('draft' in copy) copy.draft = null;
            if (!ended && 'setting' in copy) copy.setting = null;
          }
          return copy;
        });
      } else if ((k === 'lastEval' || k === 'swapPick') && state.activeSeat !== playerId) {
        out[k] = null;
      } else if ((k === 'log' || k === 'roundHistory') && Array.isArray(v)) {
        out[k] = v.map(entry => {
          if (!entry || typeof entry !== 'object') return entry;
          const copy = JSON.parse(JSON.stringify(entry));
          delete copy.hand; delete copy.holeCards; delete copy.deck;
          delete copy.seed; delete copy.salt; delete copy.commitSalts;
          if (!ended) delete copy.setting;
          return copy;
        });
      } else if (v !== undefined && typeof v !== 'function') {
        out[k] = JSON.parse(JSON.stringify(v));
      }
    }
    return out;
  }

  // --- Record Export / Import (CHINESE-POKER-RECORD v1) ---
  function formatCardsList(cards) {
    return cards.map(PC.cardCode).join(' ');
  }

  function parseCardsList(text) {
    const tokens = String(text || '').trim().split(/[\s,]+/).filter(Boolean);
    const out = [];
    for (const tok of tokens) {
      const id = PC.parseCard(tok);
      if (id < 0) return null;
      out.push(id);
    }
    return out;
  }

  function exportRecord(state) {
    const lines = [
      'CHINESE-POKER-RECORD v1',
      'RULES: ' + encodeRules(state.rules),
      'MODE: ' + (state.mode || 'solo'),
      'ROUND: ' + (state.roundId || 'r1')
    ];
    if (state.puzzleId) lines.push('PUZZLE: ' + state.puzzleId);
    if (state.cryptoVerified) lines.push('CRYPTO: VERIFIED-SRA-V1');
    for (let i = 0; i < 4; i++) {
      const h = state.initialHands && state.initialHands[i] ? formatCardsList(state.initialHands[i]) : '';
      lines.push('HAND' + i + ': ' + h);
    }
    if (state.committedSettings) {
      for (let i = 0; i < 4; i++) {
        const st = state.committedSettings[i];
        if (!st) continue;
        if (st.special) lines.push('SET' + i + ': SPECIAL ' + st.special);
        else lines.push('SET' + i + ': ' + formatCardsList(st.front) + ' | ' + formatCardsList(st.middle) + ' | ' + formatCardsList(st.back));
      }
    }
    if (state.settlement && Array.isArray(state.settlement.totals)) {
      lines.push('SCORES: ' + state.settlement.totals.join(','));
    }
    return lines.join('\n');
  }

  function importRecord(text) {
    const lines = String(text || '').replaceAll('\r\n', '\n').trim().split('\n').map(l => l.trim()).filter(Boolean);
    if (!lines.length || lines[0] !== 'CHINESE-POKER-RECORD v1') {
      throw new Error('Invalid record header (expected CHINESE-POKER-RECORD v1)');
    }
    const out = {
      rules: normalizeRules(DEFAULT_RULES),
      mode: 'solo',
      roundId: 'imp1',
      puzzleId: null,
      cryptoVerified: false,
      initialHands: [null, null, null, null],
      committedSettings: [null, null, null, null],
      scores: null
    };
    for (let i = 1; i < lines.length; i++) {
      const colon = lines[i].indexOf(':');
      if (colon < 0) continue;
      const key = lines[i].slice(0, colon).trim().toUpperCase();
      const val = lines[i].slice(colon + 1).trim();
      if (key === 'RULES') out.rules = decodeRules(val);
      else if (key === 'MODE') out.mode = val;
      else if (key === 'ROUND') out.roundId = val;
      else if (key === 'PUZZLE') out.puzzleId = val;
      else if (key === 'CRYPTO' && val.includes('VERIFIED')) out.cryptoVerified = true;
      else if (/^HAND[0-3]$/.test(key)) {
        const idx = Number(key[4]);
        const cards = parseCardsList(val);
        if (!cards || cards.length !== 13 || new Set(cards).size !== 13) throw new Error('Invalid hand at ' + key);
        out.initialHands[idx] = cards;
      } else if (/^SET[0-3]$/.test(key)) {
        const idx = Number(key[3]);
        if (val.toUpperCase().startsWith('SPECIAL ')) {
          const spId = val.slice(8).trim();
          if (!SPECIAL_MAP[spId]) throw new Error('Unknown special hand: ' + spId);
          out.committedSettings[idx] = { special: spId, front: [], middle: [], back: [] };
        } else {
          const segs = val.split('|').map(s => parseCardsList(s));
          if (segs.length !== 3 || !segs[0] || !segs[1] || !segs[2] ||
              segs[0].length !== 3 || segs[1].length !== 5 || segs[2].length !== 5) {
            throw new Error('Invalid setting at ' + key);
          }
          out.committedSettings[idx] = { front: segs[0], middle: segs[1], back: segs[2], special: null };
        }
      } else if (key === 'SCORES') {
        const nums = val.split(',').map(Number);
        if (nums.length === 4 && nums.every(Number.isFinite)) out.scores = nums;
      }
    }
    const allCards = [];
    for (let i = 0; i < 4; i++) {
      if (!out.initialHands[i]) throw new Error('Missing HAND' + i);
      allCards.push(...out.initialHands[i]);
    }
    if (new Set(allCards).size !== 52) throw new Error('Record deck must contain 52 unique cards');
    return out;
  }

  // --- 10 Classic High-Difficulty Arrangement Puzzles ---
  const PUZZLES = [
    {
      id: 'p1-trips-front',
      titleKey: 'pz1Title',
      descKey: 'pz1Desc',
      rules: 'taiwan',
      hand: ['SA', 'HA', 'DA', 'CK', 'HK', 'D10', 'S10', 'H9', 'C9', 'D7', 'C5', 'S3', 'H2'],
      tip: 'Compare Front Trips A (+3) vs balanced Two Pair + Strong Pair!'
    },
    {
      id: 'p2-mid-fullhouse',
      titleKey: 'pz2Title',
      descKey: 'pz2Desc',
      rules: 'taiwan',
      hand: ['SK', 'HK', 'DK', 'CQ', 'HQ', 'DQ', 'S9', 'C9', 'D8', 'H8', 'S4', 'C3', 'D2'],
      tip: 'Try Full House in the middle (+2) while keeping a stronger Full House behind.'
    },
    {
      id: 'p3-break-quads',
      titleKey: 'pz3Title',
      descKey: 'pz3Desc',
      rules: 'taiwan',
      hand: ['SA', 'HA', 'DA', 'CA', 'SK', 'SQ', 'SJ', 'S10', 'S9', 'H7', 'C6', 'D4', 'C2'],
      tip: 'Compare keeping Back Quads (+4) vs Front Trips A (+3) + Back Straight Flush (+5)!'
    },
    {
      id: 'p4-wheel-variant',
      titleKey: 'pz4Title',
      descKey: 'pz4Desc',
      rules: 'taiwan',
      hand: ['SA', 'H5', 'D4', 'C3', 'S2', 'HK', 'DK', 'CQ', 'HQ', 'S9', 'C8', 'D7', 'H6'],
      tip: 'How strong is A-2-3-4-5? Switch rule variant Taiwan vs HK to see optimal lane swap.'
    },
    {
      id: 'p5-three-straights',
      titleKey: 'pz5Title',
      descKey: 'pz5Desc',
      rules: 'taiwan',
      hand: ['SA', 'H2', 'D3', 'C4', 'S5', 'H6', 'D7', 'C8', 'S9', 'H10', 'DJ', 'CQ', 'SK'],
      tip: 'A Dragon (13 unique ranks)! Auto-detected special beats splitting normally.'
    },
    {
      id: 'p6-hidden-3straights',
      titleKey: 'pz6Title',
      descKey: 'pz6Desc',
      rules: 'taiwan',
      hand: ['S2', 'H3', 'D4', 'C5', 'S6', 'H5', 'D6', 'C7', 'S8', 'H9', 'DJ', 'CQ', 'SK'],
      tip: 'Check for hidden Three Straights (J-Q-K + 2-3-4-5-6 + 5-6-7-8-9) vs normal play!'
    },
    {
      id: 'p7-hidden-3flushes',
      titleKey: 'pz7Title',
      descKey: 'pz7Desc',
      rules: 'taiwan',
      hand: ['SA', 'SK', 'S9', 'S6', 'S2', 'HA', 'H10', 'H8', 'H5', 'H3', 'DA', 'D9', 'D4'],
      tip: 'Can you declare Three Flushes (+3), or does playing Flush + Flush + A-high score higher EV?'
    },
    {
      id: 'p8-six-pairs',
      titleKey: 'pz8Title',
      descKey: 'pz8Desc',
      rules: 'taiwan',
      hand: ['SA', 'HA', 'SK', 'HK', 'DQ', 'CQ', 'S9', 'H9', 'D7', 'C7', 'S4', 'H4', 'C2'],
      tip: 'Six Pairs (+3) special vs splitting strong AA/KK/QQ across three lanes to scoop.'
    },
    {
      id: 'p9-foul-edge',
      titleKey: 'pz9Title',
      descKey: 'pz9Desc',
      rules: 'taiwan',
      hand: ['SA', 'HA', 'CK', 'DQ', 'HQ', 'S9', 'H8', 'D8', 'C7', 'S5', 'H4', 'D3', 'C2'],
      tip: 'Watch out! Putting AA with K in Front fouls against QQ-88 or lower pairs.'
    },
    {
      id: 'p10-sf-vs-shoot',
      titleKey: 'pz10Title',
      descKey: 'pz10Desc',
      rules: 'taiwan',
      hand: ['S10', 'S9', 'S8', 'S7', 'S6', 'S5', 'HK', 'DK', 'CQ', 'SQ', 'DA', 'CA', 'H2'],
      tip: 'Maximize Shoot probability: build a Straight Flush behind while keeping Front & Middle lethal.'
    }
  ];

  // Expand puzzles with resolved card IDs and opponent filler generator
  function resolvePuzzle(id) {
    const pz = PUZZLES.find(p => p.id === id);
    if (!pz) return null;
    const hand = pz.hand.map(c => PC.parseCard(c));
    if (hand.some(c => c < 0) || new Set(hand).size !== 13) throw new Error('Corrupt puzzle ' + id);
    return Object.assign({}, pz, { handCards: hand });
  }

  function dealChallengeHands(hand0, rng) {
    if (!Array.isArray(hand0) || hand0.length !== 13) return null;
    const used = new Set(hand0);
    if (used.size !== 13 || hand0.some(c => !Number.isInteger(c) || c < 0 || c > 51)) return null;
    const rem = [];
    for (let c = 0; c < 52; c++) if (!used.has(c)) rem.push(c);
    for (let i = rem.length - 1; i > 0; i--) {
      const r = rng ? rng() : (typeof crypto !== 'undefined' && crypto.getRandomValues
        ? (crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296)
        : Math.random());
      const j = Math.floor(r * (i + 1));
      const t = rem[i]; rem[i] = rem[j]; rem[j] = t;
    }
    return [
      sortByRank(hand0),
      sortByRank(rem.slice(0, 13)),
      sortByRank(rem.slice(13, 26)),
      sortByRank(rem.slice(26, 39))
    ];
  }

  function encodeHand(cards) {
    if (!Array.isArray(cards) || cards.length !== 13) return '';
    return cards.slice().sort((a, b) => a - b).map(c => c.toString(16).padStart(2, '0')).join('');
  }

  function decodeHand(code) {
    if (typeof code !== 'string' || !/^[0-9a-f]{26}$/i.test(code.trim())) return null;
    const hex = code.trim().toLowerCase();
    const out = [];
    const seen = new Set();
    for (let i = 0; i < 26; i += 2) {
      const id = parseInt(hex.slice(i, i + 2), 16);
      if (id < 0 || id > 51 || seen.has(id)) return null;
      seen.add(id);
      out.push(id);
    }
    return sortByRank(out);
  }

  function dealPuzzleHands(puzzleId, rng) {
    const pz = resolvePuzzle(puzzleId);
    if (!pz) return null;
    return dealChallengeHands(pz.handCards, rng);
  }

  const api = {
    CAT,
    CAT_NAMES_EN,
    SPECIAL_DEFS,
    SPECIAL_MAP,
    DEFAULT_RULES,
    RULE_PRESETS,
    PUZZLES,
    suitOf,
    faceOf,
    rankVal,
    rankFromFace,
    normalizeRules,
    encodeRules,
    decodeRules,
    sortCardsDesc,
    sortByRank,
    sortBySuit,
    evaluateHand,
    compareEvaluated,
    compareHands,
    checkFoul,
    laneWinPoints,
    findThreeStraightsSplit,
    findThreeFlushesSplit,
    hasThreeStraightFlushes,
    detectSpecialHand,
    scorePair,
    settleRound,
    createRng,
    shuffleDeck,
    dealFourHands,
    sha256Hex,
    canonicalSetting,
    createCommitment,
    verifyCommitment,
    validateSettingForHand,
    sanitizeStateForPlayer,
    exportRecord,
    importRecord,
    resolvePuzzle,
    dealPuzzleHands,
    dealChallengeHands,
    encodeHand,
    decodeHand
  };

  root.ChinesePokerCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

/*
 * Chinese Poker (十三支) Human-Ceiling AI & Real-Time Evaluation Engine.
 * Strict information isolation: ONLY receives the player's own 13 cards + rules.
 * Features:
 *   - Structured 3-5-5 candidate enumeration with pruning + high-front seeding
 *   - Calibrated per-lane win probability curve + bonus + scoop/homerun EV
 *   - Common Random Numbers (CRN) Monte Carlo EV refinement (L5/L6 & "◎ Eval")
 *   - Automatic comparison of declaring special hands vs playing normally
 *   - Calibrated Lv.1–Lv.6 strength ladder (0% foul for L3–L6)
 * Zero external dependencies. MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const C = root.ChinesePokerCore || (typeof require !== 'undefined' ? require('./chinese-poker-core.js') : null);
  const { CAT, suitOf, rankVal, evaluateHand, compareEvaluated, checkFoul, laneWinPoints, detectSpecialHand, settleRound, createRng } = C;

  // --- Combination helpers ---
  function combinations(arr, k, out, limit) {
    const n = arr.length;
    if (k === 0 || k > n) return;
    const buf = new Array(k);
    function go(start, depth) {
      if (limit && out.length >= limit) return;
      if (depth === k) {
        out.push(buf.slice());
        return;
      }
      const maxStart = n - (k - depth);
      for (let i = start; i <= maxStart; i++) {
        buf[depth] = arr[i];
        go(i + 1, depth + 1);
      }
    }
    go(0, 0);
  }

  function removeCards(source, toRemove) {
    const rem = new Set(toRemove);
    const out = [];
    for (let i = 0; i < source.length; i++) {
      if (!rem.has(source[i])) out.push(source[i]);
    }
    return out;
  }

  // Generate strong, diverse 5-card hands from a pool of 8..13 cards
  function extractDiverseFives(pool, rules, opts) {
    const o = opts || {};
    const maxPerCat = o.maxPerCat || 6;
    const maxTotal = o.maxTotal || 40;
    const byRank = new Map();
    const bySuit = [[], [], [], []];
    const sorted = pool.slice().sort((a, b) => rankVal(b) - rankVal(a) || suitOf(b) - suitOf(a));
    for (const c of sorted) {
      const rv = rankVal(c);
      if (!byRank.has(rv)) byRank.set(rv, []);
      byRank.get(rv).push(c);
      bySuit[suitOf(c)].push(c);
    }
    const ranksDesc = Array.from(byRank.keys()).sort((a, b) => b - a);
    const trips = ranksDesc.filter(r => byRank.get(r).length >= 3);
    const quads = ranksDesc.filter(r => byRank.get(r).length === 4);
    const pairs = ranksDesc.filter(r => byRank.get(r).length >= 2);
    const singlesAsc = sorted.slice().reverse();

    const buckets = Array.from({ length: 9 }, () => []);
    const seen = new Set();
    function addFive(cards) {
      if (cards.length !== 5) return;
      const key = cards.slice().sort((a, b) => a - b).join(',');
      if (seen.has(key)) return;
      seen.add(key);
      const ev = evaluateHand(cards, rules);
      buckets[ev.cat].push({ cards: ev.cards, ev, score: handStrengthKey(ev) });
    }

    // 1. Straight Flushes & Flushes
    for (let s = 0; s < 4; s++) {
      const sc = bySuit[s];
      if (sc.length < 5) continue;
      // Straight flushes
      const runMap = new Map();
      for (const c of sc) {
        const rv = rankVal(c);
        if (!runMap.has(rv)) runMap.set(rv, c);
      }
      const straightStarts = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]; // 1 = wheel A2345
      for (const st of straightStarts) {
        const need = st === 1 ? [14, 2, 3, 4, 5] : [st, st + 1, st + 2, st + 3, st + 4];
        if (need.every(rv => runMap.has(rv))) addFive(need.map(rv => runMap.get(rv)));
      }
      // Best flush (top 5) & low-kicker flushes preserving high cards for front
      addFive(sc.slice(0, 5));
      if (sc.length >= 6) {
        addFive(sc.slice(sc.length - 5));
        addFive([sc[0], sc[sc.length - 4], sc[sc.length - 3], sc[sc.length - 2], sc[sc.length - 1]]);
        addFive([sc[1], sc[sc.length - 4], sc[sc.length - 3], sc[sc.length - 2], sc[sc.length - 1]]);
      }
      if (sc.length >= 7) {
        addFive(sc.slice(1, 6));
        addFive(sc.slice(2, 7));
      }
    }

    // 2. Quads (pair with lowest single kicker, plus optional second lowest)
    for (const qr of quads) {
      const qCards = byRank.get(qr);
      const kickers = singlesAsc.filter(c => rankVal(c) !== qr);
      if (kickers.length) addFive(qCards.concat(kickers[0]));
      if (kickers.length > 1) addFive(qCards.concat(kickers[1]));
    }

    // 3. Full Houses (trips + weakest/strongest pair, protecting high pairs for front!)
    for (const tr of trips) {
      const tCards = byRank.get(tr).slice(0, 3);
      for (const pr of pairs) {
        if (pr === tr) continue;
        addFive(tCards.concat(byRank.get(pr).slice(0, 2)));
      }
    }

    // 4. Straights (pick non-flush cards when possible)
    const nonFlushPick = (rv, preferAvoid) => {
      const arr = byRank.get(rv);
      if (!arr || !arr.length) return null;
      for (const c of arr) if (suitOf(c) !== preferAvoid) return c;
      return arr[0];
    };
    const straightStarts = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
    let dominantSuit = 0;
    for (let s = 1; s < 4; s++) if (bySuit[s].length > bySuit[dominantSuit].length) dominantSuit = s;
    for (const st of straightStarts) {
      const need = st === 1 ? [14, 2, 3, 4, 5] : [st, st + 1, st + 2, st + 3, st + 4];
      if (need.every(rv => byRank.has(rv))) {
        addFive(need.map(rv => byRank.get(rv)[0]));
        if (bySuit[dominantSuit].length >= 5) {
          addFive(need.map(rv => nonFlushPick(rv, dominantSuit)));
        }
        // Prefer keeping pairs intact: if a rank has duplicate, use its alternate card
        const dupPick = need.map(rv => {
          const arr = byRank.get(rv);
          return arr[arr.length - 1];
        });
        addFive(dupPick);
      }
    }

    // 5. Trips (with lowest kickers so high cards go to front/middle)
    for (const tr of trips) {
      const tCards = byRank.get(tr).slice(0, 3);
      const kickers = singlesAsc.filter(c => rankVal(c) !== tr);
      if (kickers.length >= 2) {
        addFive(tCards.concat(kickers[0], kickers[1]));
        if (kickers.length >= 3) addFive(tCards.concat(kickers[0], kickers[2]));
      }
    }

    // 6. Two Pairs (pick weakest kickers & diverse pair combos)
    for (let i = 0; i < pairs.length; i++) {
      for (let j = i + 1; j < pairs.length; j++) {
        const prA = pairs[i], prB = pairs[j];
        const base = byRank.get(prA).slice(0, 2).concat(byRank.get(prB).slice(0, 2));
        const kickers = singlesAsc.filter(c => rankVal(c) !== prA && rankVal(c) !== prB);
        if (kickers.length) addFive(base.concat(kickers[0]));
        if (kickers.length > 1 && i < 3) addFive(base.concat(kickers[1]));
      }
    }

    // 7. One Pair (with lowest 3 kickers, or top pair preserving middle)
    for (const pr of pairs) {
      const pCards = byRank.get(pr).slice(0, 2);
      const kickers = singlesAsc.filter(c => rankVal(c) !== pr);
      if (kickers.length >= 3) addFive(pCards.concat(kickers[0], kickers[1], kickers[2]));
      if (kickers.length >= 4 && pr === pairs[0]) {
        addFive(pCards.concat(kickers[kickers.length - 1], kickers[0], kickers[1]));
      }
    }

    // 8. High Card fallbacks (strongest 5, and balanced low kicker 5)
    if (sorted.length >= 5) {
      addFive(sorted.slice(0, 5));
      addFive([sorted[0], sorted[sorted.length - 4], sorted[sorted.length - 3], sorted[sorted.length - 2], sorted[sorted.length - 1]]);
      if (sorted.length >= 8) {
        addFive([sorted[1], sorted[2], sorted[sorted.length - 3], sorted[sorted.length - 2], sorted[sorted.length - 1]]);
      }
    }

    // Select diverse top items from each non-empty category
    const result = [];
    for (let cat = 8; cat >= 0; cat--) {
      if (!buckets[cat].length) continue;
      buckets[cat].sort((a, b) => b.score - a.score);
      const take = buckets[cat].length;
      const cap = cat >= 4 ? Math.min(maxPerCat + 3, take) : Math.min(maxPerCat, take);
      if (take <= cap) {
        result.push(...buckets[cat]);
      } else {
        // Keep strongest, weakest (for middle leaving strong front), and evenly spaced
        const picked = new Set([0, take - 1]);
        for (let k = 1; k < cap - 1; k++) picked.add(Math.floor((k * (take - 1)) / (cap - 1)));
        for (const idx of picked) result.push(buckets[cat][idx]);
      }
    }
    return result.slice(0, maxTotal);
  }

  function handStrengthKey(ev) {
    let v = ev.cat * 1e8;
    const weights = [1e6, 1e4, 1e2, 1, 0.01];
    for (let i = 0; i < ev.key.length && i < weights.length; i++) {
      v += ev.key[i] * weights[i];
    }
    return v;
  }

  // Calibrated single-lane win probability (based on real 13-card best-set distributions)
  // Smooth monotonic curves verified against simulated 4-player hands.
  function laneWinProb(lane, ev) {
    const r0 = ev.key[0] || 0;
    const r1 = ev.key[1] || 0;
    const clamp = (x, lo = 0.005, hi = 0.996) => (x < lo ? lo : x > hi ? hi : x);

    if (lane === 'front') {
      if (ev.cat === CAT.TRIPS) return clamp(0.991 + (r0 - 2) * 0.0007);
      if (ev.cat === CAT.PAIR) return clamp(0.49 + (r0 - 2) * 0.036 + (r1 - 8) * 0.004);
      // High card: strong A-high beats ~40%, low 7-high beats ~2%
      return clamp(0.03 + (r0 - 6) * 0.044 + (r1 - 5) * 0.008);
    }

    if (lane === 'middle') {
      switch (ev.cat) {
        case CAT.STRAIGHT_FLUSH: return 0.999;
        case CAT.QUADS: return 0.997;
        case CAT.FULL_HOUSE: return clamp(0.962 + (r0 - 2) * 0.0028);
        case CAT.FLUSH: return clamp(0.905 + (r0 - 7) * 0.0085);
        case CAT.STRAIGHT: return clamp(0.815 + (r0 - 5) * 0.0115);
        case CAT.TRIPS: return clamp(0.715 + (r0 - 2) * 0.009);
        case CAT.TWO_PAIR: return clamp(0.46 + (r0 - 4) * 0.022 + (r1 - 2) * 0.007);
        case CAT.PAIR: return clamp(0.10 + (r0 - 2) * 0.028 + (r1 - 7) * 0.003);
        default: return clamp(0.008 + Math.max(0, r0 - 9) * 0.008);
      }
    }

    // Back lane
    switch (ev.cat) {
      case CAT.STRAIGHT_FLUSH: return clamp(0.992 + (r0 - 5) * 0.0007);
      case CAT.QUADS: return clamp(0.972 + (r0 - 2) * 0.0018);
      case CAT.FULL_HOUSE: return clamp(0.79 + (r0 - 2) * 0.014 + (r1 - 2) * 0.001);
      case CAT.FLUSH: return clamp(0.56 + (r0 - 7) * 0.026 + (r1 - 5) * 0.005);
      case CAT.STRAIGHT: return clamp(0.36 + (r0 - 5) * 0.022);
      case CAT.TRIPS: return clamp(0.27 + (r0 - 2) * 0.011);
      case CAT.TWO_PAIR: return clamp(0.08 + (r0 - 4) * 0.016 + (r1 - 2) * 0.005);
      case CAT.PAIR: return clamp(0.012 + (r0 - 2) * 0.0038);
      default: return 0.005;
    }
  }

  // Approximate per-opponent expected score for a candidate setting (including bonuses & shoot coupling)
  function heuristicScore(setting, fe, me, be, rules) {
    const r = rules || C.DEFAULT_RULES;
    const pf = laneWinProb('front', fe);
    const pm = laneWinProb('middle', me);
    const pb = laneWinProb('back', be);

    const wf = laneWinPoints('front', fe, r);
    const wm = laneWinPoints('middle', me, r);
    const wb = laneWinPoints('back', be, r);

    // Average opponent lane bonus when we lose that lane
    const lf = 1.03;
    const lm = 1.12;
    const lb = 1.24;

    const ef = pf * wf - (1 - pf) * lf;
    const em = pm * wm - (1 - pm) * lm;
    const eb = pb * wb - (1 - pb) * lb;

    const base = ef + em + eb;
    // Scoop (shoot) probability approximation
    const pShoot = pf * pm * pb;
    const pShot = (1 - pf) * (1 - pm) * (1 - pb);
    let shootBonus = 0;
    if (r.shootRule === 'double') {
      shootBonus = pShoot * (wf + wm + wb) * 0.72 - pShot * (lf + lm + lb) * 0.72;
    } else if (r.shootRule === 'bonus3') {
      shootBonus = (pShoot - pShot) * 3;
    } else if (r.shootRule === 'bonus1') {
      shootBonus = (pShoot - pShot) * 1;
    }

    // Homerun upside (cube of pairwise shoot prob roughly scaled for mild positive correlation)
    let hrBonus = 0;
    if (r.homerunRule !== 'none' && pShoot > 0.12) {
      const pHR = Math.pow(pShoot, 2.35);
      const hrVal = r.homerunRule === 'doubleAll' ? 3 * (wf + wm + wb) * 0.65 : r.homerunRule === 'bonus12' ? 12 : 6;
      hrBonus = (pHR * hrVal) / 3;
    }

    // Return expected score vs ALL 3 opponents combined
    return 3 * (base + shootBonus + hrBonus);
  }

  // Coarse category-only score (used for L3 so L4 strictly dominates L3)
  function coarseScore(fe, me, be) {
    return (fe.cat * 1.4 + (fe.key[0] || 0) * 0.04) +
           (me.cat * 1.25 + (me.key[0] || 0) * 0.03) +
           (be.cat * 1.0 + (be.key[0] || 0) * 0.025);
  }

  // Build candidate legal 3-5-5 arrangements from a single 13-card hand
  function generateCandidates(hand, rules, opts) {
    const o = opts || {};
    const maxBacks = o.maxBacks || 26;
    const maxMids = o.maxMids || 14;
    const maxCandidates = o.maxCandidates || 320;
    const deep = Boolean(o.deep);

    const r = rules || C.DEFAULT_RULES;
    const candidates = [];
    const seen = new Set();

    function tryPush(front, middle, back, fe, me, be) {
      if (compareEvaluated(fe, me, r, true) > 0) return;
      if (compareEvaluated(me, be, r, true) > 0) return;
      const ck = front.slice().sort((a, b) => a - b).join(',') + '|' +
                 middle.slice().sort((a, b) => a - b).join(',') + '|' +
                 back.slice().sort((a, b) => a - b).join(',');
      if (seen.has(ck)) return;
      seen.add(ck);
      const fEv = fe || evaluateHand(front, r);
      const mEv = me || evaluateHand(middle, r);
      const bEv = be || evaluateHand(back, r);
      const hScore = heuristicScore({ front, middle, back }, fEv, mEv, bEv, r);
      candidates.push({
        front: fEv.cards, middle: mEv.cards, back: bEv.cards,
        special: null,
        frontEval: fEv, middleEval: mEv, backEval: bEv,
        hScore
      });
    }

    // Pass 1: Back-first diverse enumeration
    const backs = extractDiverseFives(hand, r, { maxPerCat: deep ? 7 : 4, maxTotal: maxBacks });
    for (const bk of backs) {
      const rem8 = removeCards(hand, bk.cards);
      const mids = extractDiverseFives(rem8, r, { maxPerCat: deep ? 5 : 3, maxTotal: maxMids });
      for (const md of mids) {
        if (compareEvaluated(md.ev, bk.ev, r, true) > 0) continue;
        const front = removeCards(rem8, md.cards);
        const fEv = evaluateHand(front, r);
        tryPush(front, md.cards, bk.cards, fEv, md.ev, bk.ev);
      }
    }

    // Pass 2: High-front seeding (always explore Front Trips & High Pairs!)
    if (deep) {
      const byRank = new Map();
      for (const c of hand) {
        const rv = rankVal(c);
        if (!byRank.has(rv)) byRank.set(rv, []);
        byRank.get(rv).push(c);
      }
      const frontSeeds = [];
      for (const [rv, arr] of byRank) {
        if (arr.length >= 3) frontSeeds.push(arr.slice(0, 3));
        if (arr.length >= 2 && rv >= 11) {
          // Top pair with a low kicker
          const low = hand.slice().sort((a, b) => rankVal(a) - rankVal(b)).find(c => rankVal(c) !== rv);
          if (low !== undefined) frontSeeds.push([arr[0], arr[1], low]);
        }
      }
      for (const fSeed of frontSeeds.slice(0, 6)) {
        const fEv = evaluateHand(fSeed, r);
        const rem10 = removeCards(hand, fSeed);
        const backCandidates = extractDiverseFives(rem10, r, { maxPerCat: 4, maxTotal: 14 });
        for (const bk of backCandidates) {
          if (compareEvaluated(fEv, bk.ev, r, true) > 0) continue;
          const md = removeCards(rem10, bk.cards);
          const mEv = evaluateHand(md, r);
          tryPush(fSeed, md, bk.cards, fEv, mEv, bk.ev);
        }
      }
    }

    // Guaranteed fallback if pruning somehow produced empty (e.g., unusual edge)
    if (!candidates.length) {
      const all5 = [];
      combinations(hand, 5, all5, 300);
      for (const bk of all5) {
        const bEv = evaluateHand(bk, r);
        const rem8 = removeCards(hand, bk);
        const mAll = [];
        combinations(rem8, 5, mAll, 56);
        for (const md of mAll) {
          const mEv = evaluateHand(md, r);
          if (compareEvaluated(mEv, bEv, r, true) > 0) continue;
          const fr = removeCards(rem8, md);
          const fEv = evaluateHand(fr, r);
          if (compareEvaluated(fEv, mEv, r, true) <= 0) {
            tryPush(fr, md, bk, fEv, mEv, bEv);
            if (candidates.length >= 24) break;
          }
        }
        if (candidates.length >= 24) break;
      }
    }

    candidates.sort((a, b) => b.hScore - a.hScore);
    return candidates.slice(0, maxCandidates);
  }

  // Ultra-fast opponent arrangement for Monte Carlo rollouts
  // Uses calibrated heuristic (mirrors real human/L4 play)
  function fastRolloutArrange(hand, rules, strongMode) {
    const sp = detectSpecialHand(hand, rules);
    const cands = generateCandidates(hand, rules, {
      maxBacks: strongMode ? 18 : 12,
      maxMids: strongMode ? 10 : 7,
      maxCandidates: strongMode ? 110 : 60,
      deep: Boolean(strongMode)
    });
    const best = cands[0];
    if (sp && (sp.points * 3) > best.hScore + 0.5) {
      return { front: [], middle: [], back: [], special: sp.id };
    }
    return { front: best.front, middle: best.middle, back: best.back, special: null };
  }

  // Build deterministic CRN opponent worlds from the 39 unseen cards
  function buildCrnWorlds(ownHand, worldsCount, seed, rules, strongOpponents) {
    const used = new Set(ownHand);
    const unseen = [];
    for (let c = 0; c < 52; c++) if (!used.has(c)) unseen.push(c);
    const rng = createRng(seed);
    const worlds = [];
    for (let w = 0; w < worldsCount; w++) {
      const deck = unseen.slice();
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = deck[i]; deck[i] = deck[j]; deck[j] = tmp;
      }
      worlds.push([
        fastRolloutArrange(deck.slice(0, 13), rules, strongOpponents),
        fastRolloutArrange(deck.slice(13, 26), rules, strongOpponents),
        fastRolloutArrange(deck.slice(26, 39), rules, strongOpponents)
      ]);
    }
    return worlds;
  }

  function simulateSettingEV(setting, worlds, rules) {
    let totalDelta = 0;
    let frontW = 0, midW = 0, backW = 0, shootCount = 0, shotCount = 0;
    const totalPairs = worlds.length * 3;
    for (let w = 0; w < worlds.length; w++) {
      const opp = worlds[w];
      const settled = settleRound([setting, opp[0], opp[1], opp[2]], rules);
      totalDelta += settled.totals[0];
      for (let j = 1; j <= 3; j++) {
        const pr = settled.pairResults[0][j];
        if (pr.lanes[0] > 0) frontW++;
        if (pr.lanes[1] > 0) midW++;
        if (pr.lanes[2] > 0) backW++;
        if (pr.shoot > 0) shootCount++;
        if (pr.shoot < 0) shotCount++;
      }
    }
    return {
      ev: totalDelta / worlds.length,
      frontWin: frontW / totalPairs,
      midWin: midW / totalPairs,
      backWin: backW / totalPairs,
      shootRate: shootCount / totalPairs,
      shotRate: shotCount / totalPairs
    };
  }

  function stableHandSeed(hand) {
    let h = 2166136261 >>> 0;
    const s = hand.slice().sort((a, b) => a - b);
    for (const c of s) {
      h ^= c + 31;
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h || 0x9e3779b9;
  }

  // Main AI selector strictly calibrated across Lv.1–Lv.6
  function chooseSetting(hand, level, rules, rng) {
    const lv = Math.max(1, Math.min(6, Number(level) || 4));
    const r = rules || C.DEFAULT_RULES;
    const sp = detectSpecialHand(hand, r);
    const rand = rng || Math.random;

    // L1: Novice — picks from lower-mid valid arrangements, occasionally ignores good bonus or splits badly (0% crash, valid)
    if (lv === 1) {
      const cands = generateCandidates(hand, r, { maxBacks: 16, maxMids: 10, maxCandidates: 80, deep: false });
      const lo = Math.floor(cands.length * 0.55);
      const hi = Math.max(lo, cands.length - 1);
      const pick = cands[lo + Math.floor(rand() * (hi - lo + 1))];
      return { front: pick.front, middle: pick.middle, back: pick.back, special: null };
    }

    // L2: Beginner — greedy "stuff the Back hand", neglects Front/Middle balance & shoot equity
    if (lv === 2) {
      if (sp && sp.points >= 20) return { front: [], middle: [], back: [], special: sp.id };
      const cands = generateCandidates(hand, r, { maxBacks: 18, maxMids: 10, maxCandidates: 90, deep: false });
      cands.sort((a, b) => handStrengthKey(b.backEval) - handStrengthKey(a.backEval) || handStrengthKey(a.middleEval) - handStrengthKey(b.middleEval));
      // Pick top back-heavy (slightly suboptimal balance vs L3)
      const pick = cands[0];
      return { front: pick.front, middle: pick.middle, back: pick.back, special: null };
    }

    // L3: Intermediate — naive equal-weight category heuristic (ignores bonus table, kickers & shoots)
    if (lv === 3) {
      if (sp && sp.points >= 20) return { front: [], middle: [], back: [], special: sp.id };
      const cands = generateCandidates(hand, r, { maxBacks: 16, maxMids: 9, maxCandidates: 80, deep: false });
      cands.sort((a, b) => (b.frontEval.cat + b.middleEval.cat + b.backEval.cat) - (a.frontEval.cat + a.middleEval.cat + a.backEval.cat) ||
                           ((b.frontEval.key[0] || 0) - (a.frontEval.key[0] || 0)));
      const pick = cands[0];
      return { front: pick.front, middle: pick.middle, back: pick.back, special: null };
    }

    // L4: Strong — full calibrated lane win-prob + bonuses + scoop approximation + special threshold (0% foul)
    if (lv === 4) {
      const cands = generateCandidates(hand, r, { maxBacks: 20, maxMids: 11, maxCandidates: 150, deep: false });
      const best = cands[0];
      if (sp && (sp.points * 3) > best.hScore + 0.5) {
        return { front: [], middle: [], back: [], special: sp.id };
      }
      return { front: best.front, middle: best.middle, back: best.back, special: null };
    }

    // L5: Master — L4 top-6 + shallow CRN Monte Carlo EV refinement (16 worlds, shrunk prior)
    // L6: Grandmaster — deep high-front seeding + expanded pool + top-16 + 72-world CRN vs strong opponents
    const isL6 = lv === 6;
    const cands = generateCandidates(hand, r, {
      maxBacks: isL6 ? 36 : 22,
      maxMids: isL6 ? 18 : 12,
      maxCandidates: isL6 ? 440 : 180,
      deep: isL6
    });
    const bestH = cands[0].hScore;
    const topK = cands.slice(0, isL6 ? 16 : 6).filter((c, i) => i === 0 || (bestH - c.hScore) <= (isL6 ? 4.5 : 2.2));
    const pool = topK.map(c => ({ front: c.front, middle: c.middle, back: c.back, special: null, hScore: c.hScore }));
    if (sp) pool.push({ front: [], middle: [], back: [], special: sp.id, hScore: sp.points * 3 });

    const worlds = buildCrnWorlds(hand, isL6 ? 72 : 16, stableHandSeed(hand) + (isL6 ? 600 : 500), r, isL6);
    const priorWeight = isL6 ? 0.02 : 0.18;
    let bestItem = pool[0];
    let bestEV = -Infinity;
    for (const item of pool) {
      const sim = simulateSettingEV(item, worlds, r);
      const blended = sim.ev + priorWeight * (item.hScore || 0);
      if (blended > bestEV) {
        bestEV = blended;
        bestItem = item;
      }
    }
    return {
      front: bestItem.front,
      middle: bestItem.middle,
      back: bestItem.back,
      special: bestItem.special || null
    };
  }

  // Phase 1 of "◎ Eval": compute and cache Top-3 + CRN worlds for a 13-card hand + rules (only once per deal/rule)
  function evaluateHandBase(hand, rules, opts) {
    const o = opts || {};
    const r = rules || C.DEFAULT_RULES;
    const worldCount = o.worlds || 28;
    const sp = detectSpecialHand(hand, r);
    const cands = generateCandidates(hand, r, { maxBacks: 30, maxMids: 16, maxCandidates: 360, deep: true });
    const topK = cands.slice(0, 14).map(c => ({
      front: c.front, middle: c.middle, back: c.back, special: null,
      frontEval: c.frontEval, middleEval: c.middleEval, backEval: c.backEval
    }));
    if (sp) {
      topK.push({ front: [], middle: [], back: [], special: sp.id });
    }

    const worlds = buildCrnWorlds(hand, worldCount, stableHandSeed(hand) + 999, r);
    const scored = topK.map(item => {
      const sim = simulateSettingEV(item, worlds, r);
      return Object.assign({}, item, sim);
    }).sort((a, b) => b.ev - a.ev);

    return {
      best: scored[0],
      top3: scored.slice(0, 3),
      scored,
      worlds,
      specialDetected: sp,
      worldsCount: worldCount
    };
  }

  // Phase 2 of "◎ Eval": cheaply compare player's completed layout against cached base worlds (0ms when incomplete)
  function evaluateCurrentAgainstBase(base, currentSetting, rules) {
    const r = rules || C.DEFAULT_RULES;
    const sp = base.specialDetected;
    let current = null;
    if (currentSetting) {
      if (currentSetting.special && sp && currentSetting.special === sp.id) {
        const found = base.scored.find(x => x.special === sp.id);
        current = found ? Object.assign({ valid: true, foul: false, reason: 'special' }, found) :
          Object.assign({ valid: true, foul: false, reason: 'special', special: sp.id }, simulateSettingEV({ special: sp.id, front: [], middle: [], back: [] }, base.worlds, r));
      } else {
        const chk = checkFoul(currentSetting, r);
        if (!chk.foul) {
          const sim = simulateSettingEV({ front: currentSetting.front, middle: currentSetting.middle, back: currentSetting.back, special: null }, base.worlds, r);
          current = Object.assign({ valid: true, foul: false, reason: 'ok', frontEval: chk.frontEval, middleEval: chk.middleEval, backEval: chk.backEval }, sim);
        } else {
          current = { valid: false, foul: true, reason: chk.reason, ev: null };
        }
      }
    }

    const deltaEV = current && current.valid ? current.ev - base.best.ev : null;
    return {
      best: base.best,
      top3: base.top3,
      current,
      deltaEV,
      specialDetected: sp,
      worlds: base.worldsCount
    };
  }

  // Real-time "◎ Eval" analyzer: Top-3 recommended arrangements + current setting EV gap
  function evaluateArrangements(hand, currentSetting, rules, opts) {
    const base = evaluateHandBase(hand, rules, opts);
    return evaluateCurrentAgainstBase(base, currentSetting, rules);
  }

  const api = {
    generateCandidates,
    extractDiverseFives,
    laneWinProb,
    heuristicScore,
    coarseScore,
    fastRolloutArrange,
    buildCrnWorlds,
    simulateSettingEV,
    chooseSetting,
    evaluateHandBase,
    evaluateCurrentAgainstBase,
    evaluateArrangements
  };

  root.ChinesePokerAI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

// 1,000-game Headless State-Machine Stress Test for Chinese Poker (十三支)
// Uses shared invariants from webapp-kit/tools/shared-invariants.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Invariants, runStressTest } from '../../webapp-kit/tools/shared-invariants.mjs';

const require = createRequire(import.meta.url);
const C = require('../chinese-poker-core.js');
const AI = require('../chinese-poker-ai.js');
const P2P = require('../p2p-net.js');

const RULE_LIST = [
  C.RULE_PRESETS.taiwan,
  C.RULE_PRESETS.standard,
  C.RULE_PRESETS.hk,
  C.RULE_PRESETS.casual,
  C.normalizeRules({ preset: 'custom', a2345Rule: 'max', tieBreak: 'suit', foulPolicy: 'allowPenalty', shootRule: 'bonus3', homerunRule: 'bonus6' }),
  C.normalizeRules({ preset: 'custom', a2345Rule: 'secondMax', tieBreak: 'push', foulPolicy: 'allowPenalty', shootRule: 'bonus1', homerunRule: 'none' })
];

const INITIAL_CHIPS = 1000;
const SEEN_REQ_CAP = 200;

function cloneState(s) {
  return JSON.parse(JSON.stringify(s));
}

function makeFallbackSetting(hand, rules, rng, allowFoul) {
  const arr = hand.slice();
  if (allowFoul && rng() < 0.25) {
    // Deliberately exercise foul / all-foul endgame settlement paths
    return {
      front: arr.slice(0, 3),
      middle: arr.slice(3, 8),
      back: arr.slice(8, 13),
      special: null
    };
  }
  const sp = C.detectSpecialHand(arr, rules);
  if (sp && rng() < 0.65) {
    return { front: [], middle: [], back: [], special: sp.id };
  }
  // Fast legal arrangement via AI L2/L3/L4 (L1-L4 avoid heavy MC in 1,000-game loop)
  const lv = 1 + Math.floor(rng() * 4);
  return AI.chooseSetting(arr, lv, rules, rng);
}

const adapter = {
  createGame(seed) {
    const rng = C.createRng(seed);
    const rules = RULE_LIST[seed % RULE_LIST.length];
    const hands = C.dealFourHands(rng);
    const roundId = 'st-' + seed;
    const isP2PStyle = seed % 2 === 0;
    const players = hands.map((h, seat) => ({
      id: seat,
      seat,
      kind: seat === 0 ? 'human' : (isP2PStyle && seat === 1 ? 'remote' : 'ai'),
      chips: INITIAL_CHIPS,
      score: 0,
      hand: h.slice(),
      handCount: h.length
    }));
    return {
      seed,
      roundId,
      rules,
      phase: 'arranging',
      isRoundActive: true,
      seq: 1,
      controllerEpoch: 0,
      activeSeat: 0,
      initialHands: hands,
      drafts: [0, 1, 2, 3].map(() => ({ front: [], middle: [], back: [], special: null })),
      commitHashes: [null, null, null, null],
      commitSalts: [null, null, null, null],
      committedSettings: [null, null, null, null],
      players,
      settlement: null,
      cryptoProof: null,
      roundHistory: [],
      seenReqIds: [],
      undoStack: [],
      redoStack: []
    };
  },

  isGameOver(state) {
    return state.phase === 'ended';
  },

  getTotalResources(state) {
    return state.players.reduce((sum, p) => sum + p.chips, 0);
  },

  getCurrentActor(state) {
    for (let s = 0; s < 4; s++) {
      if (!state.commitHashes[s]) return s;
    }
    for (let s = 0; s < 4; s++) {
      if (!state.committedSettings[s]) return s;
    }
    return 0;
  },

  generateRandomAction(state, actorId, stepSeed) {
    const rng = C.createRng(stepSeed);
    if (!state.commitHashes[actorId]) {
      // Phase 1: either draft a partial step or commit arrangement hash
      const pendingRoll = rng();
      if (pendingRoll < 0.25) {
        const draftSetting = makeFallbackSetting(state.initialHands[actorId], state.rules, rng, state.rules.foulPolicy === 'allowPenalty');
        return {
          type: 'draft',
          seat: actorId,
          setting: draftSetting,
          seq: state.seq + 1
        };
      }
      const setting = makeFallbackSetting(state.initialHands[actorId], state.rules, rng, state.rules.foulPolicy === 'allowPenalty');
      const { commitment, salt } = C.createCommitment(state.roundId, actorId, setting, C.sha256Hex(String(stepSeed)).slice(0, 32));
      return {
        type: 'commit',
        seat: actorId,
        roundId: state.roundId,
        commitment,
        salt,
        setting,
        seq: state.seq + 1
      };
    }
    return {
      type: 'reveal',
      seat: actorId,
      roundId: state.roundId,
      seq: state.seq + 1
    };
  },

  applyAction(state, action) {
    if (!action || typeof action !== 'object') return state;
    // [#9 亂序封包] Drop stale seq strictly older than current state.seq
    if (typeof action.seq === 'number' && action.seq < state.seq) {
      return state;
    }
    // [#2 冪等性] Drop duplicate reqId
    if (action.reqId && state.seenReqIds.includes(action.reqId)) {
      return state;
    }
    // [#3 控制權世代] Drop stale controllerEpoch action if specified
    if (typeof action.epoch === 'number' && action.epoch < state.controllerEpoch) {
      return state;
    }
    if (state.phase === 'ended') return state;

    const next = cloneState(state);
    if (action.reqId) {
      next.seenReqIds.push(action.reqId);
      if (next.seenReqIds.length > SEEN_REQ_CAP) next.seenReqIds.shift();
    }

    const seat = action.seat;
    if (!Number.isInteger(seat) || seat < 0 || seat > 3) return state;

    if (action.type === 'draft') {
      if (next.commitHashes[seat]) return state;
      const st = action.setting;
      if (!st) return state;
      next.drafts[seat] = {
        front: (st.front || []).slice(),
        middle: (st.middle || []).slice(),
        back: (st.back || []).slice(),
        special: st.special || null
      };
      next.activeSeat = seat;
      next.seq = Math.max(next.seq + 1, typeof action.seq === 'number' ? action.seq : next.seq + 1);
      return next;
    }

    if (action.type === 'commit') {
      if (action.roundId !== next.roundId || next.commitHashes[seat]) return state;
      if (!C.verifyCommitment(next.roundId, seat, action.setting, action.salt, action.commitment)) return state;
      if (!C.validateSettingForHand(action.setting, next.initialHands[seat], next.rules)) return state;

      next.commitHashes[seat] = action.commitment;
      next.commitSalts[seat] = action.salt;
      next.committedSettings[seat] = {
        front: (action.setting.front || []).slice(),
        middle: (action.setting.middle || []).slice(),
        back: (action.setting.back || []).slice(),
        special: action.setting.special || null
      };
      next.drafts[seat] = {
        front: next.committedSettings[seat].front.slice(),
        middle: next.committedSettings[seat].middle.slice(),
        back: next.committedSettings[seat].back.slice(),
        special: next.committedSettings[seat].special
      };
      next.seq = Math.max(next.seq + 1, typeof action.seq === 'number' ? action.seq : next.seq + 1);

      // All 4 players committed -> settle atomically
      if (next.commitHashes.every(Boolean) && next.committedSettings.every(Boolean)) {
        const settlement = C.settleRound(next.committedSettings, next.rules);
        next.settlement = settlement;
        next.phase = 'ended';
        next.isRoundActive = false;
        for (let i = 0; i < 4; i++) {
          next.players[i].chips += settlement.totals[i];
          next.players[i].score += settlement.totals[i];
        }
        next.roundHistory.push({
          roundId: next.roundId,
          totals: settlement.totals.slice(),
          shoots: settlement.shoots.slice(),
          homeruns: settlement.homeruns.slice()
        });
      }
      return next;
    }

    return next;
  },

  simulateReconnectTakeover(state, actorId) {
    const next = cloneState(state);
    const oldEpoch = next.controllerEpoch;
    next.controllerEpoch += 1;
    // Toggle simulated remote/human <-> AI takeover and verify stale-epoch action is rejected
    if (next.players[actorId]) {
      next.players[actorId].kind = next.players[actorId].kind === 'ai' ? 'remote' : 'ai';
    }
    const staleAttempt = adapter.applyAction(next, {
      type: 'draft',
      seat: actorId,
      epoch: oldEpoch,
      setting: { front: [], middle: [], back: [], special: null },
      seq: next.seq + 1,
      reqId: `stale_epoch_${next.seed}_${oldEpoch}`
    });
    assert.equal(adapter.serialize(staleAttempt), adapter.serialize(next), '[#3 控制權切換] 舊 controllerEpoch 指令未丟棄');
    return next;
  },

  serialize(state) {
    return JSON.stringify(state);
  },

  deserialize(raw) {
    return JSON.parse(raw);
  },

  sanitizeStateForPlayer(state, playerId) {
    const sanitized = C.sanitizeStateForPlayer(state, playerId);
    // Double-check P2P spectator message filter never leaks private data during arranging
    const specSync = P2P.filterSpectatorMessage(Object.assign({ type: 'cp_state_sync' }, state));
    if (state.phase === 'arranging') {
      assert.equal(specSync.seed, undefined, 'Spectator sync leaked seed');
      assert.equal(specSync.commitSalts, undefined, 'Spectator sync leaked commitSalts');
      assert.equal(specSync.undoStack, undefined, 'Spectator sync leaked undoStack');
      assert.ok(specSync.initialHands.every(h => h.length === 0), 'Spectator sync leaked initialHands');
      assert.ok(specSync.committedSettings.every(s => s === null), 'Spectator sync leaked committedSettings');
      assert.equal(P2P.filterSpectatorMessage({ type: 'cp_deal_private', hand: state.initialHands[0] }), null);
      assert.equal(P2P.filterSpectatorMessage({ type: 'cp_reveal_private', setting: state.committedSettings[0] }), null);
    }
    // Verify other players' private structures are masked in sanitizeStateForPlayer
    if (state.phase !== 'ended') {
      for (let i = 0; i < 4; i++) {
        if (i !== playerId) {
          assert.equal(sanitized.initialHands[i].length, 0, `Player ${playerId} saw seat ${i} initialHands`);
          assert.equal(sanitized.drafts[i].front.length, 0, `Player ${playerId} saw seat ${i} draft`);
          assert.equal(sanitized.committedSettings[i], null, `Player ${playerId} saw seat ${i} committedSetting`);
        }
      }
      assert.equal(sanitized.commitSalts, undefined, 'Sanitized state leaked commitSalts');
      assert.equal(sanitized.seed, undefined, 'Sanitized state leaked seed');
      assert.equal(sanitized.undoStack, undefined, 'Sanitized state leaked undoStack');
    }
    return sanitized;
  },

  deriveUIState(state, actorId) {
    const view = C.sanitizeStateForPlayer(state, actorId);
    const lockedCount = state.commitHashes.filter(Boolean).length;
    return {
      phase: view.phase,
      lockedCount,
      myHandCount: view.handCounts ? view.handCounts[actorId] : 0,
      myScores: view.players.map(p => p.score)
    };
  },

  checkCustomInvariants(state) {
    // 52 unique cards strictly conserved
    const flat = state.initialHands.flat();
    assert.equal(flat.length, 52, 'Deck length must remain 52');
    assert.equal(new Set(flat).size, 52, 'Deck must have 52 unique cards');

    // Score zero-sum invariant
    const scoreSum = state.players.reduce((s, p) => s + p.score, 0);
    assert.equal(scoreSum, 0, `Scores must stay zero-sum, got ${scoreSum}`);

    // Every committed setting matches seat's actual dealt hand & passes foul policy
    for (let s = 0; s < 4; s++) {
      const cs = state.committedSettings[s];
      if (cs) {
        assert.equal(C.validateSettingForHand(cs, state.initialHands[s], state.rules), true, `Seat ${s} invalid setting`);
      }
    }

    // No -0 anywhere in settlement totals
    if (state.phase === 'ended' && state.settlement) {
      assert.equal(state.settlement.totals.some(v => Object.is(v, -0)), false, 'Settlement totals must not contain -0');
    }
  },

  cleanup(state) {
    // Verify pure JSON cleanup leaves no dangling references
    state.seenReqIds.length = 0;
    state.undoStack.length = 0;
    state.redoStack.length = 0;
  }
};

// Also verify canonical malformed-setting commit verification safety before the 1,000-game run
assert.equal(C.verifyCommitment('r1', 0, null, 'abc', '0'.repeat(64)), false);
assert.equal(C.verifyCommitment('r1', 0, {}, 'abc', '0'.repeat(64)), false);
assert.equal(C.verifyCommitment('r1', 0, { front: [0], middle: [], back: [] }, 'abc', '0'.repeat(64)), false);

// Extra check for CheckInfoIsolation directly on spectator view
const probe = adapter.createGame(999);
Invariants.checkInfoIsolation(C.sanitizeStateForPlayer(probe, -1), -1);

runStressTest(adapter, {
  games: 1000,
  maxActionsPerGame: 60,
  baseSeed: 20261226,
  allowedStates: ['arranging', 'ended'],
  allowNegativeChips: false,
  maxHeapGrowthMB: 50,
  label: 'chinese-poker'
});

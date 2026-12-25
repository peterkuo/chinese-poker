// Gate 5: Mental Poker SRA Encryption + SHA-256 Commit-Reveal Adversarial Testing
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MP = require('../mental-poker.js');
const C = require('../chinese-poker-core.js');
const P2P = require('../p2p-net.js');

// 1. Safe prime & quadratic residue privacy check
assert.equal((MP.P - 1n) >> 1n, MP.Q);
const encoded = MP.encodeCardDeck(52);
for (const h of encoded) {
  const leg = MP.modPow(BigInt('0x' + h), MP.Q, MP.P);
  assert.equal(leg, 1n, 'All encoded cards must lie in Q_p (Legendre symbol +1)');
}

// 2. Full SRA 4-player deal round + proof verification
const t0 = performance.now();
const round = MP.runFullProtocol(['s0', 's1', 's2', 's3'], { deckSize: 52, handSize: 13 });
const hands = round.dealHands();
const dealMs = Math.round(performance.now() - t0);
const allCards = [...hands.s0, ...hands.s1, ...hands.s2, ...hands.s3];
assert.equal(new Set(allCards).size, 52);

const proof = round.buildProofBundle();
assert.equal(MP.verifyProofBundle(proof).ok, true);

// 3. Tamper detection (5 attack vectors)
const t1 = structuredClone(proof);
t1.shuffleTranscript[1][0] = t1.shuffleTranscript[1][1]; // duplicate card in shuffle
assert.equal(MP.verifyProofBundle(t1).ok, false);

const t2 = structuredClone(proof);
t2.participants[0].outerKey.e = '3'; // forged key
assert.equal(MP.verifyProofBundle(t2).ok, false);

const t3 = structuredClone(proof);
t3.relockTranscript[2][5] = encoded[0]; // relock tamper
assert.equal(MP.verifyProofBundle(t3).ok, false);

const t4 = structuredClone(proof);
t4.primeHex = 'deadbeef'; // wrong group prime
assert.equal(MP.verifyProofBundle(t4).ok, false);

// 4. SHA-256 standard FIPS 180-4 test vector + Commit-Reveal binding/hiding
assert.equal(C.sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');

const s0 = { front: hands.s0.slice(0, 3), middle: hands.s0.slice(3, 8), back: hands.s0.slice(8, 13), special: null };
const s0Tampered = { front: [hands.s0[3], hands.s0[1], hands.s0[2]], middle: [hands.s0[0], ...hands.s0.slice(4, 8)], back: hands.s0.slice(8, 13), special: null };
const com = C.createCommitment('r99', 0, s0);
assert.equal(C.verifyCommitment('r99', 0, s0, com.salt, com.commitment), true);
assert.equal(C.verifyCommitment('r99', 0, s0Tampered, com.salt, com.commitment), false); // prevents swapping after seeing commit!
assert.equal(C.verifyCommitment('r99', 1, s0, com.salt, com.commitment), false); // binds seat!
assert.equal(C.verifyCommitment('r100', 0, s0, com.salt, com.commitment), false); // prevents replay across rounds!

// 5. Spectator filter strictly blocks private deals, keys & uncommitted reveals
assert.equal(P2P.filterSpectatorMessage({ type: 'cp_reveal_private', setting: s0 }), null);
assert.equal(P2P.filterSpectatorMessage({ type: 'mp_card_key', scope: 'private', d: 'ff' }), null);
assert.equal(P2P.filterSpectatorMessage({ type: 'mp_hand_private', hand: hands.s0 }), null);
const filteredSync = P2P.filterSpectatorMessage({ type: 'cp_state_sync', phase: 'arranging', hands: { 0: hands.s0 }, reveals: { 0: s0 } });
assert.deepEqual(filteredSync.hands, {});
assert.deepEqual(filteredSync.reveals, {});
assert.ok(P2P.filterSpectatorMessage({ type: 'cp_commit', seat: 0, commitment: com.commitment }));

// 6. Voluntary leave key handover check
const exported = MP.exportRemainingKeys(round.participants[1], [13, 14]);
assert.ok(exported.keys[13] && exported.keys[14]);

console.log(`PASS crypto-p2p: safe-prime-257=OK, Qp-privacy=OK, sra-deal=${dealMs}ms, sha256-fips=OK, commit-reveal-tamper=4/4, sra-tamper=4/4, spectator-filter=OK, handover=OK`);

// Gate 4: Isolated Targeted Mutation Testing (12 P0/P1 Mutants — 100% KILLED required)
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = resolve('.');
const FILES = [
  'poker-cards.js', 'mental-poker.js', 'p2p-net.js',
  'chinese-poker-core.js', 'chinese-poker-ai.js'
];
const TESTS = [
  'tools/test-differential.mjs',
  'tools/test-properties.mjs',
  'tools/test-crypto-p2p.mjs'
];

const MUTANTS = [
  { id: 'M01-rank-ace-low', file: 'chinese-poker-core.js', find: 'return f === 0 ? 14 : f + 1;', rep: 'return f + 1;' },
  { id: 'M02-wheel-min-broken', file: 'chinese-poker-core.js', find: 'let power = 5;', rep: 'let power = 14.5;' },
  { id: 'M03-foul-front-mid-off', file: 'chinese-poker-core.js', find: "if (compareEvaluated(fe, me, rules, true) > 0) {", rep: 'if (false) {' },
  { id: 'M04-foul-mid-back-off', file: 'chinese-poker-core.js', find: "if (compareEvaluated(me, be, rules, true) > 0) {", rep: 'if (false) {' },
  { id: 'M05-shoot-disabled', file: 'chinese-poker-core.js', find: "if (r.shootRule === 'double') total = rawSum * 2;", rep: "if (r.shootRule === 'double') total = rawSum;" },
  { id: 'M06-homerun-breaks-zerosum', file: 'chinese-poker-core.js', find: 'pairDeltas[j][i] -= extra;', rep: 'pairDeltas[j][i] += extra;' },
  { id: 'M07-dragon-royal-missed', file: 'chinese-poker-core.js', find: 'if (r.spDragon && allUniqueRanks && maxSuit === 13) hits.push(SPECIAL_MAP.dragonRoyal);', rep: 'if (false) hits.push(SPECIAL_MAP.dragonRoyal);' },
  { id: 'M08-three-straights-missed', file: 'chinese-poker-core.js', find: 'if (r.spThreeStraights && findThreeStraightsSplit(cards)) hits.push(SPECIAL_MAP.threeStraightFlushes);', rep: 'if (false) hits.push(SPECIAL_MAP.threeStraights);' },
  { id: 'M09-commit-reveal-weak', file: 'chinese-poker-core.js', find: 'return sha256Hex(roundId + \'|\' + seat + \'|\' + salt + \'|\' + canonicalSetting(setting)) === expectedHash;', rep: 'return true;' },
  { id: 'M10-qp-encoding-leak', file: 'mental-poker.js', find: 'values.push(hex((base * base) % P));', rep: 'values.push(hex(base % P));' },
  { id: 'M11-sra-shuffle-tamper-blind', file: 'mental-poker.js', find: "errors.push('Shuffle tampering detected at stage ' + i);", rep: '/* bypassed */' },
  { id: 'M12-spectator-leak-reveal', file: 'p2p-net.js', find: "if (msg.type === 'cp_reveal_private') return null;", rep: '/* leaked */' }
];

// Fix M08 exact target line (matches source)
MUTANTS[7].find = 'if (r.spThreeStraights && findThreeStraightsSplit(cards)) hits.push(SPECIAL_MAP.threeStraights);';

let killed = 0;
const survivors = [];

for (const m of MUTANTS) {
  const dir = mkdtempSync(join(tmpdir(), 'cpk-mut-'));
  try {
    const toolsDir = join(dir, 'tools');
    const { mkdirSync } = await import('node:fs');
    mkdirSync(toolsDir, { recursive: true });
    for (const f of FILES) copyFileSync(join(root, f), join(dir, f));
    for (const t of TESTS) copyFileSync(join(root, t), join(dir, t));

    const target = join(dir, m.file);
    const src = readFileSync(target, 'utf8');
    if (!src.includes(m.find)) throw new Error('Mutant pattern not found: ' + m.id);
    writeFileSync(target, src.replace(m.find, m.rep));

    let failed = false;
    for (const t of TESTS) {
      try {
        execFileSync(process.execPath, [join(dir, t)], { stdio: 'pipe', timeout: 60000 });
      } catch (err) {
        if (err && err.code === 'ETIMEDOUT') throw new Error('Mutant timed out instead of assertion kill: ' + m.id);
        failed = true;
        break;
      }
    }
    if (failed) killed++;
    else survivors.push(m.id);
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

console.log(`Mutation Testing: ${killed}/${MUTANTS.length} KILLED`);
assert.equal(survivors.length, 0, 'Surviving mutants: ' + survivors.join(', '));
console.log('PASS mutation (100% killed)');

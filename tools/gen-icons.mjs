import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
}

function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([u32(data.length), input, u32(crc32(input))]);
}

function roundedRect(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - (hw - r);
  const dy = Math.abs(py - cy) - (hh - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function rot(px, py, cx, cy, deg) {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  const x = px - cx, y = py - cy;
  return [cx + x * c - y * s, cy + x * s + y * c];
}

function inHeart(x, y) {
  const hy = -y + 0.08;
  const left = Math.hypot(x + 0.22, hy - 0.14) < 0.26;
  const right = Math.hypot(x - 0.22, hy - 0.14) < 0.26;
  const bot = hy <= 0.14 && hy > -0.46 && Math.abs(x) < (0.46 + hy) * 0.85;
  return left || right || bot;
}

function inDiamond(x, y) {
  return Math.abs(x) * 1.35 + Math.abs(y) < 0.48;
}

function inSpade(x, y) {
  const hy = -y + 0.06;
  const left = Math.hypot(x + 0.21, hy - 0.02) < 0.26;
  const right = Math.hypot(x - 0.21, hy - 0.02) < 0.26;
  const tip = hy > -0.02 && hy < 0.50 && Math.abs(x) < (0.50 - hy) * 0.9;
  const stem = y >= 0.06 && y < 0.48 && Math.abs(x) < 0.08 + Math.max(0, y - 0.26) * 0.6;
  return left || right || tip || stem;
}

function renderPNG(size) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  const bg = [0x34, 0x57, 0x47];
  const bgDark = [0x22, 0x3b, 0x30];
  const ivory = [0xfb, 0xf9, 0xf4];
  const border = [0xc9, 0xc0, 0xae];
  const ink = [0x22, 0x20, 0x1d];
  const red = [0xb8, 0x32, 0x27];
  const blue = [0x1e, 0x62, 0xa8];

  const ss = 2;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let rAcc = 0, gAcc = 0, bAcc = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = (x + (sx + 0.5) / ss) / size;
          const v = (y + (sy + 0.5) / ss) / size;
          const rad = Math.hypot(u - 0.5, v - 0.5);
          const t = Math.min(1, rad / 0.72);
          let col = [
            bg[0] + (bgDark[0] - bg[0]) * t * 0.58,
            bg[1] + (bgDark[1] - bg[1]) * t * 0.58,
            bg[2] + (bgDark[2] - bg[2]) * t * 0.58
          ];

          // Three fanned cards representing 3-5-5 Chinese Poker hands
          const [lx, ly] = rot(u, v, 0.34, 0.55, -20);
          const dL = roundedRect(lx, ly, 0.34, 0.55, 0.16, 0.24, 0.032);
          if (dL < 0) {
            col = dL > -0.011 ? border : ivory;
            if (inDiamond((lx - 0.34) / 0.15, (ly - 0.51) / 0.15)) col = blue;
          }

          const [mx, my] = rot(u, v, 0.50, 0.49, 0);
          const dMS = roundedRect(mx - 0.012, my - 0.014, 0.50, 0.49, 0.17, 0.26, 0.034);
          const dM = roundedRect(mx, my, 0.50, 0.49, 0.17, 0.26, 0.034);
          if (dMS < 0 && dM >= 0) col = [col[0] * 0.62, col[1] * 0.62, col[2] * 0.62];
          if (dM < 0) {
            col = dM > -0.011 ? border : ivory;
            if (inHeart((mx - 0.50) / 0.16, (my - 0.47) / 0.16)) col = red;
          }

          const [rx, ry] = rot(u, v, 0.66, 0.55, 20);
          const dRS = roundedRect(rx - 0.012, ry - 0.014, 0.66, 0.55, 0.16, 0.24, 0.032);
          const dR = roundedRect(rx, ry, 0.66, 0.55, 0.16, 0.24, 0.032);
          if (dRS < 0 && dR >= 0) col = [col[0] * 0.62, col[1] * 0.62, col[2] * 0.62];
          if (dR < 0) {
            col = dR > -0.011 ? border : ivory;
            if (inSpade((rx - 0.66) / 0.16, (ry - 0.53) / 0.16)) col = ink;
          }

          // Clean 3-5-5 indicator bar near bottom
          const barY = v >= 0.84 && v <= 0.875;
          if (barY) {
            if (u >= 0.24 && u <= 0.36) col = [0xef, 0xe8, 0xd8];
            if (u >= 0.40 && u <= 0.58) col = [0xef, 0xe8, 0xd8];
            if (u >= 0.62 && u <= 0.78) col = [0xef, 0xe8, 0xd8];
          }

          rAcc += col[0]; gAcc += col[1]; bAcc += col[2];
        }
      }
      const off = y * (size * 3 + 1) + 1 + x * 3;
      raw[off] = Math.round(rAcc / (ss * ss));
      raw[off + 1] = Math.round(gAcc / (ss * ss));
      raw[off + 2] = Math.round(bAcc / (ss * ss));
    }
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([u32(size), u32(size), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

mkdirSync('icons', { recursive: true });
for (const n of [180, 192, 512]) {
  writeFileSync(`icons/app-${n}.png`, renderPNG(n));
}
console.log('Generated chinese-poker icons: 180, 192, 512');

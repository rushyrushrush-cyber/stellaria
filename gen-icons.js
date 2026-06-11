// Generates Stellaria PWA icons (crescent moon over a starfield) as PNGs
// with no dependencies beyond node's zlib.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
  }
  let c = ~0;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePNG(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function mulberry(seed) {
  let h = seed >>> 0;
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function drawIcon(S) {
  const px = Buffer.alloc(S * S * 4);
  const cx = S / 2, cy = S / 2, maxR = S * 0.72;
  // background: radial gradient navy -> near-black
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const d = Math.min(1, Math.hypot(x - cx, y - cy * 0.8) / maxR);
      const t = d * d;
      const r = Math.round(43 - 36 * t + 7);
      const gch = Math.round(40 - 30 * t + 10);
      const b = Math.round(95 - 60 * t + 23);
      const i = (y * S + x) * 4;
      px[i] = r; px[i + 1] = gch; px[i + 2] = b; px[i + 3] = 255;
    }
  }
  // stars
  const rng = mulberry(777);
  const put = (x, y, rr, gg, bb, a) => {
    if (x < 0 || y < 0 || x >= S || y >= S) return;
    const i = (Math.floor(y) * S + Math.floor(x)) * 4;
    px[i] = Math.min(255, px[i] + rr * a);
    px[i + 1] = Math.min(255, px[i + 1] + gg * a);
    px[i + 2] = Math.min(255, px[i + 2] + bb * a);
  };
  for (let n = 0; n < 90; n++) {
    const sx = rng() * S, sy = rng() * S;
    const bright = 0.3 + rng() * 0.7;
    const rad = rng() < 0.85 ? S / 256 : S / 100;
    for (let dy = -Math.ceil(rad * 2); dy <= rad * 2; dy++) {
      for (let dx = -Math.ceil(rad * 2); dx <= rad * 2; dx++) {
        const dd = Math.hypot(dx, dy);
        if (dd > rad * 2) continue;
        const a = bright * Math.exp(-(dd * dd) / (rad * rad));
        put(sx + dx, sy + dy, 235, 230, 245, a);
      }
    }
  }
  // crescent moon: gold circle minus offset circle
  const mr = S * 0.26, mx = cx + S * 0.02, my = cy - S * 0.02;
  const ox = mx + S * 0.105, oy = my - S * 0.045;
  for (let y = Math.floor(my - mr) - 2; y <= my + mr + 2; y++) {
    for (let x = Math.floor(mx - mr) - 2; x <= mx + mr + 2; x++) {
      const d1 = Math.hypot(x - mx, y - my);
      const d2 = Math.hypot(x - ox, y - oy);
      const edge = Math.max(0, Math.min(1, mr - d1 + 1));        // antialias outer
      const hole = Math.max(0, Math.min(1, d2 - mr * 0.92 + 1)); // antialias inner
      const a = edge * hole;
      if (a <= 0) continue;
      const shade = 1 - 0.25 * (d1 / mr);
      const i = (y * S + x) * 4;
      px[i]     = Math.round(px[i]     * (1 - a) + 233 * shade * a);
      px[i + 1] = Math.round(px[i + 1] * (1 - a) + 203 * shade * a);
      px[i + 2] = Math.round(px[i + 2] * (1 - a) + 124 * shade * a);
    }
  }
  // a small four-point sparkle, lower-left of the moon
  const spx = cx - S * 0.22, spy = cy + S * 0.20, sl = S * 0.085;
  for (let t = -sl; t <= sl; t++) {
    const fall = 1 - Math.abs(t) / sl;
    const a = fall * fall;
    put(spx + t, spy, 240, 225, 170, a);
    put(spx, spy + t, 240, 225, 170, a);
  }
  return encodePNG(S, S, px);
}

const dir = path.join(__dirname, 'icons');
if (!fs.existsSync(dir)) fs.mkdirSync(dir);
fs.writeFileSync(path.join(dir, 'icon-512.png'), drawIcon(512));
fs.writeFileSync(path.join(dir, 'icon-192.png'), drawIcon(192));
console.log('icons written');

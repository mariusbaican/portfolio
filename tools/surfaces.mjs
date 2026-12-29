// Shrinks scanned materials from Poly Haven (CC0, polyhaven.com) into the site's textures: colour, and bumps worked out from the scan's heights.
// The scans are fetched by film/fetch.py on the "film" branch into film/assets. Run: node tools/surfaces.mjs
import { createRequire } from 'node:module';
import { statSync } from 'node:fs';
const sharp = createRequire(createRequire(import.meta.url).resolve('astro'))('sharp'), root = new URL('..', import.meta.url).pathname;
// name, scan, pixels across, how deep the bumps look
for (const [name, scan, size, deep] of [['asphalt', 'asphalt_track', 1024, 5], ['grass', 'grass_ground', 1024, 7], ['gravel', 'gravel_floor', 640, 7], ['brick', 'red_brick', 768, 6], ['plaster', 'plastered_wall', 512, 4], ['concrete', 'concrete_wall_008', 512, 4], ['pavers', 'concrete_pavers', 512, 6]]) {
  const src = `${root}film/assets/${scan}/textures/${scan}`, out = `${root}public/surfaces/${name}`;
  await sharp(`${src}_diff_2k.jpg`).resize(size, size).webp({ quality: 58, smartSubsample: true }).toFile(`${out}.webp`);
  const n = size / 2, h = await sharp(`${src}_disp_2k.png`).resize(n, n).toColourspace('grey16').raw({ depth: 'float' }).toBuffer({ resolveWithObject: true }), f = new Float32Array(h.data.buffer, h.data.byteOffset, h.data.length / 4), ch = h.info.channels, at = (x, y) => f[((y + n) % n * n + (x + n) % n) * ch];
  let sum = 0, sq = 0; for (let i = 0; i < n * n; i++) { const v = f[i * ch]; sum += v; sq += v * v; } const spread = Math.sqrt(sq / (n * n) - (sum / (n * n)) ** 2);
  const px = Buffer.alloc(n * n * 3); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const dx = ((at(x + 1, y) - at(x - 1, y)) / spread) * deep / 12, dy = ((at(x, y + 1) - at(x, y - 1)) / spread) * deep / 12, l = Math.hypot(dx, dy, 1), o = (y * n + x) * 3; px[o] = 127.5 - (dx / l) * 127; px[o + 1] = 127.5 + (dy / l) * 127; px[o + 2] = 127.5 + 127 / l; }
  await sharp(px, { raw: { width: n, height: n, channels: 3 } }).webp({ quality: 72, smartSubsample: true }).toFile(`${out}-n.webp`);
  const m = await sharp(`${out}.webp`).stats(); console.log(name, (statSync(`${out}.webp`).size / 1024) | 0, 'KB +', (statSync(`${out}-n.webp`).size / 1024) | 0, 'KB, average colour', m.channels.slice(0, 3).map((c) => c.mean | 0).join(' '), 'spread', m.channels[1].stdev | 0);
}

// Packs scanned building materials from Poly Haven (CC0, polyhaven.com) into two strips, one square per material: colour divided by its own average
// (so that any paint can go over it), and bumps with roughness. Fetches what is missing into film/assets. Run: node tools/cladding.mjs
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
const sharp = createRequire(createRequire(import.meta.url).resolve('astro'))('sharp'), root = new URL('..', import.meta.url).pathname, N = 256;
// In the order of CLAD, from plaster on, in src/scene/sites.ts
const scans = ['plastered_wall', 'box_profile_metal_sheet', 'red_brick_03', 'concrete_wall_008', 'concrete_pavers', 'wood_plank_wall', 'tarred_gravel', 'concrete_slab_wall'];
const get = async (url) => { const r = await fetch(url, { headers: { 'User-Agent': 'asset-fetch' } }); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r; };
const colour = Buffer.alloc(N * N * 3 * scans.length), bumps = Buffer.alloc(N * N * 3 * scans.length);
await Promise.all(scans.map(async (scan, k) => {
  const dir = `${root}film/assets/${scan}/1k`; mkdirSync(dir, { recursive: true }); const [info, files] = await Promise.all([get(`https://api.polyhaven.com/info/${scan}`), get(`https://api.polyhaven.com/files/${scan}`)].map((r) => r.then((x) => x.json())));
  const map = async (name) => { const f = `${dir}/${name}.jpg`; if (!existsSync(f)) writeFileSync(f, Buffer.from(await (await get(files[name]['1k'].jpg.url)).arrayBuffer())); return sharp(readFileSync(f)).resize(N, N, { kernel: 'lanczos3' }).toColourspace('srgb').removeAlpha().raw().toBuffer(); };
  const [c, n, r] = await Promise.all([map('Diffuse'), map('nor_gl'), map('Rough')]), lin = (v) => (v / 255) ** 2.2, mean = [0, 0, 0]; for (let i = 0; i < N * N * 3; i++) mean[i % 3] += lin(c[i]) / (N * N);
  if (k === 1) for (let i = 0; i < N * N * 3; i += 3) { c[i + 1] = c[i + 2] = c[i]; mean[1] = mean[2] = mean[0]; } // red paint: only its light and dark
  for (let i = 0; i < N * N * 3; i++) colour[k * N * N * 3 + i] = Math.min(255, Math.sqrt(lin(c[i]) / mean[i % 3] / 4) * 255); // 1 is stored as 0.5 after the square root, so up to 4 times the average fits
  for (let i = 0; i < N * N; i++) { const o = (k * N * N + i) * 3; bumps[o] = n[i * 3]; bumps[o + 1] = n[i * 3 + 1]; bumps[o + 2] = r[i * 3]; }
  console.log(k, scan, 'metres across', info.dimensions?.map((d) => d / 1000).join(' x '), 'colour', mean.map((m) => m.toFixed(3)).join(' '));
}));
for (const [name, px, quality] of [['cladding', colour, 62], ['cladding-n', bumps, 76]]) { const out = `${root}public/surfaces/${name}.webp`; await sharp(px, { raw: { width: N, height: N * scans.length, channels: 3 } }).webp({ quality, smartSubsample: true }).toFile(out); console.log(name, (statSync(out).size / 1024) | 0, 'KB'); }

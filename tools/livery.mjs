// Draws the car's sponsors and number as one sheet: public/models/livery.webp. node tools/livery.mjs [preview.png]
// Red is painted ivory, green gold, blue dark (see `coat` in src/scene/car.ts, which also knows where each part of the sheet goes).
// Artwork: @iconify-json/logos (public domain, the marks belong to their owners) and public/brand.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
const { icons } = createRequire(import.meta.url)('@iconify-json/logos/icons.json'), local = (f) => readFileSync(new URL(`../${f}`, import.meta.url));
const M = 2048 / 5.4, W = 2048, SIDE = 398, TOP = 531, FLAP = 470, H = SIDE * 2 + TOP + FLAP; // M: pixels to the metre; the car runs from x = -2.6 (back) to 2.8
const INK = { ivory: '#f00', gold: '#0f0', dark: '#00f' }, uri = (s) => `url("data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}")`;
const cut = (src, ratio, ink, h) => `<i style="display:block;height:${h}px;width:${h * ratio}px;background:${INK[ink]};-webkit-mask:${uri(src).replaceAll('"', "'")} center/contain no-repeat"></i>`;
const logo = (n, h, ink = 'ivory') => { const { body, width = 256, height = 256 } = icons[n]; return cut(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${width} ${height}">${body}</svg>`, width / height, ink, h * M); };
const brand = (f, h, ink) => { const s = local(`public/brand/${f}.svg`).toString(), [, w, t] = s.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/); return cut(s, w / t, ink, h * M); };
const text = (t, h, ink = 'ivory', css = "font-family:'Hanken Grotesk Variable';font-weight:750") => `<b style="font-size:${h * M}px;line-height:1;color:${INK[ink]};white-space:nowrap;${css}">${t}</b>`;
const eighteen = (h, ink) => text('18', h, ink, "font-family:'Anybody Variable';font-weight:900;font-stretch:125%;font-style:italic;letter-spacing:-.04em");
// middle of each sponsor, in metres along the car and up from the ground
// and how far it leans with the panel under it, in degrees
const sides = [
  [-0.34, 0.402, brand('brickbot-wordmark', 0.158, 'gold'), 11], [-0.72, 0.862, text('Euronews Romania', 0.06), 5],
  [-1.3, 0.762, eighteen(0.225, 'gold'), 8], [1.72, 0.45, logo('supabase', 0.05), 13],
  [1.02, 0.555, text('POLITEHNICA', 0.082), 7], [-2.265, 0.83, brand('brickbot-logo', 0.21, 'gold'), 4], [-2.265, 0.6, logo('astro', 0.07), 0],
  [2.52, 0.175, logo('react', 0.14, 'dark'), 0],
];
// on top: along the car, across it, and which way up (0 is read from the side at +z, 180 from the other, 270 from in front)
const tops = [[1.9, 0, 270, eighteen(0.165, 'gold')], [1.45, 0, 270, logo('stripe', 0.1)], [-0.28, 0.49, 0, logo('cloudflare', 0.1)], [-0.28, -0.49, 180, text('TypeScript', 0.11)], [1.1, 0, 270, logo('nextjs', 0.05)]];
const put = (x, y, what, turn = 0) => `<div style="position:absolute;left:${x}px;top:${y}px;transform:translate(-50%,-50%) rotate(${turn}deg);display:flex">${what}</div>`;
const face = (f, n, x = '') => `@font-face{font-family:'${n}';src:url(data:font/woff2;base64,${local(`node_modules/${f}`).toString('base64')});font-weight:100 900;${x}}`;
const html = [
  ...sides.map(([x, y, w, lean]) => put((x + 2.6) * M, (1.05 - y) * M, w, -lean)), ...sides.map(([x, y, w, lean]) => put((2.8 - x) * M, SIDE + (1.05 - y) * M, w, lean)),
  ...tops.map(([x, z, turn, w]) => put((x + 2.6) * M, SIDE * 2 + (z + 0.7) * M, w, turn)),
  `<div style="position:absolute;left:0;top:${SIDE * 2 + TOP}px;width:${W}px;height:${FLAP}px;display:flex;align-items:center;justify-content:center">${brand('brickbot-wordmark', 0.88, 'dark')}</div>`,
].join('');
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: W, height: H } });
await p.setContent(`<style>${face('@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2', 'Hanken Grotesk Variable')}${face('@fontsource-variable/anybody/files/anybody-latin-standard-normal.woff2', 'Anybody Variable', 'font-stretch:50% 150%')}*{margin:0}body{background:#000;position:relative}</style>${html}`);
await p.evaluate(() => document.fonts.ready); const png = await p.screenshot(); await b.close();
const sharp = createRequire(createRequire(import.meta.url).resolve('astro'))('sharp'), out = new URL('../public/models/livery.webp', import.meta.url).pathname, { size } = await sharp(png).webp({ nearLossless: true, quality: 40 }).toFile(out);
if (process.argv[2]) writeFileSync(process.argv[2], png); console.log(W, 'x', H, (size / 1024) | 0, 'KB');

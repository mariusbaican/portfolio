// Draws the trackside boards: every technology's own logo, lettering and colours. node tools/adverts.mjs
// Artwork: @iconify-json/logos (public domain, the marks belong to their owners). The order must match BRANDS in src/scene/verge.ts.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
const { icons } = createRequire(import.meta.url)('@iconify-json/logos/icons.json'), local = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const svg = (n, h, white) => { const { body, width = 256, height = 256 } = icons[n]; const b = white ? body.replace(/fill="(#0{3,6}|#1b1b1f|#17191e|#231f20|#1a1a1a|black|#1f1f1f|#2d3748|currentColor)"/gi, 'fill="#fff"') : body; return `<svg style="height:${h}px;width:${(h * width) / height}px" viewBox="0 0 ${width} ${height}" fill="${white ? '#fff' : '#000'}">${b}</svg>`; };
const text = (t, css) => `<span style="${css}">${t}</span>`, sans = "font:700 70px/1 'Hanken Grotesk Variable'", W = 1024, H = 112;
const white = (x) => `<div style="filter:brightness(0) invert(1);display:flex">${x}</div>`;
const art = (f, h) => `<img src="data:image/svg+xml;base64,${Buffer.from(local(`public/brand/${f}.svg`)).toString('base64')}" style="height:${h}px">`;
export const boards = {
  Supabase: ['#1c1c1c', svg('supabase', 68, true)], Cloudflare: ['#fff', svg('cloudflare', 58)], 'Tailwind CSS': ['#0b1120', svg('tailwindcss', 52, true)],
  Stripe: ['#635bff', white(svg('stripe', 76))], TypeScript: ['#3178c6', svg('typescript', 96)],
  Astro: ['#17191e', svg('astro', 80, true)], React: ['#23272f', svg('react', 84) + text('React', `${sans};color:#f6f7f9`)], 'React Native': ['#23272f', svg('react', 84) + text('React Native', `${sans};color:#61dafb`), 1],
  'Next.js': ['#000', svg('nextjs', 64, true)], Expo: ['#fff', svg('expo', 68)], SQLite: ['#0b6fb0', white(svg('sqlite', 104))], MDX: ['#fcb32c', svg('mdx', 90)], Kotlin: ['#fff', svg('kotlin', 62)],
  Java: ['#e76f00', white(svg('java', 100)) + text('Java', "font:750 84px/1 'Hanken Grotesk Variable';color:#fff")],
  Pallow: ['#ffd65c', `<img src="data:image/svg+xml;base64,${Buffer.from(local('public/pallow/pallow.svg')).toString('base64')}" style="height:74px">`],
  BrickBot: ['#121210', art('brickbot-logo', 92) + art('brickbot-wordmark', 74), 1],
  POLITEHNICA: ['#1b2f5b', text('POLITEHNICA Bucharest', `${sans};font-size:62px;color:#fff`), 1],
  BrickDocs: ['#121210', art('brickdocs', 88)],
};
const face = (f, n, w, x = '') => `@font-face{font-family:'${n}';src:url(data:font/woff2;base64,${readFileSync(new URL(`../node_modules/${f}`, import.meta.url)).toString('base64')});font-weight:${w};${x}}`;
const list = Object.values(boards), b = await chromium.launch(), p = await b.newPage({ viewport: { width: W, height: H * list.length } });
await p.setContent(`<style>${face('@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2', 'Hanken Grotesk Variable', '100 900')}${face('@fontsource-variable/anybody/files/anybody-latin-standard-normal.woff2', 'Anybody Variable', '100 900', 'font-stretch:50% 150%')}*{margin:0}div.b{height:${H}px;display:flex;align-items:center;justify-content:center;gap:24px}div.b:has(i){justify-content:space-evenly}i{display:flex;align-items:center;gap:22px;font-style:normal}</style>${list.map(([c, x, once]) => `<div class="b" style="background:${c}">${once ? x : `<i>${x}</i><i>${x}</i>`}</div>`).join('')}`);
await p.evaluate(() => document.fonts.ready); const png = await p.screenshot(), page = await b.newPage();
const out = await page.evaluate(async ([s, w, h]) => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/webp', 0.86).split(',')[1]; }, [png.toString('base64'), W, H * list.length]);
writeFileSync(new URL('../public/models/adverts.webp', import.meta.url), Buffer.from(out, 'base64')); writeFileSync(process.argv[2] ?? '/dev/null', png); console.log(Object.keys(boards).join(', '), Math.round((out.length * 0.75) / 1024), 'KB'); await b.close();

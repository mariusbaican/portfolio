// Takes the still pictures shown while the 3D loads. Run with the dev server up: node tools/poster.mjs http://localhost:4391
import { chromium } from 'playwright';
const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const [name, width, height] of [['wide', 1600, 1000], ['tall', 780, 1688]]) {
  const p = await b.newPage({ viewport: name === 'tall' ? { width: 390, height: 844 } : { width, height }, deviceScaleFactor: name === 'tall' ? 2 : 1 }); await p.goto(process.argv[2]); await p.waitForSelector('html.ready');
  await p.addStyleTag({ content: 'main, .nav, .map, body::before, body::after, .poster { display: none !important; }' }); await p.waitForTimeout(3000);
  const png = (await p.screenshot()).toString('base64'), page = await b.newPage();
  const webp = await page.evaluate(async ([src, w, h]) => { const i = new Image(); i.src = 'data:image/png;base64,' + src; await i.decode(); const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(i, 0, 0, w, h); return c.toDataURL('image/webp', 0.4).split(',')[1]; }, [png, width * 0.8, height * 0.8]);
  const { writeFileSync } = await import('node:fs'); writeFileSync(new URL(`../public/poster-${name}.webp`, import.meta.url), Buffer.from(webp, 'base64')); console.log(name, Math.round((webp.length * 0.75) / 1024), 'KB'); await p.close();
}
await b.close();

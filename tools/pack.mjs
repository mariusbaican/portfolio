// Makes the files the first view waits for as small as they go. Run after changing the car (`pnpm models` does) or the far trees: node tools/pack.mjs
import { createRequire } from 'node:module';
import { readFileSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const sharp = createRequire(createRequire(import.meta.url).resolve('astro'))('sharp'), dir = new URL('../public/models/', import.meta.url).pathname, size = (f) => `${f} ${(statSync(dir + f).size / 1024) | 0} KB`;
if (existsSync(`${dir}car.glb`)) { writeFileSync(`${dir}car.bin`, gzipSync(readFileSync(`${dir}car.glb`), { level: 9 })); rmSync(`${dir}car.glb`); } // packed here, as few hosts would do it for a model
// half-size far trees, to start with
for (const [name, quality] of [['trees', 60], ['trees-n', 60]]) { const { width } = await sharp(`${dir}${name}.webp`).metadata(); await sharp(`${dir}${name}.webp`).resize(width / 2).webp({ quality, alphaQuality: 60, exact: true, smartSubsample: true }).toFile(`${dir}${name}-s.webp`); console.log(size(`${name}.webp`), '->', size(`${name}-s.webp`)); }
console.log(size('car.bin'));

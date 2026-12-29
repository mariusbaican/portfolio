// Second half of tools/foliage.py: packs its picture. Run: node tools/foliage.mjs <folder>
import { createRequire } from 'node:module';
import { readFileSync, statSync } from 'node:fs';
const sharp = createRequire(createRequire(import.meta.url).resolve('astro'))('sharp'), out = new URL('../public/models/foliage.webp', import.meta.url).pathname;
await sharp(readFileSync(`${process.argv[2]}/foliage.rgba`), { raw: { width: 1024, height: 1024, channels: 4 } }).webp({ quality: 66, alphaQuality: 70, exact: true, smartSubsample: true }).toFile(out); console.log((statSync(out).size / 1024) | 0, 'KB');

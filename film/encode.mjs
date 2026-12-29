// Packs film/out/frames/*.png into public/film: corner.bin for the frame-by-frame player, corner.mp4 for browsers without it, and the first picture. Run: node film/encode.mjs [folder of frames]
// corner.bin is [count][size, frame number]... as 32-bit numbers, then the H.264 frames one after another; every 8th stands alone.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const sharp = createRequire(createRequire(import.meta.url).resolve('astro'))('sharp'); // comes with Astro
const here = fileURLToPath(new URL('.', import.meta.url)), src = process.argv[2] ?? join(here, 'out/frames'), out = join(here, '../public/film'), tmp = mkdtempSync(join(tmpdir(), 'film-'));
const files = readdirSync(src).filter((f) => /^\d{4}\.png$/.test(f)).sort(), run = (cmd, args) => execFileSync(cmd, args, { maxBuffer: 1e9 });
files.forEach((f, i) => symlinkSync(join(src, f), join(tmp, `${String(i).padStart(4, '0')}.png`)));
const common = ['-v', 'error', '-y', '-framerate', '30', '-i', join(tmp, '%04d.png'), '-c:v', 'libx264', '-preset', 'veryslow', '-tune', 'film', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-vf', 'scale=out_color_matrix=bt709', '-bf', '0', '-sc_threshold', '0'];
run('ffmpeg', [...common, '-crf', '21', '-g', '8', '-x264-params', 'repeat-headers=1:aud=0', '-f', 'h264', join(tmp, 'a.h264')]);
run('ffmpeg', [...common, '-crf', '23', '-g', '4', '-movflags', '+faststart', join(out, 'corner.mp4')]);
const sizes = run('ffprobe', ['-v', 'error', '-show_entries', 'packet=size', '-of', 'csv=p=0', join(tmp, 'a.h264')]).toString().trim().split('\n').map((l) => parseInt(l, 10)), data = readFileSync(join(tmp, 'a.h264'));
if (sizes.length !== files.length || sizes.reduce((a, b) => a + b, 0) !== data.length) throw new Error(`${files.length} pictures, ${sizes.length} frames, ${data.length} bytes: they don't match`);
writeFileSync(join(out, 'corner.bin'), Buffer.concat([Buffer.from(Uint32Array.from([files.length, ...sizes.flatMap((s, i) => [s, parseInt(files[i], 10)])]).buffer), data]));
await sharp(join(src, files[0])).webp({ quality: 80 }).toFile(join(out, 'corner.webp'));
console.log(files.length, 'frames,', (data.length / 1e6).toFixed(1), 'MB');

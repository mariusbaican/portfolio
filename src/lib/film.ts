/** Plays a film by scroll position, forwards or backwards. Frames are decoded in groups of 8 as they are needed, and only the ones near by are kept. */
const GROUP = 8, KEEP = 4;
export type Film = { frames: number[]; /** Shows the picture nearest to this frame number. */ show: (n: number) => void };
/** The place in a sorted list that is nearest to `n`. */
export const nearest = (list: number[], n: number) => { let a = 0, b = list.length - 1; while (a < b) { const m = (a + b) >> 1; if (list[m] < n) a = m + 1; else b = m; } return a && n - list[a - 1] <= list[a] - n ? a - 1 : a; };

export async function openFilm(canvas: HTMLCanvasElement, url: string, onFirst: () => void): Promise<Film> {
  const config: VideoDecoderConfig = { codec: 'avc1.640032', optimizeForLatency: true };
  if (!('VideoDecoder' in window) || !(await VideoDecoder.isConfigSupported(config)).supported) throw new Error('no frame-by-frame decoding here');
  const res = await fetch(url); if (!res.ok || !res.body) throw new Error(`${url}: ${res.status}`);
  const c = canvas.getContext('2d', { alpha: false })!, bytes = new Uint8Array(Number(res.headers.get('content-length')) || 0); let whole = bytes, got = 0; const reader = res.body.getReader();
  const more = async () => { const { done, value } = await reader.read(); if (done) return false; if (got + value.length > whole.length) { const w = new Uint8Array(Math.max(whole.length * 2, got + value.length)); w.set(whole.subarray(0, got)); whole = w; } whole.set(value, got); got += value.length; return true; };
  while (got < 4 && await more()); const count = new DataView(whole.buffer).getUint32(0, true), head = 4 + count * 8; while (got < head && await more());
  const table = new DataView(whole.buffer), size = Array.from({ length: count }, (_, i) => table.getUint32(4 + i * 8, true)), frames = size.map((_, i) => table.getUint32(8 + i * 8, true)), start: number[] = []; size.reduce((at, s, i) => { start[i] = at; return at + s; }, head);

  const cache = new Map<number, Map<number, ImageBitmap>>(); let want = 0, drawn = -1, way = 1, busy = false, first = true, decoder: VideoDecoder | undefined;
  const here = (g: number) => { const last = Math.min(count, (g + 1) * GROUP) - 1; return g >= 0 && g * GROUP < count && got >= start[last] + size[last]; };
  const draw = () => {
    let i = want, pic = cache.get((i / GROUP) | 0)?.get(i);
    if (!pic) { let gap = Infinity; for (const g of cache.values()) for (const [k, p] of g) if (Math.abs(k - want) < gap) { gap = Math.abs(k - want); i = k; pic = p; } if (gap >= Math.abs(drawn - want) && drawn >= 0) return; } // the nearest one there is, if that is nearer than what is on screen
    if (!pic || i === drawn) return; if (canvas.width !== pic.width) { canvas.width = pic.width; canvas.height = pic.height; } c.drawImage(pic, 0, 0); drawn = i; if (first) { first = false; onFirst(); }
  };
  const decode = async (g: number) => {
    const pics = new Map<number, ImageBitmap>(), jobs: Promise<unknown>[] = []; let failed: unknown;
    if (!decoder || decoder.state === 'closed') { decoder = new VideoDecoder({ output: (f) => sink(f), error: (e) => fail(e) }); decoder.configure(config); }
    sink = (f) => { const i = f.timestamp; jobs.push(createImageBitmap(f).then((b) => pics.set(i, b)).finally(() => f.close())); }; fail = (e) => { failed = e; };
    for (let i = g * GROUP; i < Math.min(count, (g + 1) * GROUP); i++) decoder.decode(new EncodedVideoChunk({ type: i % GROUP ? 'delta' : 'key', timestamp: i, data: whole.subarray(start[i], start[i] + size[i]) }));
    await decoder.flush(); await Promise.all(jobs); if (failed) throw failed; cache.set(g, pics);
  };
  let sink: (f: VideoFrame) => void = (f) => f.close(), fail: (e: unknown) => void = () => {}, misses = 0;
  const work = async () => {
    if (busy) return; busy = true;
    try {
      for (;;) {
        const g = (want / GROUP) | 0, next = [g, g + way, g - way].find((k) => !cache.has(k) && here(k)); if (next === undefined) break;
        await decode(next); misses = 0; draw();
        const now = (want / GROUP) | 0; for (const k of [...cache.keys()].sort((a, b) => Math.abs(b - now) - Math.abs(a - now)).slice(0, Math.max(0, cache.size - KEEP))) { cache.get(k)!.forEach((b) => b.close()); cache.delete(k); }
      }
    } catch (e) { decoder = undefined; if (++misses < 4) setTimeout(work, 100); else console.error('film', e); } finally { busy = false; }
  };
  void (async () => { while (await more()) void work(); void work(); })().catch((e) => console.error('film', e));
  return { frames, show: (n) => { const i = nearest(frames, n); if (i === want && drawn === i) return; if (i !== want) way = i > want ? 1 : -1; want = i; draw(); void work(); } };
}

/** For browsers that can't do that: an ordinary video, moved to the right place each time it has caught up. */
export function openVideo(canvas: HTMLCanvasElement, url: string, frames: number, onFirst: () => void): Film {
  const v = document.createElement('video'); v.muted = v.playsInline = true; v.preload = 'auto'; v.src = url; canvas.replaceWith(v); v.id = canvas.id; let want = 0;
  const seek = () => { const t = (want / (frames - 1)) * ((v.duration || 0) - 1 / 30) + .001; if (v.readyState && !v.seeking && Math.abs(v.currentTime - t) > 1 / 60) v.currentTime = t; };
  v.addEventListener('seeked', seek); v.addEventListener('loadeddata', () => { seek(); onFirst(); }, { once: true }); return { frames: Array.from({ length: frames }, (_, i) => i), show: (n) => { want = n; seek(); } };
}

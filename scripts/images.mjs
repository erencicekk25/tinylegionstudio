/**
 * Converts source images to resized WebP files with headless Chrome (no npm dependencies).
 *
 *   node scripts/images.mjs <manifest.json>
 *
 * The manifest lists jobs: [{ "src": "C:/path/in.png", "out": "static/img/x", "widths": [1280, 640], "quality": 0.82 }]
 * Each job writes <out>-<width>.webp (never wider than the source).
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { launch } from './lib/chrome.mjs';

const manifestPath = process.argv[2];
if (!manifestPath) {
  console.error('usage: node scripts/images.mjs <manifest.json>');
  process.exit(1);
}
const jobs = JSON.parse(readFileSync(manifestPath, 'utf8'));
const root = resolve(import.meta.dirname, '..');

// Serve source files by index so the page can draw them without tainting the canvas.
const server = createServer((req, res) => {
  const m = /^\/src\/(\d+)$/.exec(req.url ?? '');
  if (!m) return res.writeHead(req.url === '/' ? 200 : 404, { 'content-type': 'text/html' }).end('<!doctype html><title>img</title>');
  const job = jobs[Number(m[1])];
  res.writeHead(200, { 'content-type': 'application/octet-stream' }).end(readFileSync(job.src));
}).listen(4610);

const chrome = await launch({ port: 9335 });
const page = await chrome.newPage();
try {
  await page.goto('http://127.0.0.1:4610/', 100);
  for (const [i, job] of jobs.entries()) {
    for (const width of job.widths) {
      const data = await page.eval(`(async () => {
        const blob = await (await fetch('/src/${i}')).blob();
        const bmp = await createImageBitmap(blob);
        const w = Math.min(${width}, bmp.width);
        const h = Math.round(bmp.height * w / bmp.width);
        const c = new OffscreenCanvas(w, h);
        const ctx = c.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bmp, 0, 0, w, h);
        const out = await c.convertToBlob({ type: 'image/webp', quality: ${job.quality ?? 0.82} });
        const buf = new Uint8Array(await out.arrayBuffer());
        let s = ''; for (let k = 0; k < buf.length; k += 0x8000) s += String.fromCharCode(...buf.subarray(k, k + 0x8000));
        return { b64: btoa(s), w, h };
      })()`);
      const file = resolve(root, `${job.out}-${width}.webp`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, Buffer.from(data.b64, 'base64'));
      console.log(`${job.out}-${width}.webp  ${data.w}x${data.h}  ${Math.round(Buffer.byteLength(data.b64, 'base64') / 1024)} KB`);
    }
  }
} finally {
  page.close();
  await chrome.close();
  server.close();
}

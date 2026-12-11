/** Screenshots of the built site for a visual check: node scripts/preview-shots.mjs <outDir> [path...] */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from './lib/chrome.mjs';

const out = process.argv[2];
const paths = process.argv.slice(3);
mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, [join(import.meta.dirname, 'serve.mjs')], { env: { ...process.env, PORT: '4701' }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const chrome = await launch({ port: 9336 });
const page = await chrome.newPage();
try {
  for (const spec of paths) {
    const [p, w = '1280', mode = 'full'] = spec.split('@');
    await page.size(Number(w), 900);
    await page.goto(`http://localhost:4701/tinylegionstudio/${p}`, 900);
    const h = mode === 'full' ? await page.eval('Math.min(document.documentElement.scrollHeight, 9000)') : 900;
    await page.size(Number(w), h);
    await page.sleep(400);
    const name = (p || 'home').replace(/\/$/, '').replace(/\//g, '_') + `-${w}.png`;
    writeFileSync(join(out, name), await page.png());
    console.log(name, h);
  }
} finally {
  page.close();
  await chrome.close();
  server.kill();
}

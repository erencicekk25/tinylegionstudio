/** Local preview of dist/ under the same base path as GitHub Pages. Run: npm run dev */
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const site = JSON.parse(readFileSync(join(root, 'content/site.json'), 'utf8'));
const base = process.env.BASE_PATH ?? site.basePath;
const dist = join(root, 'dist');
const port = Number(process.env.PORT ?? 4700);
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.xml': 'application/xml', '.txt': 'text/plain' };

createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/' && base !== '/') return res.writeHead(302, { location: base }).end();
  if (!path.startsWith(base)) return notFound(res);
  let file = normalize(join(dist, path.slice(base.length)));
  if (!file.startsWith(dist)) return notFound(res);
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) return notFound(res);
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
}).listen(port, () => console.log(`http://localhost:${port}${base}`));

function notFound(res) {
  res.writeHead(404, { 'content-type': TYPES['.html'] }).end(readFileSync(join(dist, '404.html')));
}

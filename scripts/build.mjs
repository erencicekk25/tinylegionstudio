/**
 * Builds the static site from content/ into dist/. No dependencies.
 *
 *   content/site.json                         site name, URL, base path, languages, product order
 *   content/i18n/<lang>.json                  interface strings and home page copy
 *   content/products/<slug>/product.json      product page (English)
 *   content/products/<slug>/product.<lang>.json   translated fields, merged over the English data
 *   content/products/<slug>/<doc>.md|.html    legal and extra pages; <doc>.<lang>.md for translations
 *   content/blog/*.md                         blog posts (English)
 *   content/pages/<name>.md / <name>.<lang>.md    standalone pages
 *   static/                                   copied as-is
 *
 * English lives at the root ("cubby/"), other languages under a prefix ("tr/cubby/").
 * A page that has no translation is linked to its English version instead of being duplicated.
 * SITE_URL / BASE_PATH env vars override site.json (e.g. for a custom domain).
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { escapeHtml as esc, parseFrontMatter, plainText, renderMarkdown } from './lib/markdown.mjs';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
const read = (p) => readFileSync(join(root, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const has = (p) => existsSync(join(root, p));

const site = json('content/site.json');
site.url = (process.env.SITE_URL ?? site.url).replace(/\/$/, '');
site.basePath = process.env.BASE_PATH ?? site.basePath;
const LANGS = site.languages; // first one is the default (served at the root)
const DEFAULT = LANGS[0].code;
const year = new Date().getFullYear();

// ---------------------------------------------------------------- helpers

const prefix = (lang) => (lang === DEFAULT ? '' : `${lang}/`);
const url = (p = '') => site.basePath + p.replace(/^\//, '');
const abs = (p = '') => site.url + '/' + p.replace(/^\//, '');
const strings = Object.fromEntries(LANGS.map((l) => [l.code, json(`content/i18n/${l.code}.json`)]));
/** Translated string with {placeholders}; falls back to English. */
const tr = (lang, key, vars = {}) => String(strings[lang][key] ?? strings[DEFAULT][key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');

/** Every generated page, by logical id, so language switchers and hreflang can find siblings. */
const registry = new Map(); // id -> { lang -> path }
const register = (id, lang, path) => {
  if (!registry.has(id)) registry.set(id, {});
  registry.get(id)[lang] = path;
};
const pathFor = (id, lang) => registry.get(id)?.[lang] ?? registry.get(id)?.[DEFAULT] ?? prefix(lang);

/** Rewrites site-relative links in content ("cubby/privacy/") for the page's language. */
const linkerFor = (lang) => (href) => {
  if (/^(https?:|mailto:|#|\/)/.test(href)) return href;
  if (href.startsWith('img/') || href.startsWith('blog/')) return url(href);
  const translated = prefix(lang) + href;
  return url(plannedPaths.has(translated) ? translated : href);
};
const plannedPaths = new Set();

function widthsOf(src) {
  const dir = join(root, 'static', dirname(src));
  const name = src.split('/').pop();
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((f) => new RegExp(`^${name}-(\\d+)\\.webp$`).exec(f))
    .filter(Boolean)
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b);
}
function picture(src, alt, { w, h, sizes = '100vw', cls = '', eager = false } = {}) {
  const ws = widthsOf(src);
  const dims = w ? ` width="${w}" height="${h}"` : '';
  if (!ws.length) return `<img class="${cls}" src="${url(src)}" alt="${esc(alt)}"${dims}>`;
  const largest = ws[ws.length - 1];
  return `<img class="${cls}" src="${url(`${src}-${largest}.webp`)}" srcset="${ws.map((x) => `${url(`${src}-${x}.webp`)} ${x}w`).join(', ')}" sizes="${sizes}" alt="${esc(alt)}"${dims} ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
}
const largestImage = (src) => {
  const ws = widthsOf(src);
  return ws.length ? `${src}-${ws[ws.length - 1]}.webp` : src;
};
const fmtDate = (d, lang) => new Date(d + 'T12:00:00Z').toLocaleDateString(LANGS.find((l) => l.code === lang).locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const readingTime = (md) => Math.max(1, Math.round(plainText(md).split(' ').length / 200));

const written = [];
function write(path, html) {
  const file = join(dist, path, path.endsWith('.html') ? '' : 'index.html');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
  written.push({ path, html });
}

/** Deep merge for translations: objects merge, arrays and values replace. */
function merge(base, over) {
  if (Array.isArray(over) || typeof over !== 'object' || over === null) return over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = k in base ? merge(base[k], v) : v;
  return out;
}

// ---------------------------------------------------------------- content

function productIn(slug, lang) {
  const base = json(`content/products/${slug}/product.json`);
  const file = `content/products/${slug}/product.${lang}.json`;
  const p = lang !== DEFAULT && has(file) ? merge(base, json(file)) : base;
  p.short = p.shortName ?? p.name;
  return p;
}
const productsIn = (lang) => site.productOrder.map((s) => productIn(s, lang));
const productsEn = productsIn(DEFAULT);
const productBySlug = Object.fromEntries(productsEn.map((p) => [p.slug, p]));

const posts = readdirSync(join(root, 'content/blog'))
  .filter((f) => f.endsWith('.md'))
  .map((f) => {
    const { data, body } = parseFrontMatter(read(`content/blog/${f}`));
    return { ...data, slug: f.replace(/\.md$/, ''), body, minutes: readingTime(body), tags: data.tags ?? [] };
  })
  .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));

/** A document in its language if translated, else null. */
function docSource(base, lang) {
  const ext = base.endsWith('.html') ? '.html' : '.md';
  const stem = base.slice(0, -ext.length);
  if (lang !== DEFAULT && has(`${stem}.${lang}${ext}`)) return `${stem}.${lang}${ext}`;
  return lang === DEFAULT ? base : null;
}

// Plan every path first so links can point at translations that exist.
for (const l of LANGS) {
  const pre = prefix(l.code);
  for (const p of ['', 'products/', 'about/', 'privacy/']) plannedPaths.add(pre + p);
  for (const slug of site.productOrder) {
    plannedPaths.add(`${pre}${slug}/`);
    const p = productIn(slug, l.code);
    for (const d of [...p.legal.map((x) => ({ slug: x.slug, file: `${x.slug}.md` })), ...p.extraPages]) {
      if (docSource(`content/products/${slug}/${d.file}`, l.code)) plannedPaths.add(`${pre}${slug}/${d.slug}/`);
    }
  }
}

// ---------------------------------------------------------------- layout

// Stüdyo amblemi: üst bant ve alt bilgi koyu zeminli, krem kenarlı sürüm
const mark = () => `<img class="mark" src="${url('img/studio-mark.png')}" alt="" width="40" height="36">`;
const globe = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3 12h18M12 3c2.6 2.7 3.9 5.7 3.9 9s-1.3 6.3-3.9 9c-2.6-2.7-3.9-5.7-3.9-9S9.4 5.7 12 3z" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';

function layout({ lang, id, title, description, body, image, jsonLd = [], noindex = false, theme = '', bodyClass = '' }) {
  const path = pathFor(id, lang);
  const isHome = id === 'home';
  const fullTitle = isHome ? `${site.name} – ${tr(lang, 'tagline').replace(/\.$/, '')}` : `${title} | ${site.name}`;
  const og = abs(image ? largestImage(image) : 'img/studio-512.png');
  const alternates = registry.get(id) ?? {};
  const locale = LANGS.find((l) => l.code === lang).locale;
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${abs(path)}">
${Object.entries(alternates)
  .map(([l, p]) => `<link rel="alternate" hreflang="${l}" href="${abs(p)}">`)
  .join('\n')}${alternates[DEFAULT] && Object.keys(alternates).length > 1 ? `\n<link rel="alternate" hreflang="x-default" href="${abs(alternates[DEFAULT])}">` : ''}
${noindex ? '<meta name="robots" content="noindex">\n' : ''}<meta property="og:type" content="${id.startsWith('post:') ? 'article' : 'website'}">
<meta property="og:locale" content="${locale.replace('-', '_')}">
<meta property="og:site_name" content="${esc(site.name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${abs(path)}">
<meta property="og:image" content="${og}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#11131f">
<link rel="icon" href="${url('img/favicon-32.png')}" sizes="32x32">
<link rel="apple-touch-icon" href="${url('img/studio-512.png')}">
<link rel="alternate" type="application/atom+xml" title="${esc(site.name)} blog" href="${url('feed.xml')}">
<link rel="stylesheet" href="${url('css/site.css')}">
${jsonLd.map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, '\\u003c')}</script>`).join('\n')}
</head>
<body class="${[theme && `theme theme-${theme}`, bodyClass].filter(Boolean).join(' ')}">
<a class="skip" href="#main">${esc(tr(lang, 'skip'))}</a>
${header(lang, id)}
<main id="main">
${body}
</main>
${footer(lang)}
<script src="${url('js/site.js')}" defer></script>
</body>
</html>
`;
}

function header(lang, id) {
  const pre = prefix(lang);
  const products = productsIn(lang);
  const current = (cond) => (cond ? ' aria-current="page"' : '');
  const inProducts = id === 'products' || site.productOrder.some((s) => id === `product:${s}` || id.startsWith(`doc:${s}:`));
  return `<header class="site-header">
  <div class="wrap header-row">
    <a class="brand" href="${url(pre)}">${mark()}<span>Tiny Legion <em>Studio</em></span></a>
    <nav class="nav" aria-label="${esc(tr(lang, 'navMain'))}">
      <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="nav-list"><span class="sr">${esc(tr(lang, 'menu'))}</span><i></i><i></i></button>
      <ul id="nav-list">
        <li class="has-menu">
          <details class="menu">
            <summary${current(inProducts)}>${esc(tr(lang, 'navProducts'))}</summary>
            <div class="menu-panel">
              ${products
                .map(
                  (p) => `<a class="menu-item" href="${url(pathFor(`product:${p.slug}`, lang))}" style="--c:${p.color}"><img src="${url(p.icon)}" alt="" width="36" height="36"><span><strong>${esc(p.name)}</strong><small>${esc(p.type)} · ${esc(p.status === 'live' ? tr(lang, 'availableNow') : tr(lang, 'comingSoon'))}</small></span></a>`,
                )
                .join('\n              ')}
              <a class="menu-all" href="${url(pre + 'products/')}">${esc(tr(lang, 'allProducts'))}</a>
            </div>
          </details>
        </li>
        <li><a href="${url('blog/')}"${current(id.startsWith('blog') || id.startsWith('post:'))}>${esc(tr(lang, 'navBlog'))}</a></li>
        <li><a href="${url(pre + 'about/')}"${current(id === 'about')}>${esc(tr(lang, 'navAbout'))}</a></li>
        <li class="has-menu">
          <details class="menu lang-menu">
            <summary aria-label="${esc(tr(lang, 'language'))}">${globe}<span>${lang.toUpperCase()}</span></summary>
            <div class="menu-panel menu-small">
              ${LANGS.map((l) => `<a class="menu-lang" href="${url(pathFor(id, l.code))}" hreflang="${l.code}" lang="${l.code}"${l.code === lang ? ' aria-current="true"' : ''}>${esc(l.name)}</a>`).join('\n              ')}
            </div>
          </details>
        </li>
        <li><a class="nav-cta" href="mailto:${site.email}">${esc(tr(lang, 'navContact'))}</a></li>
      </ul>
    </nav>
  </div>
</header>`;
}

function footer(lang) {
  const pre = prefix(lang);
  const products = productsIn(lang);
  return `<footer class="site-footer">
  <div class="wrap">
    <div class="footer-grid">
      <div class="footer-brand">
        <a class="brand" href="${url(pre)}">${mark()}<span>Tiny Legion <em>Studio</em></span></a>
        <p>${esc(tr(lang, 'footerTagline'))}</p>
        <a class="footer-mail" href="mailto:${site.email}">${site.email}</a>
      </div>
      <div>
        <h2>${esc(tr(lang, 'navProducts'))}</h2>
        <ul>${products.map((p) => `<li><a href="${url(pathFor(`product:${p.slug}`, lang))}">${esc(p.name)}</a></li>`).join('')}</ul>
      </div>
      <div>
        <h2>${esc(tr(lang, 'footerStudio'))}</h2>
        <ul>
          <li><a href="${url(pre + 'about/')}">${esc(tr(lang, 'navAbout'))}</a></li>
          <li><a href="${url('blog/')}">${esc(tr(lang, 'navBlog'))}</a></li>
          <li><a href="${url('feed.xml')}">RSS</a></li>
          <li><a href="mailto:${site.email}">${esc(tr(lang, 'navContact'))}</a></li>
        </ul>
      </div>
      <div>
        <h2>${esc(tr(lang, 'footerLegal'))}</h2>
        <ul>
          ${products.flatMap((p) => p.legal.map((l) => `<li><a href="${url(pathFor(`doc:${p.slug}:${l.slug}`, lang))}">${esc(p.short)} · ${esc(l.title)}</a></li>`)).join('\n          ')}
          <li><a href="${url(pre + 'privacy/')}">${esc(tr(lang, 'websitePrivacy'))}</a></li>
        </ul>
      </div>
    </div>
    <div class="footer-bottom">
      <p class="fine">${esc(tr(lang, 'footerFine'))}</p>
      <p class="fine">&copy; ${year} ${esc(site.name)}</p>
    </div>
  </div>
</footer>`;
}

// ---------------------------------------------------------------- components

// Store marks (Simple Icons, CC0).
const STORE_ICONS = { 'App Store': 'M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701', 'Google Play': 'M22.018 13.298l-3.919 2.218-3.515-3.493 3.543-3.521 3.891 2.202a1.49 1.49 0 0 1 0 2.594zM1.337.924a1.486 1.486 0 0 0-.112.568v21.017c0 .217.045.419.124.6l11.155-11.087L1.337.924zm12.207 10.065l3.258-3.238L3.45.195a1.466 1.466 0 0 0-.946-.179l11.04 10.973zm0 2.067l-11 10.933c.298.036.612-.016.906-.183l13.324-7.54-3.23-3.21z' };
const storeIcon = (label) => (STORE_ICONS[label] ? `<svg class="store-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="${STORE_ICONS[label]}"/></svg>` : '');
// Official store badges, shown when a product sets storeBadges.
const STORE_BADGES = {
  'App Store': { src: 'img/stores/app-store.svg', alt: 'Download on the App Store', w: 156, h: 52 },
  'Google Play': { src: 'img/stores/google-play.png', alt: 'Get it on Google Play', w: 175, h: 52 },
};
function storeButtons(p, lang, { size = '' } = {}) {
  if (p.storeBadges) {
    return `<div class="actions store-badges">${p.stores
      .map((s) => {
        const b = STORE_BADGES[s.label];
        const img = `<img src="${url(b.src)}" alt="${esc(b.alt)}" width="${b.w}" height="${b.h}">`;
        return s.url
          ? `<a class="store-badge" href="${esc(s.url)}" rel="noopener">${img}</a>`
          : `<span class="store-badge is-soon" aria-disabled="true">${img}<small>${esc(tr(lang, 'comingSoon'))}</small></span>`;
      })
      .join('')}</div>`;
  }
  return `<div class="actions">${p.stores
    .map((s, i) =>
      s.url
        ? `<a class="btn ${i === 0 ? 'btn-accent' : 'btn-ghost'} ${size}" href="${esc(s.url)}" rel="noopener">${storeIcon(s.label)}${esc(s.label)}</a>`
        : `<span class="btn btn-soon ${size}" aria-disabled="true">${storeIcon(s.label)}${esc(s.label)} <small>${esc(tr(lang, 'comingSoon'))}</small></span>`,
    )
    .join('')}</div>`;
}

function media(p, { eager = false, sizes } = {}) {
  if (p.frame === 'phone') {
    const back = p.gallery[2] ?? p.gallery[1];
    const side = p.gallery[3] ?? p.gallery[1];
    return `<div class="phones">
      <figure class="phone phone-left">${picture(back.src, back.alt, { w: back.w, h: back.h, sizes: '(min-width: 900px) 230px, 40vw' })}</figure>
      <figure class="phone phone-front">${picture(p.hero.src, p.hero.alt, { w: p.hero.w, h: p.hero.h, sizes: '(min-width: 900px) 280px, 50vw', eager })}</figure>
      <figure class="phone phone-right">${picture(side.src, side.alt, { w: side.w, h: side.h, sizes: '(min-width: 900px) 230px, 40vw' })}</figure>
    </div>`;
  }
  return `<figure class="browser"><div class="browser-bar"><i></i><i></i><i></i></div>${picture(p.hero.src, p.hero.alt, { w: p.hero.w, h: p.hero.h, sizes: sizes ?? '(min-width: 1100px) 640px, 92vw', eager })}</figure>`;
}

const statusPill = (p, lang) => `<span class="pill ${p.status === 'live' ? 'pill-live' : 'pill-soon'}">${esc(p.status === 'live' ? tr(lang, 'availableNow') : tr(lang, 'comingSoon'))}</span>`;
const productIcon = (p, cls = 'p-icon') => `<img class="${cls}" src="${url(p.icon)}" alt="" width="48" height="48">`;

function postCard(post, lang, { large = false } = {}) {
  const prod = productBySlug[post.product];
  return `<article class="post-card${large ? ' post-card-large' : ''}${prod ? ` tint-${prod.slug}` : ''}" lang="en">
    <a class="post-cover" href="${url(`blog/${post.slug}/`)}" tabindex="-1" aria-hidden="true">${post.cover ? picture(post.cover, post.coverAlt ?? '', { sizes: large ? '(min-width: 900px) 640px, 92vw' : '(min-width: 900px) 380px, 92vw' }) : ''}</a>
    <div class="post-body">
      <p class="post-meta">${prod ? `<span class="tag">${esc(prod.short)}</span>` : '<span class="tag">Studio</span>'}<span>${esc(tr(lang, 'minRead', { n: post.minutes }))}</span>${lang !== DEFAULT ? `<span class="lang-badge">EN</span>` : ''}</p>
      <h3><a href="${url(`blog/${post.slug}/`)}">${esc(post.title)}</a></h3>
      <p>${esc(post.description)}</p>
    </div>
  </article>`;
}

const breadcrumbLd = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(path) })),
});
const crumbs = (lang, items) =>
  `<nav class="crumbs" aria-label="${esc(tr(lang, 'breadcrumb'))}"><ol>${items
    .map(([name, path], i) => (i === items.length - 1 ? `<li aria-current="page">${esc(name)}</li>` : `<li><a href="${url(path)}">${esc(name)}</a></li>`))
    .join('')}</ol></nav>`;

const organization = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: site.name,
  url: abs(),
  logo: abs('img/studio-512.png'),
  email: site.email,
};

// ---------------------------------------------------------------- pages

function homePage(lang) {
  const pre = prefix(lang);
  const products = productsIn(lang);
  // Ana sayfa vitrini: ürünlerin gerçek ekranları, sabit yerleşim (yüklenirken kayma olmaz)
  const show = (p, cls) => `<a class="shot ${cls}" href="${url(pathFor(`product:${p.slug}`, lang))}" style="--c:${p.color}">
        <span class="shot-frame">${p.frame === 'phone' ? '' : '<span class="shot-bar" aria-hidden="true"><i></i><i></i><i></i></span>'}${picture(p.frame === 'phone' ? p.gallery[0].src : p.hero.src, p.hero.alt, { w: p.hero.w, h: p.hero.h, sizes: p.frame === 'phone' ? '(min-width: 900px) 170px, 28vw' : '(min-width: 900px) 420px, 66vw' })}</span>
        <span class="shot-name">${productIcon(p, 'shot-icon')}${esc(p.short)}</span>
      </a>`;
  const desks = products.filter((p) => p.frame !== 'phone'), phones = products.filter((p) => p.frame === 'phone');
  const showcase = [...desks.map((p, i) => show(p, `desk d${i}`)), ...phones.map((p, i) => show(p, `phone-shot p${i}`))].join('');
  const bands = products
    .map(
      (p, i) => `<section class="band band-${p.slug} theme theme-${p.slug}" aria-labelledby="band-${p.slug}">
    <div class="wrap band-grid ${i % 2 ? 'flip' : ''}">
      <div class="band-media">${media(p)}</div>
      <div class="band-copy">
        ${p.logo ? `<div class="band-logo">${picture(p.logo.src, p.logo.alt, { w: p.logo.w, h: p.logo.h, sizes: '300px' })}</div>` : `<p class="kicker">${productIcon(p, 'kicker-icon lg')}<span>${esc(p.type)}</span>${statusPill(p, lang)}</p>`}
        ${p.logo ? `<p class="kicker"><span>${esc(p.type)}</span>${statusPill(p, lang)}</p>` : ''}
        <h3 id="band-${p.slug}">${esc(p.logo ? p.tagline : p.name)}</h3>
        ${p.logo ? '' : `<p class="band-tagline">${esc(p.tagline)}</p>`}
        <p class="band-summary">${esc(p.summary)}</p>
        <ul class="ticks">${p.features.slice(0, 3).map((f) => `<li>${esc(f.title)}</li>`).join('')}</ul>
        <div class="actions"><a class="btn btn-accent btn-lg" href="${url(pathFor(`product:${p.slug}`, lang))}">${esc(tr(lang, 'explore', { name: p.short }))}</a>${
          p.storeBadges
            ? ''
            : p.stores.find((s) => s.url)
            ? `<a class="btn btn-ghost btn-lg" href="${esc(p.stores.find((s) => s.url).url)}" rel="noopener">${esc(p.stores.find((s) => s.url).label)}</a>`
            : `<span class="soon-note">${esc(p.statusText)}</span>`
        }</div>
        ${p.storeBadges ? storeButtons(p, lang) : ''}
      </div>
    </div>
  </section>`,
    )
    .join('\n');
  const rules = strings[lang].rules ?? strings[DEFAULT].rules;
  const body = `
<section class="hero">
  <div class="wrap hero-grid">
    <div class="hero-copy">
      <h1>${esc(tr(lang, 'heroTitleA'))}</h1>
      <p class="lede">${esc(tr(lang, 'heroLede'))}</p>
      <div class="actions"><a class="btn btn-light btn-lg" href="#products">${esc(tr(lang, 'heroCta'))}</a><a class="btn btn-outline-light btn-lg" href="${url('blog/')}">${esc(tr(lang, 'heroCtaBlog'))}</a></div>
    </div>
    <div class="showcase" aria-label="${esc(tr(lang, 'navProducts'))}">${showcase}</div>
  </div>
</section>

<section id="products" class="section section-intro">
  <div class="wrap">
    <header class="section-head"><p class="eyebrow">${esc(tr(lang, 'navProducts'))}</p><h2>${esc(tr(lang, 'productsTitle'))}</h2><p>${esc(tr(lang, 'productsIntro'))}</p></header>
  </div>
</section>
${bands}

<section class="section principles">
  <div class="wrap">
    <header class="section-head"><p class="eyebrow">${esc(tr(lang, 'rulesEyebrow'))}</p><h2>${esc(tr(lang, 'rulesTitle'))}</h2></header>
    <ol class="rules">${rules.map((r) => `<li><h3>${esc(r.t)}</h3><p>${esc(r.d)}</p></li>`).join('')}</ol>
  </div>
</section>

<section class="section">
  <div class="wrap">
    <header class="section-head row"><div><p class="eyebrow">${esc(tr(lang, 'blogEyebrow'))}</p><h2>${esc(tr(lang, 'blogTitle'))}</h2>${lang !== DEFAULT ? `<p>${esc(tr(lang, 'blogEnglishNote'))}</p>` : ''}</div><a class="link-arrow" href="${url('blog/')}">${esc(tr(lang, 'allPosts'))}</a></header>
    <div class="post-grid">${posts.slice(0, 3).map((p) => postCard(p, lang)).join('')}</div>
  </div>
</section>

<section class="section cta-band">
  <div class="wrap cta-inner">
    <div><h2>${esc(tr(lang, 'ctaTitle'))}</h2><p>${esc(tr(lang, 'ctaText'))}</p></div>
    <a class="btn btn-light btn-lg" href="mailto:${site.email}">${site.email}</a>
  </div>
</section>`;
  write(pre, layout({ lang, id: 'home', title: site.name, description: tr(lang, 'siteDescription'), body, bodyClass: 'home', jsonLd: [organization, { '@context': 'https://schema.org', '@type': 'WebSite', name: site.name, url: abs(), inLanguage: lang }] }));
}

function productsPage(lang) {
  const pre = prefix(lang);
  const products = productsIn(lang);
  const items = [[tr(lang, 'home'), pre], [tr(lang, 'navProducts'), pre + 'products/']];
  const body = `
<section class="page-head"><div class="wrap">
  ${crumbs(lang, items)}
  <h1>${esc(tr(lang, 'navProducts'))}</h1>
  <p class="lede">${esc(tr(lang, 'productsLede'))}</p>
</div></section>
<section class="section tight"><div class="wrap product-grid">
  ${products
    .map(
      (p) => `<a class="product-card tint-${p.slug}" href="${url(pathFor(`product:${p.slug}`, lang))}">
      <div class="product-card-media">${picture(p.frame === 'phone' ? p.gallery[0].src : p.hero.src, p.hero.alt, { sizes: '(min-width: 900px) 380px, 92vw' })}</div>
      <div class="product-card-body">
        <p class="kicker">${productIcon(p, 'kicker-icon')}<span>${esc(p.type)}</span>${statusPill(p, lang)}</p>
        <h2>${esc(p.name)}</h2>
        <p>${esc(p.summary)}</p>
        <span class="link-arrow">${esc(tr(lang, 'explore', { name: p.short }))}</span>
      </div>
    </a>`,
    )
    .join('\n')}
</div></section>`;
  write(pre + 'products/', layout({ lang, id: 'products', title: tr(lang, 'navProducts'), description: tr(lang, 'productsLede'), body, jsonLd: [breadcrumbLd(items)] }));
}

function productPage(slug, lang) {
  const p = productIn(slug, lang);
  const pre = prefix(lang);
  const path = pre + slug + '/';
  const related = posts.filter((x) => x.product === slug).slice(0, 3);
  const items = [[tr(lang, 'home'), pre], [tr(lang, 'navProducts'), pre + 'products/'], [p.name, path]];
  const plans = p.plans
    ? `<section class="section plans-section"><div class="wrap narrow">
    <header class="section-head"><p class="eyebrow">${esc(tr(lang, 'plans'))}</p><h2>${esc(p.plans.title)}</h2><p>${esc(p.plans.intro)}</p></header>
    <div class="table-wrap"><table class="plans"><thead><tr><th scope="col"><span class="sr">${esc(tr(lang, 'feature'))}</span></th>${p.plans.columns.map((c, i) => `<th scope="col"${i === p.plans.columns.length - 1 ? ' class="pro"' : ''}>${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${p.plans.rows.map((r) => `<tr><th scope="row">${esc(r[0])}</th>${r.slice(1).map((c, i) => `<td${i === r.length - 2 ? ' class="pro"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
  </div></section>`
    : '';
  const extras = p.extraPages.filter((x) => !x.noindex);
  const heroTitle = p.logo
    ? `<div class="p-logo">${picture(p.logo.src, p.logo.alt, { w: p.logo.w, h: p.logo.h, sizes: '360px', eager: true })}</div>
      <h1><span class="sr">${esc(p.name)}: </span><span class="h1-tagline">${esc(p.tagline)}</span></h1>
      <p class="kicker"><span>${esc(p.type)}</span>${statusPill(p, lang)}</p>`
    : `<p class="kicker">${productIcon(p, 'kicker-icon lg')}<span>${esc(p.type)}</span>${statusPill(p, lang)}</p>
      <h1>${esc(p.name)}<span class="sr">: </span><span class="p-tagline">${esc(p.tagline)}</span></h1>`;
  const body = `
<section class="p-hero">
  <div class="p-hero-deco" aria-hidden="true"></div>
  <div class="wrap p-hero-grid">
    <div class="p-hero-copy">
      ${crumbs(lang, items)}
      ${heroTitle}
      <p class="lede">${esc(p.intro)}</p>
      ${storeButtons(p, lang, { size: 'btn-lg' })}
      <ul class="chips" aria-label="${esc(tr(lang, 'worksWith'))}">${p.platforms.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    </div>
    <div class="p-hero-media">${media(p, { eager: true })}</div>
  </div>
</section>

<section class="section tight shots" aria-labelledby="shots">
  <div class="wrap">
    <header class="section-head row"><h2 id="shots">${esc(tr(lang, 'seeInAction'))}</h2><div class="scroller-nav"><button type="button" data-scroll="-1" aria-label="${esc(tr(lang, 'previous'))}">‹</button><button type="button" data-scroll="1" aria-label="${esc(tr(lang, 'next'))}">›</button></div></header>
  </div>
  <div class="scroller ${p.frame === 'phone' ? 'scroller-phone' : ''}" tabindex="0" aria-label="${esc(tr(lang, 'screenshots'))}">
    ${p.gallery
      .map(
        (g) => `<figure><a href="${url(largestImage(g.src))}">${picture(g.src, g.alt, { w: g.w, h: g.h, sizes: p.frame === 'phone' ? '260px' : '(min-width: 900px) 720px, 86vw' })}</a><figcaption>${esc(g.alt)}</figcaption></figure>`,
      )
      .join('\n    ')}
  </div>
</section>

<section class="section features-section"><div class="wrap">
  <header class="section-head"><p class="eyebrow">${esc(tr(lang, 'features'))}</p><h2>${esc(tr(lang, 'whatDoes', { name: p.short }))}</h2></header>
  <div class="features">${p.features.map((f, i) => `<article class="feature"><span class="feature-num">${String(i + 1).padStart(2, '0')}</span><h3>${esc(f.title)}</h3><p>${esc(f.text)}</p></article>`).join('')}</div>
  ${extras.length ? `<div class="extra-links">${extras.map((x) => `<a class="extra-link" href="${url(pathFor(`doc:${slug}:${x.slug}`, lang))}"><strong>${esc(x.title)}</strong><span>${esc(x.description ?? '')}</span></a>`).join('')}</div>` : ''}
</div></section>

${plans}

<section class="section faq-section"><div class="wrap narrow">
  <header class="section-head"><p class="eyebrow">FAQ</p><h2>${esc(tr(lang, 'questions'))}</h2></header>
  <div class="faq">${p.faq.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</div>
</div></section>

${related.length ? `<section class="section"><div class="wrap"><header class="section-head row"><div><p class="eyebrow">${esc(tr(lang, 'guides'))}</p><h2>${esc(tr(lang, 'learnMore', { name: p.short }))}</h2>${lang !== DEFAULT ? `<p>${esc(tr(lang, 'blogEnglishNote'))}</p>` : ''}</div><a class="link-arrow" href="${url('blog/')}">${esc(tr(lang, 'allPosts'))}</a></header><div class="post-grid">${related.map((x) => postCard(x, lang)).join('')}</div></div></section>` : ''}

<section class="section legal-band"><div class="wrap">
  <p>${p.legal.map((l) => `<a href="${url(pathFor(`doc:${slug}:${l.slug}`, lang))}">${esc(p.short)} · ${esc(l.title)}</a>`).join(' · ')} · <a href="mailto:${site.email}">${esc(tr(lang, 'support'))}</a></p>
  ${p.disclaimer ? `<p class="fine">${esc(p.disclaimer)}</p>` : ''}
</div></section>`;
  const app = {
    '@context': 'https://schema.org',
    ...p.schema,
    name: p.name,
    description: p.description,
    url: abs(path),
    inLanguage: lang,
    image: abs(largestImage(p.hero.src)),
    publisher: { '@type': 'Organization', name: site.name, url: abs() },
    ...(p.status === 'live' ? { offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' } } : {}),
  };
  const faq = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: p.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) };
  write(path, layout({ lang, id: `product:${slug}`, title: p.fullName, description: p.description, body, image: p.hero.src, theme: slug, bodyClass: 'product', jsonLd: [app, faq, breadcrumbLd(items)] }));
}

function docPages(slug, lang) {
  const p = productIn(slug, lang);
  const docs = [...p.legal.map((l) => ({ slug: l.slug, file: `${l.slug}.md`, title: l.title, legal: true })), ...p.extraPages];
  for (const d of docs) {
    const file = docSource(`content/products/${slug}/${d.file}`, lang);
    if (!file) continue;
    const src = read(file);
    let html;
    let data = {};
    if (file.endsWith('.md')) {
      const fm = parseFrontMatter(src);
      data = fm.data;
      html = renderMarkdown(fm.body, { link: linkerFor(lang) }).html;
    } else html = src.replaceAll('{{base}}', site.basePath).replaceAll('{{lang}}', prefix(lang));
    const pre = prefix(lang);
    const path = `${pre}${slug}/${d.slug}/`;
    const title = data.title ?? d.title;
    const kind = file.endsWith('.html') ? 'tool' : 'doc';
    const siblings = docs.filter((x) => !x.noindex).map((x) => [x.title, pathFor(`doc:${slug}:${x.slug}`, lang), `doc:${slug}:${x.slug}`]);
    const items = [[tr(lang, 'home'), pre], [p.name, pre + slug + '/'], [d.title, path]];
    const body = `
<section class="page-head accent-head"><div class="wrap ${kind === 'tool' ? '' : 'narrow'}">
  ${crumbs(lang, items)}
  <h1>${esc(title)}</h1>
  ${data.updated ? `<p class="muted">${esc(tr(lang, 'lastUpdated'))}: ${fmtDate(data.updated, lang)}</p>` : ''}
</div></section>
<section class="section tight"><div class="wrap ${kind === 'tool' ? 'tool' : 'doc-grid'}">
  <article class="prose">${html}</article>
  ${kind === 'tool' ? '' : `<aside class="doc-aside"><a class="doc-product" href="${url(pathFor(`product:${slug}`, lang))}">${productIcon(p, 'kicker-icon')}<span><strong>${esc(p.name)}</strong><small>${esc(p.type)}</small></span></a>${siblings.length > 1 ? `<h2>${esc(tr(lang, 'documents'))}</h2><ul>${siblings.map(([t, h]) => `<li><a href="${url(h)}"${h === path ? ' aria-current="page"' : ''}>${esc(t)}</a></li>`).join('')}</ul>` : ''}<p class="muted small">${esc(tr(lang, 'questionsShort'))} <a href="mailto:${site.email}">${site.email}</a></p></aside>`}
</div></section>`;
    write(path, layout({ lang, id: `doc:${slug}:${d.slug}`, title, description: data.description ?? d.description ?? p.description, body, noindex: d.noindex, theme: slug, bodyClass: 'doc', jsonLd: [breadcrumbLd(items)] }));
  }
}

function blogIndex() {
  const lang = DEFAULT;
  const [first, ...rest] = posts;
  const items = [[tr(lang, 'home'), ''], ['Blog', 'blog/']];
  const body = `
<section class="page-head"><div class="wrap">
  ${crumbs(lang, items)}
  <h1>Blog</h1>
  <p class="lede">${esc(tr(lang, 'blogLede'))}</p>
</div></section>
<section class="section tight"><div class="wrap">
  ${first ? postCard(first, lang, { large: true }) : ''}
  <div class="post-grid">${rest.map((p) => postCard(p, lang)).join('')}</div>
</div></section>`;
  write('blog/', layout({ lang, id: 'blog', title: 'Blog', description: tr(lang, 'blogLede'), body, jsonLd: [breadcrumbLd(items)] }));
}

function blogPost(post) {
  const lang = DEFAULT;
  const path = `blog/${post.slug}/`;
  const prod = productBySlug[post.product];
  const { html, headings } = renderMarkdown(post.body, { link: linkerFor(lang) });
  const toc = headings.filter((h) => h.level === 2);
  const related = [...posts.filter((x) => x.slug !== post.slug && x.product === post.product), ...posts.filter((x) => x.slug !== post.slug && x.product !== post.product)].slice(0, 3);
  const items = [[tr(lang, 'home'), ''], ['Blog', 'blog/'], [post.title, path]];
  const body = `
<article class="post">
  <header class="post-head"><div class="wrap narrow">
    ${crumbs(lang, items)}
    <p class="post-meta">${prod ? `<a class="tag" href="${url(prod.slug + '/')}">${esc(prod.short)}</a>` : '<span class="tag">Studio</span>'}<time datetime="${post.date}">${fmtDate(post.date, lang)}</time><span>${esc(tr(lang, 'minRead', { n: post.minutes }))}</span></p>
    <h1>${esc(post.title)}</h1>
    <p class="lede">${esc(post.description)}</p>
  </div></header>
  ${post.cover ? `<div class="wrap post-cover-wrap">${picture(post.cover, post.coverAlt ?? '', { sizes: '(min-width: 1100px) 1040px, 92vw', eager: true, cls: prod?.frame === 'phone' ? 'cover-phone' : '' })}</div>` : ''}
  <div class="wrap post-grid-layout">
    ${toc.length > 2 ? `<nav class="toc" aria-label="${esc(tr(lang, 'onThisPage'))}"><h2>${esc(tr(lang, 'onThisPage'))}</h2><ol>${toc.map((h) => `<li><a href="#${h.id}">${esc(h.text)}</a></li>`).join('')}</ol></nav>` : '<div></div>'}
    <div class="prose">${html}
      ${prod ? `<aside class="cta-card"><div>${productIcon(prod, 'kicker-icon lg')}</div><div><h2>${esc(prod.name)}</h2><p>${esc(prod.summary)}</p><div class="actions"><a class="btn btn-accent" href="${url(prod.slug + '/')}">${esc(tr(lang, 'explore', { name: prod.short }))}</a>${prod.stores.find((s) => s.url) ? `<a class="btn btn-ghost" href="${esc(prod.stores.find((s) => s.url).url)}" rel="noopener">${esc(prod.stores.find((s) => s.url).label)}</a>` : `<span class="muted small">${esc(prod.statusText)}</span>`}</div></div></aside>` : ''}
      ${post.tags.length ? `<p class="post-tags">${post.tags.map((t) => `<span>#${esc(t)}</span>`).join(' ')}</p>` : ''}
    </div>
  </div>
</article>
<section class="section"><div class="wrap"><header class="section-head"><h2>${esc(tr(lang, 'keepReading'))}</h2></header><div class="post-grid">${related.map((x) => postCard(x, lang)).join('')}</div></div></section>`;
  write(
    path,
    layout({
      lang,
      id: `post:${post.slug}`,
      title: post.title,
      description: post.description,
      body,
      image: post.cover,
      theme: prod?.slug ?? '',
      bodyClass: 'blog-post',
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'BlogPosting',
          headline: post.title,
          description: post.description,
          inLanguage: 'en',
          datePublished: post.date,
          dateModified: post.updated ?? post.date,
          image: post.cover ? abs(largestImage(post.cover)) : abs('img/studio-512.png'),
          mainEntityOfPage: abs(path),
          author: { '@type': 'Organization', name: site.name, url: abs() },
          publisher: { '@type': 'Organization', name: site.name, logo: { '@type': 'ImageObject', url: abs('img/studio-512.png') } },
          keywords: post.tags.join(', '),
        },
        breadcrumbLd(items),
      ],
    }),
  );
}

function standalonePage(name, lang) {
  const file = lang === DEFAULT ? `content/pages/${name}.md` : `content/pages/${name}.${lang}.md`;
  if (!has(file)) return;
  const { data, body: md } = parseFrontMatter(read(file));
  const pre = prefix(lang);
  const path = `${pre}${name}/`;
  const items = [[tr(lang, 'home'), pre], [data.title, path]];
  const body = `
<section class="page-head"><div class="wrap narrow">
  ${crumbs(lang, items)}
  <h1>${esc(data.heading ?? data.title)}</h1>
  ${data.updated ? `<p class="muted">${esc(tr(lang, 'lastUpdated'))}: ${fmtDate(data.updated, lang)}</p>` : ''}
</div></section>
<section class="section tight"><div class="wrap narrow"><article class="prose">${renderMarkdown(md, { link: linkerFor(lang) }).html}</article></div></section>`;
  write(path, layout({ lang, id: name, title: data.title, description: data.description, body, jsonLd: [breadcrumbLd(items)] }));
}

function notFound() {
  const lang = DEFAULT;
  const body = `<section class="page-head center"><div class="wrap narrow"><p class="eyebrow">404</p><h1>${esc(tr(lang, 'notFoundTitle'))}</h1><p class="lede">${esc(tr(lang, 'notFoundText'))}</p><div class="actions center"><a class="btn btn-accent" href="${url()}">${esc(tr(lang, 'goHome'))}</a><a class="btn btn-ghost" href="${url('blog/')}">Blog</a></div></div></section>`;
  writeFileSync(join(dist, '404.html'), layout({ lang, id: '404', title: tr(lang, 'notFoundTitle'), description: tr(lang, 'notFoundText'), body, noindex: true }));
}

function feeds() {
  const indexable = written.filter((w) => !w.html.includes('name="robots" content="noindex"'));
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${indexable
  .map((w) => {
    const post = posts.find((x) => w.path === `blog/${x.slug}/`);
    return `  <url><loc>${abs(w.path)}</loc>${post ? `<lastmod>${post.updated ?? post.date}</lastmod>` : ''}</url>`;
  })
  .join('\n')}
</urlset>
`;
  writeFileSync(join(dist, 'sitemap.xml'), sitemap);
  writeFileSync(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${abs('sitemap.xml')}\n`);
  const updated = posts[0]?.date ?? new Date().toISOString().slice(0, 10);
  writeFileSync(
    join(dist, 'feed.xml'),
    `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${esc(site.name)} blog</title>
  <link href="${abs('blog/')}"/>
  <link rel="self" href="${abs('feed.xml')}"/>
  <id>${abs('blog/')}</id>
  <updated>${updated}T12:00:00Z</updated>
${posts
  .map(
    (p) => `  <entry>
    <title>${esc(p.title)}</title>
    <link href="${abs(`blog/${p.slug}/`)}"/>
    <id>${abs(`blog/${p.slug}/`)}</id>
    <updated>${p.updated ?? p.date}T12:00:00Z</updated>
    <author><name>${esc(site.name)}</name></author>
    <summary>${esc(p.description)}</summary>
  </entry>`,
  )
  .join('\n')}
</feed>
`,
  );
  writeFileSync(join(dist, '.nojekyll'), '');
}

// ---------------------------------------------------------------- run

// Register every page first, so headers can link to each page's translations.
for (const l of LANGS) {
  const pre = prefix(l.code);
  register('home', l.code, pre);
  register('products', l.code, pre + 'products/');
  for (const name of ['about', 'privacy']) if (l.code === DEFAULT || has(`content/pages/${name}.${l.code}.md`)) register(name, l.code, `${pre}${name}/`);
  for (const slug of site.productOrder) {
    register(`product:${slug}`, l.code, `${pre}${slug}/`);
    const p = productIn(slug, l.code);
    for (const d of [...p.legal.map((x) => ({ slug: x.slug, file: `${x.slug}.md` })), ...p.extraPages]) {
      if (docSource(`content/products/${slug}/${d.file}`, l.code)) register(`doc:${slug}:${d.slug}`, l.code, `${pre}${slug}/${d.slug}/`);
    }
  }
}
register('blog', DEFAULT, 'blog/');
for (const p of posts) register(`post:${p.slug}`, DEFAULT, `blog/${p.slug}/`);
register('404', DEFAULT, '404.html');

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
cpSync(join(root, 'static'), dist, { recursive: true });
for (const l of LANGS) {
  homePage(l.code);
  productsPage(l.code);
  for (const slug of site.productOrder) {
    productPage(slug, l.code);
    docPages(slug, l.code);
  }
  for (const name of ['about', 'privacy']) standalonePage(name, l.code);
}
blogIndex();
posts.forEach(blogPost);
notFound();
feeds();
console.log(`built ${written.length} pages in ${LANGS.length} languages into dist/ (base ${site.basePath})`);

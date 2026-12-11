/**
 * Builds the static site from content/ into dist/. No dependencies.
 *
 *   content/site.json                  site name, URL, base path, nav
 *   content/products/<slug>/product.json   product page data (+ legal *.md, extra pages)
 *   content/blog/*.md                  blog posts (front matter + Markdown)
 *   content/pages/*.md                 standalone pages (about, privacy)
 *   static/                            copied as-is (css, js, img)
 *
 * Set SITE_URL / BASE_PATH env vars to override site.json (e.g. for a custom domain).
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { escapeHtml as esc, parseFrontMatter, plainText, renderMarkdown } from './lib/markdown.mjs';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
const read = (p) => readFileSync(join(root, p), 'utf8');
const json = (p) => JSON.parse(read(p));

const site = json('content/site.json');
site.url = (process.env.SITE_URL ?? site.url).replace(/\/$/, '');
site.basePath = process.env.BASE_PATH ?? site.basePath;
const year = new Date().getFullYear();

// ---------------------------------------------------------------- helpers

const url = (p = '') => site.basePath + p.replace(/^\//, '');
const abs = (p = '') => site.url + '/' + p.replace(/^\//, '');
/** Rewrites site-relative links in content ("cubby/privacy/") to real URLs. */
const contentLink = (href) => (/^(https?:|mailto:|#|\/)/.test(href) ? href : url(href));

/** Available WebP widths for an image base path like "img/cubby/1-folders". */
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
/** Responsive <img> for a WebP base path. */
function picture(src, alt, { w, h, sizes = '100vw', cls = '', eager = false } = {}) {
  const ws = widthsOf(src);
  if (!ws.length) return `<img class="${cls}" src="${url(src)}" alt="${esc(alt)}"${w ? ` width="${w}" height="${h}"` : ''}>`;
  const largest = ws[ws.length - 1];
  return `<img class="${cls}" src="${url(`${src}-${largest}.webp`)}" srcset="${ws.map((x) => `${url(`${src}-${x}.webp`)} ${x}w`).join(', ')}" sizes="${sizes}" alt="${esc(alt)}"${w ? ` width="${w}" height="${h}"` : ''} ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
}
const largestImage = (src) => {
  const ws = widthsOf(src);
  return ws.length ? `${src}-${ws[ws.length - 1]}.webp` : src;
};
const fmtDate = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const readingTime = (md) => Math.max(1, Math.round(plainText(md).split(' ').length / 220));

function write(path, html) {
  const file = join(dist, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
  pages.push(path);
}
const pages = [];

// ---------------------------------------------------------------- content

const products = site.productOrder.map((slug) => {
  const p = json(`content/products/${slug}/product.json`);
  p.short = p.shortName ?? p.name;
  return p;
});
const productBySlug = Object.fromEntries(products.map((p) => [p.slug, p]));

const posts = readdirSync(join(root, 'content/blog'))
  .filter((f) => f.endsWith('.md'))
  .map((f) => {
    const { data, body } = parseFrontMatter(read(`content/blog/${f}`));
    return { ...data, slug: f.replace(/\.md$/, ''), body, minutes: readingTime(body), tags: data.tags ?? [] };
  })
  .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || (a.order ?? 0) - (b.order ?? 0));

// ---------------------------------------------------------------- layout

const logoSvg = read('static/img/studio-logo.svg').replace('<svg ', '<svg aria-hidden="true" focusable="false" ');

function layout({ title, description, path, body, image, jsonLd = [], noindex = false, accent, accentSoft, bodyClass = '' }) {
  const fullTitle = path === '' ? `${site.name} – ${site.tagline.replace(/\.$/, '')}` : `${title} | ${site.name}`;
  const canonical = abs(path);
  const og = abs(image ? largestImage(image) : 'img/studio-512.png');
  const style = accent ? ` style="--accent:${accent};--accent-soft:${accentSoft ?? '#f3f3f3'}"` : '';
  return `<!doctype html>
<html lang="${site.locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}">
${noindex ? '<meta name="robots" content="noindex">\n' : ''}<meta property="og:type" content="${path.startsWith('blog/') && path !== 'blog/' ? 'article' : 'website'}">
<meta property="og:site_name" content="${esc(site.name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${og}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#11131f">
<link rel="icon" href="${url('img/favicon-32.png')}" sizes="32x32">
<link rel="apple-touch-icon" href="${url('img/studio-512.png')}">
<link rel="alternate" type="application/atom+xml" title="${esc(site.name)} blog" href="${url('feed.xml')}">
<link rel="stylesheet" href="${url('css/site.css')}">
${jsonLd.map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, '\\u003c')}</script>`).join('\n')}
</head>
<body class="${bodyClass}"${style}>
<a class="skip" href="#main">Skip to content</a>
${header(path)}
<main id="main">
${body}
</main>
${footer()}
<script src="${url('js/site.js')}" defer></script>
</body>
</html>
`;
}

function header(path) {
  const current = (href) => (path === href || (href !== '' && path.startsWith(href)) ? ' aria-current="page"' : '');
  return `<header class="site-header">
  <div class="wrap header-row">
    <a class="brand" href="${url()}">${logoSvg}<span>Tiny Legion <em>Studio</em></span></a>
    <nav class="nav" aria-label="Main">
      <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="nav-list"><span class="sr">Menu</span><i></i><i></i></button>
      <ul id="nav-list">
        ${products.map((p) => `<li class="nav-product"><a href="${url(p.slug + '/')}"${current(p.slug + '/')}><span class="dot" style="background:${p.color}"></span>${esc(p.short)}</a></li>`).join('\n        ')}
        ${site.nav.map((n) => `<li><a href="${url(n.href)}"${current(n.href)}>${esc(n.label)}</a></li>`).join('\n        ')}
        <li><a class="nav-cta" href="mailto:${site.email}">Contact</a></li>
      </ul>
    </nav>
  </div>
</header>`;
}

function footer() {
  return `<footer class="site-footer">
  <div class="wrap">
    <div class="footer-grid">
      <div class="footer-brand">
        <a class="brand" href="${url()}">${logoSvg}<span>Tiny Legion <em>Studio</em></span></a>
        <p>${esc(site.tagline)} Small, focused browser extensions and games, made with care.</p>
        <a class="footer-mail" href="mailto:${site.email}">${site.email}</a>
      </div>
      <div>
        <h2>Products</h2>
        <ul>${products.map((p) => `<li><a href="${url(p.slug + '/')}">${esc(p.name)}</a></li>`).join('')}</ul>
      </div>
      <div>
        <h2>Studio</h2>
        <ul>
          <li><a href="${url('about/')}">About</a></li>
          <li><a href="${url('blog/')}">Blog</a></li>
          <li><a href="${url('feed.xml')}">RSS feed</a></li>
          <li><a href="mailto:${site.email}">Contact</a></li>
        </ul>
      </div>
      <div>
        <h2>Legal</h2>
        <ul>
          ${products.flatMap((p) => p.legal.map((l) => `<li><a href="${url(`${p.slug}/${l.slug}/`)}">${esc(p.short)} ${esc(l.title.toLowerCase())}</a></li>`)).join('\n          ')}
          <li><a href="${url('privacy/')}">Website privacy</a></li>
        </ul>
      </div>
    </div>
    <p class="fine">Our products are independent and are not affiliated with, endorsed by or sponsored by the services they work with. Product names are trademarks of their owners.</p>
    <p class="fine">&copy; ${year} ${esc(site.name)}</p>
  </div>
</footer>`;
}

// ---------------------------------------------------------------- components

function storeButtons(p, { size = '' } = {}) {
  return `<div class="actions">${p.stores
    .map((s, i) =>
      s.url
        ? `<a class="btn ${i === 0 ? 'btn-accent' : 'btn-ghost'} ${size}" href="${esc(s.url)}" rel="noopener">${esc(s.label)}</a>`
        : `<span class="btn btn-soon ${size}" aria-disabled="true">${esc(s.label)} <small>Coming soon</small></span>`,
    )
    .join('')}</div>`;
}

function media(p, { eager = false, sizes } = {}) {
  if (p.frame === 'phone') {
    const second = p.gallery[2] ?? p.gallery[1];
    return `<div class="phones">
      <figure class="phone phone-back">${picture(second.src, second.alt, { w: second.w, h: second.h, sizes: '(min-width: 900px) 260px, 45vw' })}</figure>
      <figure class="phone phone-front">${picture(p.hero.src, p.hero.alt, { w: p.hero.w, h: p.hero.h, sizes: '(min-width: 900px) 280px, 50vw', eager })}</figure>
    </div>`;
  }
  return `<figure class="browser"><div class="browser-bar"><i></i><i></i><i></i></div>${picture(p.hero.src, p.hero.alt, { w: p.hero.w, h: p.hero.h, sizes: sizes ?? '(min-width: 1100px) 620px, 92vw', eager })}</figure>`;
}

const statusPill = (p) => `<span class="pill ${p.status === 'live' ? 'pill-live' : 'pill-soon'}">${p.status === 'live' ? 'Available now' : 'Coming soon'}</span>`;
const productIcon = (p, cls = 'p-icon') => `<img class="${cls}" src="${url(p.icon)}" alt="" width="48" height="48">`;

function postCard(post, { large = false } = {}) {
  const prod = productBySlug[post.product];
  return `<article class="post-card${large ? ' post-card-large' : ''}"${prod ? ` style="--accent:${prod.color};--accent-soft:${prod.colorSoft}"` : ''}>
    <a class="post-cover" href="${url(`blog/${post.slug}/`)}" tabindex="-1" aria-hidden="true">${post.cover ? picture(post.cover, post.coverAlt ?? '', { sizes: large ? '(min-width: 900px) 640px, 92vw' : '(min-width: 900px) 380px, 92vw' }) : ''}</a>
    <div class="post-body">
      <p class="post-meta">${prod ? `<span class="tag">${esc(prod.short)}</span>` : '<span class="tag">Studio</span>'}<span>${post.minutes} min read</span></p>
      <h3><a href="${url(`blog/${post.slug}/`)}">${esc(post.title)}</a></h3>
      <p>${esc(post.description)}</p>
    </div>
  </article>`;
}

const breadcrumb = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(path) })),
});
const crumbs = (items) =>
  `<nav class="crumbs" aria-label="Breadcrumb"><ol>${items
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

function homePage() {
  const figures = products
    .map((p, i) => `<a class="legion-member m${i}" href="${url(p.slug + '/')}" style="--c:${p.color}">
        <span class="legion-body" aria-hidden="true"><b></b><i></i></span>
        <span class="legion-label">${esc(p.short)}</span>
      </a>`)
    .join('');
  const showcase = products
    .map(
      (p, i) => `<article class="showcase ${i % 2 ? 'flip' : ''}" style="--accent:${p.color};--accent-soft:${p.colorSoft}">
      <div class="showcase-media">${media(p)}</div>
      <div class="showcase-copy">
        <p class="kicker">${productIcon(p, 'kicker-icon')}${esc(p.type)} ${statusPill(p)}</p>
        <h3>${esc(p.name)}</h3>
        <p class="showcase-tagline">${esc(p.tagline)}</p>
        <p>${esc(p.summary)}</p>
        <ul class="ticks">${p.features.slice(0, 3).map((f) => `<li>${esc(f.title)}</li>`).join('')}</ul>
        <div class="actions"><a class="btn btn-accent" href="${url(p.slug + '/')}">Explore ${esc(p.short)}</a>${
          p.stores.find((s) => s.url) ? `<a class="btn btn-ghost" href="${esc(p.stores.find((s) => s.url).url)}" rel="noopener">${esc(p.stores.find((s) => s.url).label)}</a>` : `<span class="muted small">${esc(p.statusText)}</span>`
        }</div>
      </div>
    </article>`,
    )
    .join('\n');
  const body = `
<section class="hero">
  <div class="hero-glow" aria-hidden="true"></div>
  <div class="wrap hero-grid">
    <div class="hero-copy">
      <p class="eyebrow">Independent software studio</p>
      <h1>A tiny legion of <span class="grad">useful things.</span></h1>
      <p class="lede">We make small, focused browser extensions and games. Each one does one job well, respects your privacy and never gets in your way.</p>
      <div class="actions"><a class="btn btn-light" href="#products">Meet the legion</a><a class="btn btn-outline-light" href="${url('blog/')}">Read the blog</a></div>
    </div>
    <div class="legion" aria-label="Our products">${figures}</div>
  </div>
</section>

<section id="products" class="section">
  <div class="wrap">
    <header class="section-head"><p class="eyebrow">Products</p><h2>Small on purpose. Useful every day.</h2><p>A clear job, a free version that's genuinely useful and an optional upgrade for people who use it a lot.</p></header>
    ${showcase}
  </div>
</section>

<section class="section principles">
  <div class="wrap">
    <header class="section-head"><p class="eyebrow">How we build</p><h2>Rules we don't bend.</h2></header>
    <ol class="rules">
      <li><h3>Your data stays yours</h3><p>Our extensions keep your data in your browser. No account unless a feature truly needs one.</p></li>
      <li><h3>No ads or tracking in our extensions</h3><p>No analytics, no tracking pixels, no selling data. Ever.</p></li>
      <li><h3>Minimal permissions</h3><p>We only ask for what a feature uses, and explain why in plain language.</p></li>
      <li><h3>Honest pricing</h3><p>Free versions that work, and upgrades that are clear about what they include.</p></li>
      <li><h3>Assistants, not bots</h3><p>Our tools never post, buy or send messages for you. You press the button.</p></li>
    </ol>
  </div>
</section>

<section class="section">
  <div class="wrap">
    <header class="section-head row"><div><p class="eyebrow">From the blog</p><h2>Guides and notes</h2></div><a class="link-arrow" href="${url('blog/')}">All posts</a></header>
    <div class="post-grid">${posts.slice(0, 3).map((p) => postCard(p)).join('')}</div>
  </div>
</section>

<section class="section cta-band">
  <div class="wrap cta-inner">
    <div><h2>Got an idea, a bug or a kind word?</h2><p>We're a tiny team and we read every message.</p></div>
    <a class="btn btn-light" href="mailto:${site.email}">${site.email}</a>
  </div>
</section>`;
  write(
    'index.html',
    layout({
      title: site.name,
      description: site.description,
      path: '',
      body,
      bodyClass: 'home',
      jsonLd: [organization, { '@context': 'https://schema.org', '@type': 'WebSite', name: site.name, url: abs() }],
    }),
  );
}

function productsPage() {
  const body = `
<section class="page-head"><div class="wrap">
  ${crumbs([['Home', ''], ['Products', 'products/']])}
  <h1>Products</h1>
  <p class="lede">Browser extensions and games from Tiny Legion Studio.</p>
</div></section>
<section class="section tight"><div class="wrap product-grid">
  ${products
    .map(
      (p) => `<a class="product-card" href="${url(p.slug + '/')}" style="--accent:${p.color};--accent-soft:${p.colorSoft}">
      <div class="product-card-media">${picture(p.hero.src, p.hero.alt, { w: p.hero.w, h: p.hero.h, sizes: '(min-width: 900px) 380px, 92vw' })}</div>
      <div class="product-card-body">
        <p class="kicker">${productIcon(p, 'kicker-icon')}${esc(p.type)} ${statusPill(p)}</p>
        <h2>${esc(p.name)}</h2>
        <p>${esc(p.summary)}</p>
        <span class="link-arrow">Explore ${esc(p.short)}</span>
      </div>
    </a>`,
    )
    .join('\n')}
</div></section>`;
  write('products/index.html', layout({ title: 'Products', description: 'Browser extensions and games by Tiny Legion Studio: Cubby, FreshList and AntFront: Flag Wars.', path: 'products/', body, jsonLd: [breadcrumb([['Home', ''], ['Products', 'products/']])] }));
}

function productPage(p) {
  const path = `${p.slug}/`;
  const related = posts.filter((x) => x.product === p.slug).slice(0, 3);
  const plans = p.plans
    ? `<section class="section"><div class="wrap narrow">
    <header class="section-head"><p class="eyebrow">Plans</p><h2>${esc(p.plans.title)}</h2><p>${esc(p.plans.intro)}</p></header>
    <div class="table-wrap"><table class="plans"><thead><tr><th scope="col"><span class="sr">Feature</span></th>${p.plans.columns.map((c, i) => `<th scope="col"${i === p.plans.columns.length - 1 ? ' class="pro"' : ''}>${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${p.plans.rows.map((r) => `<tr><th scope="row">${esc(r[0])}</th>${r.slice(1).map((c, i) => `<td${i === r.length - 2 ? ' class="pro"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
  </div></section>`
    : '';
  const extras = p.extraPages.filter((x) => !x.noindex);
  const body = `
<section class="p-hero">
  <div class="wrap p-hero-grid">
    <div class="p-hero-copy">
      ${crumbs([['Home', ''], ['Products', 'products/'], [p.name, path]])}
      ${p.logo ? `<div class="p-logo">${picture(p.logo.src, p.logo.alt, { w: p.logo.w, h: p.logo.h, sizes: '320px', eager: true })}</div>` : `<p class="kicker">${productIcon(p, 'kicker-icon lg')}${esc(p.type)} ${statusPill(p)}</p>`}
      <h1>${p.logo ? `<span class="sr">${esc(p.name)}: </span>` : `${esc(p.name)}<span class="sr">: </span><br>`}<span class="${p.logo ? 'h1-tagline' : 'p-tagline'}">${esc(p.tagline)}</span></h1>
      ${p.logo ? `<p class="kicker">${esc(p.type)} ${statusPill(p)}</p>` : ''}
      <p class="lede">${esc(p.intro)}</p>
      ${storeButtons(p, { size: 'btn-lg' })}
      <ul class="chips" aria-label="Works with">${p.platforms.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    </div>
    <div class="p-hero-media">${media(p, { eager: true })}</div>
  </div>
</section>

<section class="section tight" aria-labelledby="shots">
  <div class="wrap">
    <header class="section-head row"><h2 id="shots">See it in action</h2><div class="scroller-nav" aria-hidden="true"><button type="button" data-scroll="-1">‹</button><button type="button" data-scroll="1">›</button></div></header>
  </div>
  <div class="scroller ${p.frame === 'phone' ? 'scroller-phone' : ''}" tabindex="0" aria-label="Screenshots">
    ${p.gallery
      .map(
        (g) => `<figure><a href="${url(largestImage(g.src))}">${picture(g.src, g.alt, { w: g.w, h: g.h, sizes: p.frame === 'phone' ? '260px' : '(min-width: 900px) 720px, 86vw' })}</a><figcaption>${esc(g.alt)}</figcaption></figure>`,
      )
      .join('\n    ')}
  </div>
</section>

<section class="section"><div class="wrap">
  <header class="section-head"><p class="eyebrow">Features</p><h2>What ${esc(p.short)} does</h2></header>
  <div class="features">${p.features.map((f, i) => `<article class="feature"><span class="feature-num">${String(i + 1).padStart(2, '0')}</span><h3>${esc(f.title)}</h3><p>${esc(f.text)}</p></article>`).join('')}</div>
  ${extras.length ? `<div class="extra-links">${extras.map((x) => `<a class="extra-link" href="${url(`${p.slug}/${x.slug}/`)}"><strong>${esc(x.title)}</strong><span>${esc(x.description ?? '')}</span></a>`).join('')}</div>` : ''}
</div></section>

${plans}

<section class="section"><div class="wrap narrow">
  <header class="section-head"><p class="eyebrow">FAQ</p><h2>Questions</h2></header>
  <div class="faq">${p.faq.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</div>
</div></section>

${related.length ? `<section class="section"><div class="wrap"><header class="section-head row"><div><p class="eyebrow">Guides</p><h2>Learn more about ${esc(p.short)}</h2></div><a class="link-arrow" href="${url('blog/')}">All posts</a></header><div class="post-grid">${related.map((x) => postCard(x)).join('')}</div></div></section>` : ''}

<section class="section legal-band"><div class="wrap">
  <p>${p.legal.map((l) => `<a href="${url(`${p.slug}/${l.slug}/`)}">${esc(p.short)} ${esc(l.title.toLowerCase())}</a>`).join(' · ')} · <a href="mailto:${site.email}">Support</a></p>
  ${p.disclaimer ? `<p class="fine">${esc(p.disclaimer)}</p>` : ''}
</div></section>`;
  const app = {
    '@context': 'https://schema.org',
    ...p.schema,
    name: p.name,
    description: p.description,
    url: abs(path),
    image: abs(largestImage(p.hero.src)),
    publisher: { '@type': 'Organization', name: site.name, url: abs() },
    ...(p.status === 'live' ? { offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' } } : {}),
  };
  const faq = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: p.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) };
  write(
    `${p.slug}/index.html`,
    layout({
      title: p.fullName,
      description: p.description,
      path,
      body,
      image: p.hero.src,
      accent: p.color,
      accentSoft: p.colorSoft,
      bodyClass: `product product-${p.slug}`,
      jsonLd: [app, faq, breadcrumb([['Home', ''], ['Products', 'products/'], [p.name, path]])],
    }),
  );

  for (const l of p.legal) {
    const { data, body: md } = parseFrontMatter(read(`content/products/${p.slug}/${l.slug}.md`));
    docPage({ p, slug: l.slug, title: data.title, description: data.description, updated: data.updated, html: renderMarkdown(md, { link: contentLink }).html, kind: 'legal' });
  }
  for (const x of p.extraPages) {
    const src = read(`content/products/${p.slug}/${x.file}`);
    let html;
    let data = {};
    if (x.file.endsWith('.md')) {
      const fm = parseFrontMatter(src);
      data = fm.data;
      html = renderMarkdown(fm.body, { link: contentLink }).html;
    } else html = src.replaceAll('{{base}}', site.basePath);
    docPage({ p, slug: x.slug, title: data.title ?? x.title, description: data.description ?? x.description ?? p.description, html, noindex: x.noindex, kind: x.file.endsWith('.html') ? 'tool' : 'doc' });
  }
}

function docPage({ p, slug, title, description, updated, html, noindex = false, kind }) {
  const path = `${p.slug}/${slug}/`;
  const siblings = [...p.legal.map((l) => [l.title, `${p.slug}/${l.slug}/`]), ...p.extraPages.filter((x) => !x.noindex).map((x) => [x.title, `${p.slug}/${x.slug}/`])];
  const body = `
<section class="page-head accent-head"><div class="wrap ${kind === 'tool' ? '' : 'narrow'}">
  ${crumbs([['Home', ''], [p.name, p.slug + '/'], [title.replace(new RegExp(`^${p.name}\\s*`), '') || title, path]])}
  <h1>${esc(title)}</h1>
  ${updated ? `<p class="muted">Last updated: ${fmtDate(updated)}</p>` : ''}
</div></section>
<section class="section tight"><div class="wrap ${kind === 'tool' ? 'tool' : 'doc-grid'}">
  <article class="prose">${html}</article>
  ${kind === 'tool' ? '' : `<aside class="doc-aside"><a class="doc-product" href="${url(p.slug + '/')}">${productIcon(p, 'kicker-icon')}<span><strong>${esc(p.name)}</strong><small>${esc(p.type)}</small></span></a>${siblings.length > 1 ? `<h2>Documents</h2><ul>${siblings.map(([t, h]) => `<li><a href="${url(h)}"${h === path ? ' aria-current="page"' : ''}>${esc(t)}</a></li>`).join('')}</ul>` : ''}<p class="muted small">Questions? <a href="mailto:${site.email}">${site.email}</a></p></aside>`}
</div></section>`;
  write(`${path}index.html`, layout({ title, description, path, body, noindex, accent: p.color, accentSoft: p.colorSoft, bodyClass: 'doc', jsonLd: [breadcrumb([['Home', ''], [p.name, p.slug + '/'], [title, path]])] }));
}

function blogIndex() {
  const [first, ...rest] = posts;
  const body = `
<section class="page-head"><div class="wrap">
  ${crumbs([['Home', ''], ['Blog', 'blog/']])}
  <h1>Blog</h1>
  <p class="lede">Guides for the tools we make: organizing AI chats, selling smarter on Vinted, winning at AntFront, and how we think about privacy.</p>
</div></section>
<section class="section tight"><div class="wrap">
  ${first ? postCard(first, { large: true }) : ''}
  <div class="post-grid">${rest.map((p) => postCard(p)).join('')}</div>
</div></section>`;
  write('blog/index.html', layout({ title: 'Blog', description: 'Guides and notes from Tiny Legion Studio about AI chat organization, Vinted reselling, AntFront strategy and privacy-first software.', path: 'blog/', body, jsonLd: [breadcrumb([['Home', ''], ['Blog', 'blog/']])] }));
}

function blogPost(post) {
  const path = `blog/${post.slug}/`;
  const prod = productBySlug[post.product];
  const { html, headings } = renderMarkdown(post.body, { link: contentLink });
  const toc = headings.filter((h) => h.level === 2);
  const related = [...posts.filter((x) => x.slug !== post.slug && x.product === post.product), ...posts.filter((x) => x.slug !== post.slug && x.product !== post.product)].slice(0, 3);
  const body = `
<article class="post">
  <header class="post-head"><div class="wrap narrow">
    ${crumbs([['Home', ''], ['Blog', 'blog/'], [post.title, path]])}
    <p class="post-meta">${prod ? `<a class="tag" href="${url(prod.slug + '/')}">${esc(prod.short)}</a>` : '<span class="tag">Studio</span>'}<time datetime="${post.date}">${fmtDate(post.date)}</time><span>${post.minutes} min read</span></p>
    <h1>${esc(post.title)}</h1>
    <p class="lede">${esc(post.description)}</p>
  </div></header>
  ${post.cover ? `<div class="wrap post-cover-wrap">${picture(post.cover, post.coverAlt ?? '', { sizes: '(min-width: 1100px) 1040px, 92vw', eager: true, cls: prod?.frame === 'phone' ? 'cover-phone' : '' })}</div>` : ''}
  <div class="wrap post-grid-layout">
    ${toc.length > 2 ? `<nav class="toc" aria-label="On this page"><h2>On this page</h2><ol>${toc.map((h) => `<li><a href="#${h.id}">${esc(h.text)}</a></li>`).join('')}</ol></nav>` : '<div></div>'}
    <div class="prose">${html}
      ${prod ? `<aside class="cta-card"><div>${productIcon(prod, 'kicker-icon lg')}</div><div><h2>${esc(prod.name)}</h2><p>${esc(prod.summary)}</p><div class="actions"><a class="btn btn-accent" href="${url(prod.slug + '/')}">Explore ${esc(prod.short)}</a>${prod.stores.find((s) => s.url) ? `<a class="btn btn-ghost" href="${esc(prod.stores.find((s) => s.url).url)}" rel="noopener">${esc(prod.stores.find((s) => s.url).label)}</a>` : `<span class="muted small">${esc(prod.statusText)}</span>`}</div></div></aside>` : ''}
      ${post.tags.length ? `<p class="post-tags">${post.tags.map((t) => `<span>#${esc(t)}</span>`).join(' ')}</p>` : ''}
    </div>
  </div>
</article>
<section class="section"><div class="wrap"><header class="section-head"><h2>Keep reading</h2></header><div class="post-grid">${related.map((x) => postCard(x)).join('')}</div></div></section>`;
  write(
    `${path}index.html`,
    layout({
      title: post.title,
      description: post.description,
      path,
      body,
      image: post.cover,
      accent: prod?.color,
      accentSoft: prod?.colorSoft,
      bodyClass: 'blog-post',
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'BlogPosting',
          headline: post.title,
          description: post.description,
          datePublished: post.date,
          dateModified: post.updated ?? post.date,
          image: post.cover ? abs(largestImage(post.cover)) : abs('img/studio-512.png'),
          mainEntityOfPage: abs(path),
          author: { '@type': 'Organization', name: site.name, url: abs() },
          publisher: { '@type': 'Organization', name: site.name, logo: { '@type': 'ImageObject', url: abs('img/studio-512.png') } },
          keywords: post.tags.join(', '),
        },
        breadcrumb([['Home', ''], ['Blog', 'blog/'], [post.title, path]]),
      ],
    }),
  );
}

function standalonePage(name) {
  const { data, body: md } = parseFrontMatter(read(`content/pages/${name}.md`));
  const path = `${name}/`;
  const body = `
<section class="page-head"><div class="wrap narrow">
  ${crumbs([['Home', ''], [data.title, path]])}
  <h1>${esc(data.heading ?? data.title)}</h1>
  ${data.updated ? `<p class="muted">Last updated: ${fmtDate(data.updated)}</p>` : ''}
</div></section>
<section class="section tight"><div class="wrap narrow"><article class="prose">${renderMarkdown(md, { link: contentLink }).html}</article></div></section>`;
  write(`${path}index.html`, layout({ title: data.title, description: data.description, path, body, jsonLd: [breadcrumb([['Home', ''], [data.title, path]])] }));
}

function notFound() {
  const body = `<section class="page-head center"><div class="wrap narrow"><p class="eyebrow">404</p><h1>This page wandered off.</h1><p class="lede">The link may be old, or the page has moved.</p><div class="actions center"><a class="btn btn-accent" href="${url()}">Go home</a><a class="btn btn-ghost" href="${url('blog/')}">Read the blog</a></div></div></section>`;
  writeFileSync(join(dist, '404.html'), layout({ title: 'Page not found', description: 'This page could not be found.', path: '404.html', body, noindex: true }));
}

function feeds() {
  const indexable = pages.filter((p) => !readFileSync(join(dist, p), 'utf8').includes('name="robots" content="noindex"'));
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${indexable
  .map((p) => {
    const loc = abs(p.replace(/index\.html$/, ''));
    const post = posts.find((x) => p === `blog/${x.slug}/index.html`);
    return `  <url><loc>${loc}</loc>${post ? `<lastmod>${post.updated ?? post.date}</lastmod>` : ''}</url>`;
  })
  .join('\n')}
</urlset>
`;
  writeFileSync(join(dist, 'sitemap.xml'), sitemap);
  writeFileSync(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${abs('sitemap.xml')}\n`);
  const updated = posts[0]?.date ?? new Date().toISOString().slice(0, 10);
  const feed = `<?xml version="1.0" encoding="utf-8"?>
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
`;
  writeFileSync(join(dist, 'feed.xml'), feed);
  writeFileSync(join(dist, '.nojekyll'), '');
}

// ---------------------------------------------------------------- run

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
cpSync(join(root, 'static'), dist, { recursive: true });
homePage();
productsPage();
products.forEach(productPage);
blogIndex();
posts.forEach(blogPost);
for (const f of readdirSync(join(root, 'content/pages')).filter((f) => f.endsWith('.md'))) standalonePage(f.replace(/\.md$/, ''));
notFound();
feeds();
console.log(`built ${pages.length} pages into dist/ (base ${site.basePath})`);

// Small progressive enhancements. Everything works without JavaScript.

// Mobile menu
const nav = document.querySelector('.nav');
const toggle = nav?.querySelector('.nav-toggle');
toggle?.addEventListener('click', () => {
  const open = nav.classList.toggle('open');
  toggle.setAttribute('aria-expanded', String(open));
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && nav?.classList.contains('open')) {
    nav.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.focus();
  }
});

// Dropdown menus: one open at a time, close on outside click or Escape
const menus = [...document.querySelectorAll('details.menu')];
menus.forEach((m) => m.addEventListener('toggle', () => { if (m.open) menus.forEach((o) => o !== m && (o.open = false)); }));
document.addEventListener('click', (e) => menus.forEach((m) => { if (m.open && !m.contains(e.target)) m.open = false; }));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') menus.forEach((m) => { if (m.open) { m.open = false; m.querySelector('summary').focus(); } }); });

// Screenshot scroller arrows
for (const btn of document.querySelectorAll('[data-scroll]')) {
  btn.addEventListener('click', () => {
    const scroller = btn.closest('section')?.querySelector('.scroller');
    const card = scroller?.querySelector('figure');
    if (!scroller || !card) return;
    scroller.scrollBy({ left: Number(btn.dataset.scroll) * (card.getBoundingClientRect().width + 22), behavior: 'smooth' });
  });
}

// Highlight the current section in a blog post's table of contents
const tocLinks = [...document.querySelectorAll('.toc a')];
if (tocLinks.length && 'IntersectionObserver' in window) {
  const byId = new Map(tocLinks.map((a) => [a.getAttribute('href').slice(1), a]));
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        tocLinks.forEach((a) => a.classList.remove('active'));
        byId.get(entry.target.id)?.classList.add('active');
      }
    },
    { rootMargin: '-20% 0px -70% 0px' },
  );
  byId.forEach((_, id) => {
    const h = document.getElementById(id);
    if (h) io.observe(h);
  });
}

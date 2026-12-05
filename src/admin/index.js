import './admin.css';
import { $, $$, esc, avatar, createDialogs, errorBox, loadingBox } from './ui.js';
import { createData } from './data.js';
import { overviewPage } from './pages/overview.js';
import { articlesPage, queuePage } from './pages/articles.js';
import { articleDetailPage } from './pages/articleDetail.js';
import { featuredPage } from './pages/featured.js';
import { pitchesPage } from './pages/pitches.js';
import { applicationsPage } from './pages/applications.js';
import { usersPage } from './pages/users.js';
import { categoriesPage } from './pages/categories.js';
import { quotesPage } from './pages/quotes.js';

const NAV = [
  { group: null, items: [{ key: 'overview', label: 'Overview', icon: '◫', href: '/admin' }] },
  { group: 'WORKFLOW', items: [
    { key: 'queue', label: 'Review queue', icon: '✓', href: '/admin/queue', badge: 'queue' },
    { key: 'articles', label: 'All articles', icon: '▤', href: '/admin/articles' },
    { key: 'featured', label: 'Featured', icon: '★', href: '/admin/featured' }
  ] },
  { group: 'COMMUNITY', items: [
    { key: 'pitches', label: 'Pitches', icon: '✎', href: '/admin/pitches', badge: 'pitches' },
    { key: 'applications', label: 'Applications', icon: '⚑', href: '/admin/applications', badge: 'applications' },
    { key: 'users', label: 'Users', icon: '☻', href: '/admin/users' }
  ] },
  { group: 'SITE', items: [
    { key: 'categories', label: 'Categories', icon: '◇', href: '/admin/categories' },
    { key: 'quotes', label: 'Quotes', icon: '❝', href: '/admin/quotes' }
  ] }
];

const ROUTES = [
  { re: /^\/admin\/?$/, nav: 'overview', title: 'Overview', page: overviewPage },
  { re: /^\/admin\/queue\/?$/, nav: 'queue', title: 'Review queue', page: queuePage },
  { re: /^\/admin\/articles\/?$/, nav: 'articles', title: 'All articles', page: articlesPage },
  { re: /^\/admin\/articles\/([^/]+)\/?$/, nav: 'articles', title: 'Article', page: articleDetailPage },
  { re: /^\/admin\/featured\/?$/, nav: 'featured', title: 'Featured', page: featuredPage },
  { re: /^\/admin\/pitches\/?$/, nav: 'pitches', title: 'Pitches', page: pitchesPage },
  { re: /^\/admin\/applications\/?$/, nav: 'applications', title: 'Applications', page: applicationsPage },
  { re: /^\/admin\/users\/?$/, nav: 'users', title: 'Users', page: usersPage },
  { re: /^\/admin\/categories\/?$/, nav: 'categories', title: 'Categories', page: categoriesPage },
  { re: /^\/admin\/quotes\/?$/, nav: 'quotes', title: 'Quotes', page: quotesPage }
];

export function initAdmin(ctx) {
  const root = $('#adminApp'), content = $('#adminContent');
  const data = ctx.configured ? createData(ctx.supabase) : null;
  const dialogs = createDialogs(ctx);
  let renderToken = 0, lastKey = '';

  const access = () => {
    if (!ctx.configured) return 'config';
    if (!ctx.isAuthReady()) return 'loading';
    if (!ctx.getSession()) return 'signed-out';
    return ['editor', 'admin'].includes(ctx.getProfile()?.role) ? 'ok' : 'denied';
  };
  const computeKey = () => `${location.pathname}${location.search}|${access()}|${ctx.getSession()?.user?.id || ''}|${ctx.getProfile()?.role || ''}`;

  const api = {
    ctx, data, dialogs,
    notify: ctx.notify,
    markUrl: () => { lastKey = computeKey(); },
    rerender: () => render({ force: true }),
    setNav: key => setNavActive(key),
    async refreshBadges() {
      if (!data) return;
      try {
        const b = await data.badges();
        $$('[data-adm-badge]').forEach(el => {
          const n = b[el.dataset.admBadge] || 0;
          el.textContent = n; el.hidden = n === 0;
        });
      } catch (err) { console.warn('Could not refresh badges', err); }
    }
  };

  function buildNav() {
    $('#adminNav').innerHTML = NAV.map(g => `${g.group ? `<div class="side-label">${g.group}</div>` : ''}${g.items.map(i => `<a class="nav-link" href="${i.href}" data-adm-nav="${i.key}"><span class="nav-icon">${i.icon}</span>${i.label}${i.badge ? `<b class="adm-badge" data-adm-badge="${i.badge}" hidden>0</b>` : ''}</a>`).join('')}`).join('');
  }
  function setNavActive(key) { $$('[data-adm-nav]').forEach(a => a.classList.toggle('active', a.dataset.admNav === key)); }
  function paintUser() {
    const p = ctx.getProfile(), s = ctx.getSession();
    $('#adminUser').innerHTML = `${avatar(p?.full_name || 'A', p?.avatar_url)}<div><b>${esc(p?.full_name || 'Admin')}</b><small>${esc(p?.role || '')} · ${esc(s?.user?.email || '')}</small></div>`;
  }

  function renderGate(state) {
    root.classList.add('adm-gate-mode');
    document.title = 'Admin - Mind Palace';
    const cards = {
      loading: `<div class="adm-gate-card">${loadingBox('Checking your access…')}</div>`,
      config: `<div class="adm-gate-card"><h1>Not configured</h1><p>Supabase is not configured. Check the .env file.</p></div>`,
      'signed-out': `<div class="adm-gate-card"><div class="brand-mark">M<span>.</span></div><div class="eyebrow">ADMIN PORTAL</div><h1>Sign in to continue</h1><p>The admin portal is for editors and administrators.</p><div class="adm-gate-actions"><button class="primary-button" id="admGateSignIn">Sign in</button><a class="secondary-button" href="/">Back to site</a></div></div>`,
      denied: `<div class="adm-gate-card"><div class="brand-mark">M<span>.</span></div><div class="eyebrow">ACCESS RESTRICTED</div><h1>You don’t have access</h1><p>Your account (${esc(ctx.getProfile()?.role || 'reader')}) can’t open the admin portal. Editors and admins are promoted in the Supabase dashboard.</p><div class="adm-gate-actions"><a class="primary-button" href="/">Back to site</a></div></div>`
    };
    content.innerHTML = `<div class="adm-gate">${cards[state]}</div>`;
    $('#admGateSignIn')?.addEventListener('click', () => ctx.showAuth());
  }

  async function render({ force = false } = {}) {
    const key = computeKey();
    if (!force && key === lastKey && !root.hidden) return;
    lastKey = key; root.hidden = false;
    const token = ++renderToken;
    const alive = () => token === renderToken;
    const state = access();
    if (state !== 'ok') return renderGate(state);

    root.classList.remove('adm-gate-mode');
    paintUser();
    const route = ROUTES.find(r => r.re.test(location.pathname));
    if (!route) {
      setNavActive('');
      $('#adminCrumb').innerHTML = '<span>Admin</span><i>/</i><strong>Not found</strong>';
      content.innerHTML = `<div class="adm-view"><div class="adm-empty"><strong>Page not found</strong><span>That admin page doesn’t exist.</span><a class="primary-button" href="/admin">Go to overview</a></div></div>`;
      return;
    }
    setNavActive(route.nav);
    $('#adminCrumb').innerHTML = `<span>Admin</span><i>/</i><strong>${esc(route.title)}</strong>`;
    document.title = `${route.title} - Admin - Mind Palace`;
    const view = document.createElement('div');
    view.className = 'adm-view';
    view.innerHTML = loadingBox();
    content.replaceChildren(view);
    view.addEventListener('click', e => { if (e.target.closest('[data-adm-retry]')) api.rerender(); });
    try {
      await route.page(view, { api, alive, match: location.pathname.match(route.re), query: Object.fromEntries(new URLSearchParams(location.search)) });
    } catch (err) {
      console.error(err);
      if (alive()) view.innerHTML = errorBox(ctx.explainDbError(err));
    }
    if (alive()) api.refreshBadges();
  }

  function leave() { root.hidden = true; lastKey = ''; renderToken++; $('#adminSidebar').classList.remove('open'); $('#adminBackdrop').classList.remove('open'); }

  // One-time shell wiring.
  buildNav();
  const sidebar = $('#adminSidebar'), backdrop = $('#adminBackdrop');
  const setDrawer = open => { sidebar.classList.toggle('open', open); backdrop.classList.toggle('open', open); };
  $('#adminMenu').addEventListener('click', () => setDrawer(!sidebar.classList.contains('open')));
  backdrop.addEventListener('click', () => setDrawer(false));
  sidebar.addEventListener('click', e => { if (e.target.closest('a')) setDrawer(false); });
  $('#adminTheme').addEventListener('click', () => ctx.toggleTheme());
  $('#adminSignOut').addEventListener('click', async () => { await ctx.signOut(); ctx.go('/'); });
  $('#adminSearch').addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const q = e.target.value.trim();
    ctx.go(`/admin/articles${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  });

  return { render, leave };
}

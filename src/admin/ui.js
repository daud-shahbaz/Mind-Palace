// Shared, framework-free UI helpers for the admin portal.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (v = '') => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtDate = v => (v ? new Date(v).toLocaleDateString(undefined, { month: 'short', day: '2-digit', year: 'numeric' }) : '—');
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const wordCount = t => (t || '').trim().split(/\s+/).filter(Boolean).length;
export const readMins = t => Math.max(1, Math.ceil(wordCount(t) / 220));
export const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map(p => p[0]?.toUpperCase() || '').join('') || 'M';
export const debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
// Strip characters that have meaning inside a PostgREST filter expression.
export const safeLike = q => String(q || '').replace(/[%,()*\\:]/g, ' ').trim();

export function relTime(v) {
  if (!v) return '—';
  const s = Math.round((Date.now() - new Date(v).getTime()) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60); if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24); if (d < 30) return `${d}d ago`;
  return fmtDate(v);
}
export const ageDays = v => (Date.now() - new Date(v).getTime()) / 86400000;

export const STATUS = {
  published: { label: 'Published', cls: 'ok' },
  pending: { label: 'In review', cls: 'warn' },
  draft: { label: 'Draft', cls: 'muted' },
  rejected: { label: 'Changes requested', cls: 'bad' },
  accepted: { label: 'Accepted', cls: 'ok' },
  approved: { label: 'Approved', cls: 'ok' }
};
export const pill = status => { const s = STATUS[status] || { label: status, cls: 'muted' }; return `<span class="adm-pill ${s.cls}">${esc(s.label)}</span>`; };
export const rolePill = role => `<span class="adm-pill role-${esc(role)}">${esc(role)}</span>`;
export const avatar = (name, url, size = '') => url
  ? `<img class="adm-avatar ${size}" src="${esc(url)}" alt="" loading="lazy">`
  : `<span class="adm-avatar ${size}" aria-hidden="true">${esc(initials(name))}</span>`;

export function pageHeader({ eyebrow = '', title, desc = '', actions = '' }) {
  return `<header class="adm-head"><div>${eyebrow ? `<div class="eyebrow">${esc(eyebrow)}</div>` : ''}<h1>${esc(title)}</h1>${desc ? `<p>${esc(desc)}</p>` : ''}</div>${actions ? `<div class="adm-head-actions">${actions}</div>` : ''}</header>`;
}
export function tabs(items, active) {
  return `<div class="adm-tabs" role="tablist">${items.map(t => `<button type="button" role="tab" class="adm-tab ${String(t.key) === String(active) ? 'active' : ''}" data-adm-tab="${esc(t.key)}">${esc(t.label)}${t.count != null ? `<span>${t.count}</span>` : ''}</button>`).join('')}</div>`;
}
export function pagination({ page, pageSize, total }) {
  if (!total) return '';
  const pages = Math.ceil(total / pageSize);
  const from = (page - 1) * pageSize + 1, to = Math.min(total, page * pageSize);
  if (pages <= 1) return `<div class="adm-pager"><span>${plural(total, 'result')}</span></div>`;
  return `<div class="adm-pager"><span>${from}–${to} of ${total}</span><div class="adm-pager-btns"><button type="button" class="secondary-button" data-adm-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>← Prev</button><span class="adm-page-num">${page} / ${pages}</span><button type="button" class="secondary-button" data-adm-page="${page + 1}" ${page >= pages ? 'disabled' : ''}>Next →</button></div></div>`;
}
export const emptyBox = (title, sub = '') => `<div class="adm-empty"><strong>${esc(title)}</strong>${sub ? `<span>${esc(sub)}</span>` : ''}</div>`;
export const errorBox = msg => `<div class="adm-error"><strong>Something went wrong</strong><span>${esc(msg)}</span><button type="button" class="secondary-button" data-adm-retry>Try again</button></div>`;
export const loadingBox = (label = 'Loading…') => `<div class="adm-loading"><span class="adm-spinner"></span>${esc(label)}</div>`;

/**
 * Mount a filterable, paginated list. All state lives in the URL query string so
 * every view is linkable and survives refresh. Only the results region re-renders
 * while typing, so inputs never lose focus.
 */
export function mountList(view, { path, defaults, initial, fetchRows, alive, tabKey = 'status', markUrl }) {
  const state = { ...defaults, ...initial };
  state.page = Number(state.page) || 1;
  const results = $('[data-adm-results]', view);
  let seq = 0;
  const buildUrl = () => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(state)) {
      if (v === '' || v == null) continue;
      if (k === 'page' && v === 1) continue;
      if (defaults[k] === v) continue;
      p.set(k, v);
    }
    const qs = p.toString();
    return path + (qs ? `?${qs}` : '');
  };
  async function load() {
    const my = ++seq;
    results.classList.add('is-loading');
    try {
      const out = await fetchRows({ ...state });
      if (my !== seq || !alive()) return;
      results.innerHTML = out.html;
    } catch (err) {
      console.error(err);
      if (my !== seq || !alive()) return;
      results.innerHTML = errorBox(err.message || String(err));
    } finally {
      if (my === seq) results.classList.remove('is-loading');
    }
  }
  function change(patch) {
    Object.assign(state, patch);
    if (!('page' in patch)) state.page = 1;
    history.replaceState(null, '', buildUrl());
    markUrl?.();
    $$('[data-adm-tab]', view).forEach(b => b.classList.toggle('active', b.dataset.admTab === String(state[tabKey])));
    load();
  }
  view.addEventListener('click', e => {
    const tab = e.target.closest('[data-adm-tab]');
    if (tab) return change({ [tabKey]: tab.dataset.admTab });
    const pg = e.target.closest('[data-adm-page]');
    if (pg && !pg.disabled) { change({ page: Number(pg.dataset.admPage) }); window.scrollTo({ top: 0 }); }
  });
  view.addEventListener('input', debounce(e => {
    const el = e.target.closest?.('input[data-adm-filter]');
    if (el) change({ [el.dataset.admFilter]: el.value.trim() });
  }, 300));
  view.addEventListener('change', e => {
    const el = e.target.closest?.('select[data-adm-filter]');
    if (el) change({ [el.dataset.admFilter]: el.value });
  });
  load();
  return { reload: load, state };
}

/** Promise-based confirm and form dialogs built on the app's existing modal system. */
export function createDialogs(ctx) {
  function confirm({ title, message, confirmLabel = 'Confirm' }) {
    return new Promise(resolve => {
      ctx.showDecision({ title, message, primaryLabel: confirmLabel, secondaryLabel: '', onPrimary: () => resolve(true) });
    });
  }
  const fieldHtml = f => {
    const common = `name="${esc(f.name)}" ${f.required ? 'required' : ''} ${f.maxlength ? `maxlength="${f.maxlength}"` : ''} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''}`;
    let control;
    if (f.type === 'textarea') control = `<textarea ${common} rows="${f.rows || 4}">${esc(f.value || '')}</textarea>`;
    else if (f.type === 'select') control = `<select name="${esc(f.name)}" ${f.required ? 'required' : ''}>${f.options.map(o => `<option value="${esc(o.value)}" ${String(o.value) === String(f.value) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
    else control = `<input type="${f.type || 'text'}" ${common} value="${esc(f.value || '')}">`;
    return `<label>${esc(f.label)}${control}${f.hint ? `<small class="adm-hint">${esc(f.hint)}</small>` : ''}</label>`;
  };
  function form({ title, intro = '', fields, submitLabel = 'Save', onSubmit }) {
    const body = $('#adminDialogBody');
    body.innerHTML = `<div class="eyebrow">ADMIN</div><h2>${esc(title)}</h2>${intro ? `<p class="form-intro">${esc(intro)}</p>` : ''}
      <form id="adminDialogForm" class="adm-dialog-form">${fields.map(fieldHtml).join('')}<p class="adm-form-error" hidden></p>
      <div class="decision-actions"><button type="button" class="secondary-button" data-close="adminDialog">Cancel</button><button class="primary-button" type="submit">${esc(submitLabel)}</button></div></form>`;
    const formEl = $('#adminDialogForm');
    formEl.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = formEl.querySelector('button[type=submit]'), errEl = $('.adm-form-error', formEl);
      errEl.hidden = true; btn.disabled = true;
      try {
        const ok = await onSubmit(Object.fromEntries(new FormData(formEl)));
        if (ok !== false) ctx.closeModal('adminDialog');
      } catch (err) { errEl.textContent = ctx.explainDbError(err); errEl.hidden = false; }
      finally { btn.disabled = false; }
    });
    ctx.openModal('adminDialog');
    setTimeout(() => formEl.querySelector('input,textarea,select')?.focus(), 30);
  }
  return { confirm, form };
}
